'use strict';
// Reports media responses to the host app over native messaging ("browser" app id).
const seen = new Set();

function header(headers, name) {
  for (const h of headers || []) if (h.name.toLowerCase() === name) return h.value;
  return undefined;
}

function sizeOf(headers) {
  const range = header(headers, 'content-range');
  const m = range && /\/(\d+)$/.exec(range);
  if (m) return Number(m[1]);
  const len = header(headers, 'content-length');
  return len && /^\d+$/.test(len) ? Number(len) : null;
}

browser.webRequest.onResponseStarted.addListener((d) => {
  const mime = header(d.responseHeaders, 'content-type') || null;
  const size = sizeOf(d.responseHeaders);
  const kind = UniClassify({ url: d.url, mime: mime, status: d.statusCode, size: size });
  if (!kind) return;
  const key = d.url.split('#')[0];
  if (seen.has(key)) return;
  seen.add(key);
  if (seen.size > 5000) seen.clear();
  browser.runtime.sendNativeMessage('browser', {
    type: 'media',
    url: d.url,
    pageUrl: d.documentUrl || d.originUrl || '',
    kind: kind,
    mime: mime ? mime.split(';')[0].trim() : null,
    sizeBytes: size,
    detectedAt: Date.now(),
  }).catch(() => {});
}, { urls: ['http://*/*', 'https://*/*'] }, ['responseHeaders']);

// Forget what we saw when a tab navigates, so reloaded pages report again.
browser.webNavigation && browser.webNavigation.onCommitted.addListener(() => seen.clear());
