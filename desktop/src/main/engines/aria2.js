'use strict';
// aria2c sidecar controlled over JSON-RPC (HTTP, HTTPS, magnet, .torrent).
const { spawn } = require('node:child_process');
const crypto = require('node:crypto');
const fs = require('node:fs');
const net = require('node:net');
const path = require('node:path');
const { binPath } = require('../binaries');

const STATUS_KEYS = ['gid', 'status', 'totalLength', 'completedLength', 'downloadSpeed', 'errorMessage', 'files', 'bittorrent', 'followedBy', 'dir'];

function freePort() {
  return new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.once('error', reject);
    srv.listen(0, '127.0.0.1', () => { const { port } = srv.address(); srv.close(() => resolve(port)); });
  });
}

class Aria2 {
  constructor({ downloadDir, dataDir }) {
    this.downloadDir = downloadDir;
    this.dataDir = dataDir;
    this.secret = crypto.randomBytes(16).toString('hex');
    this.proc = null;
    this.port = 0;
    this.nextId = 1;
  }

  async start() {
    fs.mkdirSync(this.downloadDir, { recursive: true });
    fs.mkdirSync(this.dataDir, { recursive: true });
    const session = path.join(this.dataDir, 'aria2.session');
    if (!fs.existsSync(session)) fs.writeFileSync(session, '');
    this.port = await freePort();
    const args = [
      '--enable-rpc', `--rpc-listen-port=${this.port}`, `--rpc-secret=${this.secret}`, '--rpc-listen-all=false',
      `--dir=${this.downloadDir}`, `--input-file=${session}`, `--save-session=${session}`, '--save-session-interval=30',
      '--continue=true', '--auto-file-renaming=true', '--allow-overwrite=false', '--file-allocation=none',
      '--max-concurrent-downloads=5', '--max-connection-per-server=16', '--split=16', '--min-split-size=1M',
      '--seed-time=0', '--enable-dht=true', '--bt-enable-lpd=true', '--summary-interval=0', '--console-log-level=warn',
    ];
    this.proc = spawn(binPath('aria2c'), args, { stdio: ['ignore', 'ignore', 'pipe'], windowsHide: true });
    this.stderr = '';
    this.proc.stderr.on('data', (d) => { this.stderr = (this.stderr + d).slice(-4000); });
    this.exited = new Promise((resolve) => this.proc.once('exit', (code) => resolve(code)));
    let spawnError = null;
    this.proc.once('error', (e) => { spawnError = e; });

    const deadline = Date.now() + 15000;
    for (;;) {
      if (spawnError) throw new Error(`cannot start aria2c: ${spawnError.message}`);
      if (this.proc.exitCode !== null) throw new Error(`aria2c exited early (${this.proc.exitCode}): ${this.stderr}`);
      try { await this.call('getVersion'); return; } catch { /* not ready yet */ }
      if (Date.now() > deadline) throw new Error('aria2c RPC did not become ready');
      await new Promise((r) => setTimeout(r, 150));
    }
  }

  async call(method, ...params) {
    const res = await fetch(`http://127.0.0.1:${this.port}/jsonrpc`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ jsonrpc: '2.0', id: String(this.nextId++), method: `aria2.${method}`, params: [`token:${this.secret}`, ...params] }),
    });
    const body = await res.json();
    if (body.error) throw new Error(`aria2.${method}: ${body.error.message}`);
    return body.result;
  }

  addUri(url, { headers = {}, dir } = {}) {
    const options = {};
    const lines = Object.entries(headers).map(([k, v]) => `${k}: ${v}`);
    if (lines.length) options.header = lines;
    if (dir) options.dir = dir;
    return this.call('addUri', [url], options);
  }

  pause(gid) { return this.call('forcePause', gid); }
  unpause(gid) { return this.call('unpause', gid); }
  async remove(gid) {
    try { await this.call('forceRemove', gid); } catch { /* already stopped */ }
    try { await this.call('removeDownloadResult', gid); } catch { /* none */ }
  }

  async snapshot() {
    const [active, waiting, stopped] = await Promise.all([
      this.call('tellActive', STATUS_KEYS),
      this.call('tellWaiting', 0, 200, STATUS_KEYS),
      this.call('tellStopped', 0, 200, STATUS_KEYS),
    ]);
    return [...active, ...waiting, ...stopped];
  }

  async stop() {
    if (!this.proc || this.proc.exitCode !== null) return;
    try { await this.call('saveSession'); await this.call('forceShutdown'); } catch { /* fall through */ }
    const done = await Promise.race([this.exited, new Promise((r) => setTimeout(() => r('timeout'), 3000))]);
    if (done === 'timeout') this.proc.kill();
  }
}

module.exports = { Aria2 };
