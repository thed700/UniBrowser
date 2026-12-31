'use strict';
// Integration test for the aria2c sidecar + DownloadManager. Skipped when aria2c is not available
// (run `npm run fetch-binaries -- linux` first).
const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { binPath } = require('../src/main/binaries');
const { Aria2 } = require('../src/main/engines/aria2');
const { DownloadManager } = require('../src/main/downloads');

const hasAria2 = spawnSync(binPath('aria2c'), ['--version'], { stdio: 'ignore' }).status === 0;

test('aria2 sidecar downloads a file through DownloadManager', { skip: !hasAria2 && 'aria2c not available', timeout: 60000 }, async () => {
  const SIZE = 3 * 1024 * 1024;
  const body = Buffer.alloc(SIZE, 42);
  const server = http.createServer((req, res) => {
    res.setHeader('accept-ranges', 'bytes');
    const m = /bytes=(\d+)-(\d*)/.exec(req.headers.range || '');
    if (m) { const s = +m[1], e = m[2] ? Math.min(+m[2], SIZE - 1) : SIZE - 1; res.writeHead(206, { 'content-range': `bytes ${s}-${e}/${SIZE}`, 'content-length': e - s + 1 }); return res.end(body.subarray(s, e + 1)); }
    res.writeHead(200, { 'content-length': SIZE }); res.end(body);
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'uni-'));
  const dm = new DownloadManager({ aria2: new Aria2({ downloadDir: path.join(tmp, 'dl'), dataDir: path.join(tmp, 'data') }), downloadDir: path.join(tmp, 'dl') });
  await dm.init();
  try {
    const task = await dm.addUrl(`http://127.0.0.1:${server.address().port}/data.bin`, { headers: { Referer: 'http://example.test/' } });
    assert.equal(task.engine, 'http');
    const deadline = Date.now() + 30000;
    let t;
    while (Date.now() < deadline) { t = dm.tasks.get(task.id); if (t.state === 'completed' || t.state === 'failed') break; await new Promise((r) => setTimeout(r, 250)); }
    assert.equal(t.state, 'completed', t.error);
    assert.equal(fs.statSync(t.destination).size, SIZE);
    assert.equal(t.progress.bytesTotal, SIZE);

    const magnet = await dm.addUrl('magnet:?xt=urn:btih:0123456789abcdef0123456789abcdef01234567');
    assert.equal(magnet.engine, 'torrent');
    await dm.cancel(magnet.id);
    assert.equal(dm.tasks.get(magnet.id).state, 'canceled');
  } finally {
    await dm.shutdown(); server.close(); fs.rmSync(tmp, { recursive: true, force: true });
  }
});
