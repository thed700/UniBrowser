'use strict';
// Builders for the shared contracts (see /shared/schemas). Every object created
// here must validate against the JSON schemas; test/contracts.test.js enforces it.
const crypto = require('node:crypto');

const ENGINE_IDS = Object.freeze(['http', 'torrent', 'ytdlp']);
const newId = () => crypto.randomUUID();

function makeMediaCandidate({ url, pageUrl = '', kind, mime = null, sizeBytes = null, title = null, headers, source = 'network' }) {
  const c = { id: newId(), url, pageUrl, kind, source, mime, sizeBytes, title, detectedAt: Date.now() };
  if (headers && Object.keys(headers).length) c.headers = headers;
  return c;
}

function makeDownloadTask({ engine, url, pageUrl = null, headers, title = null, options }) {
  if (!ENGINE_IDS.includes(engine)) throw new Error(`unknown engine: ${engine}`);
  const now = Date.now();
  const source = { url, pageUrl };
  if (headers && Object.keys(headers).length) source.headers = headers;
  const task = {
    id: newId(), engine, state: 'queued', source, title,
    progress: { bytesDone: 0, bytesTotal: null, speedBps: 0 },
    destination: null, error: null, createdAt: now, updatedAt: now,
  };
  if (options) task.options = options;
  return task;
}

module.exports = { ENGINE_IDS, makeMediaCandidate, makeDownloadTask };
