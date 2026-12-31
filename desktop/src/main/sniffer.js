'use strict';
// Electron wiring for the sniffer. Uses onResponseStarted so it never competes with the
// ad blocker for the (single-listener) onBeforeRequest / onHeadersReceived hooks.
const { classify } = require('./sniffer-core');
const { makeMediaCandidate } = require('./contracts');

function header(headers, name) {
  const key = Object.keys(headers || {}).find((k) => k.toLowerCase() === name);
  const v = key ? headers[key] : undefined;
  return Array.isArray(v) ? v[0] : v;
}

function sizeOf(headers) {
  const range = header(headers, 'content-range');          // "bytes 0-1023/987654"
  const total = range && /\/(\d+)$/.exec(range);
  if (total) return Number(total[1]);
  const len = header(headers, 'content-length');
  return len !== undefined && /^\d+$/.test(len) ? Number(len) : null;
}

/**
 * @param {Electron.Session} ses
 * @param {(webContentsId:number) => ({url:string,title:string,userAgent:string}|null)} pageOf
 * @param {(webContentsId:number, candidate:object) => void} onCandidate
 */
function attachSniffer(ses, pageOf, onCandidate) {
  ses.webRequest.onResponseStarted({ urls: ['http://*/*', 'https://*/*'] }, (details) => {
    const mime = header(details.responseHeaders, 'content-type') || null;
    const size = sizeOf(details.responseHeaders);
    const kind = classify({ url: details.url, mime, status: details.statusCode, size });
    if (!kind) return;
    const page = pageOf(details.webContentsId);
    if (!page) return;
    onCandidate(details.webContentsId, makeMediaCandidate({
      url: details.url, pageUrl: page.url, kind, mime: mime && mime.split(';')[0].trim(), sizeBytes: size,
      title: page.title || null, headers: { Referer: page.url, 'User-Agent': page.userAgent },
    }));
  });
}

module.exports = { attachSniffer, sizeOf, header };
