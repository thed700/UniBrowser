'use strict';
const $ = (id) => document.getElementById(id);
const el = (tag, props = {}, ...kids) => {
  const n = Object.assign(document.createElement(tag), props);
  for (const k of kids) n.append(k);
  return n;
};
const fmtBytes = (n) => {
  if (n == null) return '?';
  const u = ['B', 'KB', 'MB', 'GB', 'TB']; let i = 0;
  while (n >= 1024 && i < u.length - 1) { n /= 1024; i++; }
  return `${n.toFixed(i ? 1 : 0)} ${u[i]}`;
};
const shortUrl = (u) => { try { const x = new URL(u); return x.host + x.pathname.slice(-40); } catch { return u; } };

let state = { activeId: null, tabs: [] };
let candidates = { items: [] };
let panelOpen = false;

// --- tabs & toolbar ---
uni.tabs.onChange((s) => {
  state = s;
  const strip = $('tabs'); strip.replaceChildren();
  for (const t of s.tabs) {
    const tab = el('div', { className: `tab${t.id === s.activeId ? ' active' : ''}`, title: t.url },
      el('span', { className: 't', textContent: (t.loading ? '⏳ ' : '') + (t.title || 'New tab') }),
      el('button', { className: 'x', textContent: '✕', onclick: (e) => { e.stopPropagation(); uni.tabs.close(t.id); } }));
    tab.onclick = () => uni.tabs.activate(t.id);
    strip.append(tab);
  }
  const a = s.tabs.find((t) => t.id === s.activeId);
  $('back').disabled = !a?.canGoBack; $('forward').disabled = !a?.canGoForward;
  if (a && document.activeElement !== $('url')) $('url').value = a.url === 'about:blank' ? '' : a.url;
});
$('newtab').onclick = () => uni.tabs.create();
$('back').onclick = () => uni.tabs.back();
$('forward').onclick = () => uni.tabs.forward();
$('reload').onclick = () => uni.tabs.reload();
$('url').addEventListener('keydown', (e) => { if (e.key === 'Enter') { uni.tabs.navigate(e.target.value); e.target.blur(); } });
$('url').addEventListener('focus', (e) => e.target.select());
window.addEventListener('keydown', (e) => {
  if (e.ctrlKey && e.key === 'l') { $('url').focus(); e.preventDefault(); }
  if (e.ctrlKey && e.key === 't') { uni.tabs.create(); e.preventDefault(); }
  if (e.ctrlKey && e.key === 'w' && state.activeId) { uni.tabs.close(state.activeId); e.preventDefault(); }
});

// --- panel ---
function setPanel(open) { panelOpen = open; $('panel').hidden = !open; uni.ui.setPanel(open); }
$('media').onclick = () => setPanel(!panelOpen);
for (const b of document.querySelectorAll('#panel-tabs button')) b.onclick = () => showPane(b.dataset.tab);
function showPane(name) {
  for (const b of document.querySelectorAll('#panel-tabs button')) b.classList.toggle('active', b.dataset.tab === name);
  $('pane-media').hidden = name !== 'media'; $('pane-downloads').hidden = name !== 'downloads';
}
uni.ui.onAdblock((on) => { $('adblock').classList.toggle('on', on); $('adblock').dataset.on = on ? '1' : ''; });
$('adblock').onclick = () => uni.ui.setAdblock(!$('adblock').dataset.on);

// --- media ---
uni.media.onChange((c) => {
  candidates = c;
  const n = c.items.length;
  $('badge').hidden = n === 0; $('badge').textContent = n;
  const list = $('candidates'); list.replaceChildren();
  $('no-candidates').hidden = n > 0;
  for (const m of c.items) {
    list.append(el('li', { className: 'item' },
      el('div', { className: 'name', title: m.url, textContent: shortUrl(m.url) }),
      el('div', { className: 'meta' }, el('span', { className: 'pill', textContent: m.kind }), el('span', { textContent: m.sizeBytes != null ? fmtBytes(m.sizeBytes) : '' })),
      el('div', { className: 'actions' }, el('button', { className: 'primary', textContent: 'Download', onclick: () => { uni.media.download(m.id); showPane('downloads'); } }))));
  }
});
$('dl-video').onclick = () => { uni.media.downloadPage('video'); showPane('downloads'); };
$('dl-audio').onclick = () => { uni.media.downloadPage('audio'); showPane('downloads'); };

// --- downloads ---
$('add-form').onsubmit = (e) => { e.preventDefault(); const v = $('add-url').value.trim(); if (v) { uni.downloads.addUrl(v); $('add-url').value = ''; } };
uni.downloads.onChange((tasks) => {
  const list = $('downloads'); list.replaceChildren();
  $('no-downloads').hidden = tasks.length > 0;
  for (const t of tasks) {
    const p = t.progress || {};
    const pct = p.bytesTotal ? Math.min(100, (p.bytesDone / p.bytesTotal) * 100) : (t.state === 'completed' ? 100 : 0);
    const name = t.title || t.destination || t.source.url;
    const btn = (label, fn) => el('button', { textContent: label, onclick: fn });
    const actions = el('div', { className: 'actions' });
    if (t.state === 'downloading' || t.state === 'queued') actions.append(btn('Pause', () => uni.downloads.pause(t.id)));
    if (t.state === 'paused' || t.state === 'failed') actions.append(btn(t.state === 'failed' ? 'Retry' : 'Resume', () => uni.downloads.resume(t.id)));
    if (t.state === 'completed') actions.append(btn('Show', () => uni.downloads.reveal(t.id)));
    if (['downloading', 'queued', 'paused'].includes(t.state)) actions.append(btn('Cancel', () => uni.downloads.cancel(t.id)));
    else actions.append(btn('Remove', () => uni.downloads.remove(t.id)));
    list.append(el('li', { className: `item state-${t.state}` },
      el('div', { className: 'name', title: t.source.url, textContent: name }),
      el('div', { className: 'meta' }, el('span', { className: 'pill', textContent: t.engine }), el('span', { textContent: t.state }),
        el('span', { textContent: p.bytesTotal ? `${fmtBytes(p.bytesDone)} / ${fmtBytes(p.bytesTotal)}` : fmtBytes(p.bytesDone || 0) }),
        el('span', { textContent: p.speedBps ? `${fmtBytes(p.speedBps)}/s` : '' })),
      el('div', { className: 'bar' }, el('div', { style: `width:${pct}%` })),
      t.error ? el('div', { className: 'err', textContent: t.error }) : '',
      actions));
  }
});
