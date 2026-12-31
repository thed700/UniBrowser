'use strict';
const { EventEmitter } = require('node:events');
const { WebContentsView } = require('electron');

const { normalizeInput } = require('./url-input');

class TabManager extends EventEmitter {
  constructor({ win, session, chromeHeight }) {
    super();
    this.win = win; this.session = session; this.chromeHeight = chromeHeight;
    this.panelWidth = 0;
    this.tabs = new Map(); this.order = []; this.activeId = null; this.nextId = 1;
  }

  create(input, { activate = true } = {}) {
    const id = this.nextId++;
    const view = new WebContentsView({ webPreferences: { session: this.session, sandbox: true, contextIsolation: true, nodeIntegration: false } });
    const tab = { id, view, url: '', title: 'New tab', loading: false, canGoBack: false, canGoForward: false };
    this.tabs.set(id, tab); this.order.push(id);
    this.win.contentView.addChildView(view);
    view.setVisible(false);
    const wc = view.webContents;

    const sync = () => {
      tab.url = wc.getURL() || tab.url;
      tab.title = wc.getTitle() || tab.url || 'New tab';
      tab.canGoBack = wc.navigationHistory.canGoBack();
      tab.canGoForward = wc.navigationHistory.canGoForward();
      this.emit('changed');
    };
    wc.on('page-title-updated', sync);
    wc.on('did-navigate', sync);
    wc.on('did-navigate-in-page', sync);
    wc.on('did-start-loading', () => { tab.loading = true; this.emit('changed'); });
    wc.on('did-stop-loading', () => { tab.loading = false; sync(); });
    wc.on('did-start-navigation', (d) => { if (d.isMainFrame && !d.isSameDocument) this.emit('navigating', id); });
    wc.on('will-navigate', (e, url) => { if (/^magnet:/i.test(url)) { e.preventDefault(); this.emit('magnet', url, tab); } });
    wc.setWindowOpenHandler(({ url }) => {
      if (/^magnet:/i.test(url)) { this.emit('magnet', url, tab); return { action: 'deny' }; }
      if (/^https?:/i.test(url)) this.create(url);
      return { action: 'deny' };
    });

    this.layout();
    if (activate) this.activate(id);
    if (input) wc.loadURL(normalizeInput(input)).catch(() => {});
    return id;
  }

  get(id) { return this.tabs.get(id) || null; }
  active() { return this.tabs.get(this.activeId) || null; }
  byWebContentsId(wcId) { for (const t of this.tabs.values()) if (t.view.webContents.id === wcId) return t; return null; }

  activate(id) {
    if (!this.tabs.has(id)) return;
    this.activeId = id;
    for (const t of this.tabs.values()) t.view.setVisible(t.id === id);
    this.emit('changed'); this.emit('activated', id);
  }

  close(id) {
    const tab = this.tabs.get(id); if (!tab) return;
    const idx = this.order.indexOf(id);
    this.win.contentView.removeChildView(tab.view);
    tab.view.webContents.close();
    this.tabs.delete(id); this.order.splice(idx, 1);
    this.emit('closed', id);
    if (this.order.length === 0) return this.create('about:blank');
    if (this.activeId === id) this.activate(this.order[Math.min(idx, this.order.length - 1)]);
    else this.emit('changed');
  }

  navigate(id, input) { this.tabs.get(id)?.view.webContents.loadURL(normalizeInput(input)).catch(() => {}); }
  back(id) { const h = this.tabs.get(id)?.view.webContents.navigationHistory; if (h?.canGoBack()) h.goBack(); }
  forward(id) { const h = this.tabs.get(id)?.view.webContents.navigationHistory; if (h?.canGoForward()) h.goForward(); }
  reload(id) { this.tabs.get(id)?.view.webContents.reload(); }

  setPanelWidth(w) { this.panelWidth = w; this.layout(); }

  layout() {
    const { width, height } = this.win.getContentBounds();
    const bounds = { x: 0, y: this.chromeHeight, width: Math.max(0, width - this.panelWidth), height: Math.max(0, height - this.chromeHeight) };
    for (const t of this.tabs.values()) t.view.setBounds(bounds);
  }

  snapshot() {
    return {
      activeId: this.activeId,
      tabs: this.order.map((id) => { const t = this.tabs.get(id); return { id, title: t.title, url: t.url, loading: t.loading, canGoBack: t.canGoBack, canGoForward: t.canGoForward }; }),
    };
  }
}

module.exports = { TabManager };
