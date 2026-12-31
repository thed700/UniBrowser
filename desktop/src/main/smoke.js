'use strict';
// End-to-end smoke test (dev only): UNIBROWSER_SMOKE=1 xvfb-run electron . --no-sandbox
// Serves a page with a <video>, checks the sniffer sees it, then downloads it through aria2c.
const http = require('node:http');
const fs = require('node:fs');

const SIZE = 1536 * 1024;
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
async function until(fn, ms, what) { const end = Date.now() + ms; for (;;) { const v = await fn(); if (v) return v; if (Date.now() > end) throw new Error(`timeout waiting for ${what}`); await wait(200); } }

async function run({ tabs, dm, candidates }) {
  const body = Buffer.alloc(SIZE, 7);
  const server = http.createServer((req, res) => {
    if (req.url === '/') { res.setHeader('content-type', 'text/html'); return res.end('<!doctype html><title>smoke</title><video src="/clip.mp4" preload="auto" muted autoplay></video>'); }
    if (req.url.startsWith('/clip.mp4')) {
      res.setHeader('content-type', 'video/mp4'); res.setHeader('accept-ranges', 'bytes');
      const m = /bytes=(\d+)-(\d*)/.exec(req.headers.range || '');
      if (m) {
        const start = Number(m[1]); const end = m[2] ? Math.min(Number(m[2]), SIZE - 1) : SIZE - 1;
        res.writeHead(206, { 'content-range': `bytes ${start}-${end}/${SIZE}`, 'content-length': end - start + 1 });
        return res.end(body.subarray(start, end + 1));
      }
      res.setHeader('content-length', SIZE); return res.end(body);
    }
    res.statusCode = 404; res.end();
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${server.address().port}`;

  const id = tabs.create(`${base}/`);
  const cand = await until(() => [...(candidates.get(id)?.values() || [])].find((c) => c.url.endsWith('/clip.mp4')), 20000, 'sniffed candidate');
  console.log('SMOKE sniffed:', cand.kind, cand.url, cand.sizeBytes);
  if (cand.kind !== 'video') throw new Error(`unexpected kind ${cand.kind}`);

  const task = await dm.addUrl(cand.url, { headers: cand.headers });
  const done = await until(() => { const t = dm.tasks.get(task.id); if (t.state === 'failed') throw new Error(t.error); return t.state === 'completed' && t; }, 30000, 'download completion');
  const size = fs.statSync(done.destination).size;
  console.log('SMOKE downloaded:', done.destination, size);
  if (size !== SIZE) throw new Error(`size mismatch ${size} != ${SIZE}`);
  server.close();
  console.log('SMOKE_OK');
}

module.exports = { run };
