'use strict';
const { app, BrowserWindow, ipcMain, session, shell } = require('electron');
const path = require('node:path');
const { TabManager } = require('./tabs');
const { attachSniffer } = require('./sniffer');
const { Aria2 } = require('./engines/aria2');
const { DownloadManager } = require('./downloads');

const CHROME_HEIGHT = 84;
const PANEL_WIDTH = 380;
const HOME = 'https://duckduckgo.com';

app.setName('UniBrowser');
if (!app.requestSingleInstanceLock()) { app.quit(); } else { main().catch((e) => { console.error(e); app.exit(1); }); }

async function main() {
  await app.whenReady();

  const ses = session.fromPartition('persist:unibrowser');
  ses.setPermissionRequestHandler((_wc, permission, cb) => cb(permission === 'fullscreen' || permission === 'clipboard-sanitized-write'));

  const win = new BrowserWindow({
    width: 1280, height: 800, minWidth: 720, minHeight: 480, title: 'UniBrowser', backgroundColor: '#14161a',
    webPreferences: { preload: path.join(__dirname, '..', 'preload', 'preload.js'), contextIsolation: true, sandbox: true, nodeIntegration: false },
  });
  win.setMenuBarVisibility(false);
  await win.loadFile(path.join(__dirname, '..', 'renderer', 'index.html'));
  const send = (channel, data) => { if (!win.isDestroyed()) win.webContents.send(channel, data); };

  // --- downloads (aria2c + yt-dlp) ---
  const downloadDir = process.env.UNIBROWSER_DOWNLOAD_DIR || path.join(app.getPath('downloads'), 'UniBrowser');
  const dm = new DownloadManager({ aria2: new Aria2({ downloadDir, dataDir: path.join(app.getPath('userData'), 'aria2') }), downloadDir });
  dm.on('update', (list) => send('downloads', list));
  try { await dm.init(); } catch (e) { console.error('[downloads] engine failed to start:', e.message); send('downloads', [{ id: 'engine-error', engine: 'http', state: 'failed', source: { url: 'aria2c' }, title: 'Download engine unavailable', error: e.message, progress: { bytesDone: 0, bytesTotal: null, speedBps: 0 }, createdAt: Date.now() }]); }

  // --- tabs + sniffer ---
  const tabs = new TabManager({ win, session: ses, chromeHeight: CHROME_HEIGHT });
  const candidates = new Map();                      // tabId -> Map(url -> MediaCandidate)
  const pushTabs = () => send('tabs', tabs.snapshot());
  const pushCandidates = () => {
    const t = tabs.active();
    send('candidates', { pageUrl: t?.url || '', title: t?.title || '', items: t ? [...(candidates.get(t.id)?.values() || [])] : [] });
  };
  tabs.on('changed', () => { pushTabs(); pushCandidates(); });
  tabs.on('navigating', (id) => { candidates.delete(id); pushCandidates(); });
  tabs.on('closed', (id) => candidates.delete(id));
  tabs.on('magnet', (url, tab) => dm.addUrl(url, { pageUrl: tab.url }));

  attachSniffer(ses,
    (wcId) => { const t = tabs.byWebContentsId(wcId); return t ? { url: t.url, title: t.title, userAgent: t.view.webContents.getUserAgent() } : null; },
    (wcId, candidate) => {
      const t = tabs.byWebContentsId(wcId); if (!t) return;
      const key = candidate.url.split('#')[0];
      const m = candidates.get(t.id) || new Map(); candidates.set(t.id, m);
      if (m.has(key) || m.size >= 100) return;
      m.set(key, candidate);
      if (tabs.activeId === t.id) pushCandidates();
    });

  // Route browser-initiated file downloads into aria2 (multi-connection, resumable).
  ses.on('will-download', (event, item, wc) => {
    event.preventDefault();
    const url = item.getURL();
    const tab = wc ? tabs.byWebContentsId(wc.id) : null;
    withCookies(url, { Referer: tab?.url || '' }, tab).then((headers) => dm.addUrl(url, { headers, pageUrl: tab?.url, title: item.getFilename() }));
  });

  async function withCookies(url, headers, tab) {
    const out = { ...headers };
    if (!out.Referer) delete out.Referer;
    if (tab) out['User-Agent'] = tab.view.webContents.getUserAgent();
    try {
      const cookies = await ses.cookies.get({ url });
      if (cookies.length) out.Cookie = cookies.map((c) => `${c.name}=${c.value}`).join('; ');
    } catch { /* cookies are best effort */ }
    return out;
  }

  // --- ad blocking (best effort; needs network on first run to fetch filter lists) ---
  let adblock = null;
  if (!process.env.UNIBROWSER_NO_ADBLOCK) {
    import('node:timers/promises').then(async ({ setTimeout: sleep }) => {
      try {
        const { setupAdblock } = require('./adblock');
        adblock = await Promise.race([setupAdblock(ses, path.join(app.getPath('userData'), 'adblock')), sleep(20000).then(() => { throw new Error('timed out'); })]);
        send('adblock', adblock.isEnabled());
      } catch (e) { console.error('[adblock] disabled:', e.message); send('adblock', false); }
    });
  }

  // --- IPC ---
  const active = () => tabs.active();
  ipcMain.on('tabs:new', (_e, url) => tabs.create(url || HOME));
  ipcMain.on('tabs:close', (_e, id) => tabs.close(id));
  ipcMain.on('tabs:activate', (_e, id) => tabs.activate(id));
  ipcMain.on('tabs:navigate', (_e, input) => active() && tabs.navigate(active().id, input));
  ipcMain.on('tabs:back', () => active() && tabs.back(active().id));
  ipcMain.on('tabs:forward', () => active() && tabs.forward(active().id));
  ipcMain.on('tabs:reload', () => active() && tabs.reload(active().id));
  ipcMain.on('ui:panel', (_e, open) => tabs.setPanelWidth(open ? PANEL_WIDTH : 0));
  ipcMain.on('adblock:set', (_e, on) => { if (adblock) send('adblock', adblock.set(!!on)); });

  ipcMain.on('dl:candidate', async (_e, candidateId) => {
    const t = active(); const c = t && [...(candidates.get(t.id)?.values() || [])].find((x) => x.id === candidateId);
    if (!c) return;
    if (c.kind === 'hls' || c.kind === 'dash') dm.addYtdlp(c.url, { pageUrl: c.pageUrl, headers: c.headers, title: c.title });
    else dm.addUrl(c.url, { pageUrl: c.pageUrl, headers: await withCookies(c.url, c.headers || {}, t), title: null });
  });
  ipcMain.on('dl:page', (_e, mode) => {
    const t = active(); if (!t || !/^https?:/i.test(t.url)) return;
    dm.addYtdlp(t.url, { pageUrl: t.url, title: t.title, audioOnly: mode === 'audio' });
  });
  ipcMain.on('dl:url', (_e, url) => { const u = String(url || '').trim(); if (u) dm.addUrl(u); });
  ipcMain.on('dl:pause', (_e, id) => dm.pause(id));
  ipcMain.on('dl:resume', (_e, id) => dm.resume(id));
  ipcMain.on('dl:cancel', (_e, id) => dm.cancel(id));
  ipcMain.on('dl:remove', (_e, id) => dm.remove(id));
  ipcMain.on('dl:reveal', (_e, id) => { const t = dm.tasks.get(id); if (t?.destination) shell.showItemInFolder(t.destination); else shell.openPath(downloadDir); });

  win.on('resize', () => tabs.layout());
  win.webContents.on('did-finish-load', () => { pushTabs(); pushCandidates(); send('downloads', dm.list()); });
  tabs.create(process.env.UNIBROWSER_SMOKE ? 'about:blank' : HOME);

  let quitting = false;
  app.on('before-quit', async (e) => { if (quitting) return; e.preventDefault(); quitting = true; await dm.shutdown().catch(() => {}); app.exit(0); });
  app.on('window-all-closed', () => app.quit());
  app.on('second-instance', () => { if (win.isMinimized()) win.restore(); win.focus(); });

  if (process.env.UNIBROWSER_SMOKE) require('./smoke').run({ tabs, dm, candidates }).then(() => app.quit(), (e) => { console.error('SMOKE_FAIL', e.message); app.exit(1); });
}
