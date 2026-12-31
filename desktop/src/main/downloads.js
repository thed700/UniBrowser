'use strict';
// Unified download manager. Tasks follow shared/schemas/download-task.schema.json.
// http + torrent run through aria2c; ytdlp runs yt-dlp child processes.
const { EventEmitter } = require('node:events');
const path = require('node:path');
const { makeDownloadTask } = require('./contracts');
const ytdlp = require('./engines/ytdlp');

const ARIA_STATE = { active: 'downloading', waiting: 'queued', paused: 'paused', error: 'failed', complete: 'completed', removed: 'canceled' };
const isTorrentUrl = (u) => /^magnet:/i.test(u) || /\.torrent(\?|#|$)/i.test(u);

class DownloadManager extends EventEmitter {
  constructor({ aria2, downloadDir }) {
    super();
    this.aria2 = aria2;
    this.dir = downloadDir;
    this.tasks = new Map();     // id -> task
    this.gids = new Map();      // id -> aria2 gid
    this.procs = new Map();     // id -> running yt-dlp handle
    this.timer = null;
  }

  async init() {
    await this.aria2.start();
    await this.poll();                       // rehydrate tasks restored from the aria2 session file
    this.timer = setInterval(() => this.poll().catch(() => {}), 1000);
  }

  list() { return [...this.tasks.values()].sort((a, b) => b.createdAt - a.createdAt); }

  _touch(task, patch) {
    Object.assign(task, patch, { updatedAt: Date.now() });
    this.emit('update', this.list());
  }

  async addUrl(url, { headers, pageUrl, title } = {}) {
    const engine = isTorrentUrl(url) ? 'torrent' : 'http';
    const task = makeDownloadTask({ engine, url, pageUrl, headers, title });
    this.tasks.set(task.id, task);
    try {
      this.gids.set(task.id, await this.aria2.addUri(url, { headers }));
      this._touch(task, { state: 'queued' });
    } catch (e) { this._touch(task, { state: 'failed', error: e.message }); }
    return task;
  }

  addYtdlp(url, { pageUrl, headers, title, audioOnly = false, audioFormat = 'mp3', format } = {}) {
    const options = audioOnly ? { audioOnly: true, audioFormat } : { audioOnly: false, ...(format ? { format } : {}) };
    const task = makeDownloadTask({ engine: 'ytdlp', url, pageUrl, headers, title, options });
    this.tasks.set(task.id, task);
    this._startYtdlp(task);
    return task;
  }

  _startYtdlp(task) {
    const handle = ytdlp.run({ url: task.source.url, dir: this.dir, headers: task.source.headers, options: task.options }, (u) => {
      if (u.progress) this._touch(task, { state: 'downloading', progress: u.progress });
      if (u.destination) this._touch(task, { destination: u.destination, title: task.title || path.basename(u.destination) });
    });
    this.procs.set(task.id, handle);
    this._touch(task, { state: 'downloading', error: null });
    handle.done.then((res) => {
      this.procs.delete(task.id);
      if (res.killed) return;
      this._touch(task, { state: 'completed', destination: res.destination || task.destination, progress: { ...task.progress, bytesTotal: task.progress.bytesTotal ?? task.progress.bytesDone, speedBps: 0 } });
    }).catch((e) => { this.procs.delete(task.id); this._touch(task, { state: 'failed', error: e.message, progress: { ...task.progress, speedBps: 0 } }); });
  }

  async pause(id) {
    const t = this.tasks.get(id); if (!t) return;
    if (t.engine === 'ytdlp') { this.procs.get(id)?.kill(); this.procs.delete(id); this._touch(t, { state: 'paused' }); }
    else if (this.gids.has(id)) { await this.aria2.pause(this.gids.get(id)).catch(() => {}); this._touch(t, { state: 'paused' }); }
  }

  async resume(id) {
    const t = this.tasks.get(id); if (!t) return;
    if (t.engine === 'ytdlp') { if (!this.procs.has(id)) this._startYtdlp(t); }
    else if (this.gids.has(id)) { await this.aria2.unpause(this.gids.get(id)).catch(() => {}); this._touch(t, { state: 'queued' }); }
  }

  async cancel(id) {
    const t = this.tasks.get(id); if (!t) return;
    if (t.engine === 'ytdlp') { this.procs.get(id)?.kill(); this.procs.delete(id); }
    else if (this.gids.has(id)) { await this.aria2.remove(this.gids.get(id)); }
    this._touch(t, { state: 'canceled' });
  }

  async remove(id) { await this.cancel(id); this.tasks.delete(id); this.gids.delete(id); this.emit('update', this.list()); }

  async poll() {
    const statuses = await this.aria2.snapshot();
    const byGid = new Map(statuses.map((s) => [s.gid, s]));
    for (const [id, gid] of this.gids) {                 // follow magnet metadata -> real torrent
      const followed = byGid.get(gid)?.followedBy?.[0];
      if (followed) this.gids.set(id, followed);
    }
    const known = new Set(this.gids.values());
    const followedGids = new Set(statuses.flatMap((s) => s.followedBy || []));
    let changed = false;
    for (const s of statuses) {                          // adopt tasks restored from the session file
      if (known.has(s.gid) || (s.followedBy && s.followedBy.length)) continue;
      if (s.status === 'removed') continue;
      const url = s.files?.[0]?.uris?.[0]?.uri || (s.bittorrent ? 'magnet:' : '');
      const task = makeDownloadTask({ engine: s.bittorrent ? 'torrent' : 'http', url: url || 'unknown:' });
      this.tasks.set(task.id, task); this.gids.set(task.id, s.gid); known.add(s.gid); changed = true;
      void followedGids;
    }
    for (const [id, gid] of this.gids) {
      const s = byGid.get(gid); const t = this.tasks.get(id);
      if (!s || !t || t.state === 'canceled') continue;
      const done = Number(s.completedLength), total = Number(s.totalLength);
      const files = s.files || [];
      const name = s.bittorrent?.info?.name;
      const patch = {
        state: ARIA_STATE[s.status] || t.state,
        progress: { bytesDone: done, bytesTotal: total > 0 ? total : null, speedBps: Number(s.downloadSpeed) },
        error: s.status === 'error' ? (s.errorMessage || 'download failed') : null,
        title: t.title || name || (files[0]?.path ? path.basename(files[0].path) : null),
        destination: s.bittorrent && files.length > 1 && name ? path.join(s.dir, name) : (files[0]?.path || t.destination),
      };
      if (JSON.stringify(patch) !== JSON.stringify(Object.fromEntries(Object.keys(patch).map((k) => [k, t[k]])))) { Object.assign(t, patch, { updatedAt: Date.now() }); changed = true; }
    }
    if (changed) this.emit('update', this.list());
  }

  async shutdown() {
    clearInterval(this.timer);
    for (const h of this.procs.values()) h.kill();
    await this.aria2.stop();
  }
}

module.exports = { DownloadManager, isTorrentUrl };
