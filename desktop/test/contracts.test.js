'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const { makeMediaCandidate, makeDownloadTask } = require('../src/main/contracts');
const { classify } = require('../src/main/sniffer-core');
const androidClassify = require('../../android/browser-gecko/src/main/assets/sniffer/classify.js').classify;

let validators;
test.before(async () => { validators = (await import('../scripts/validate-contracts.mjs')).loadValidators(); });

test('builders produce schema-valid objects', () => {
  const c = makeMediaCandidate({ url: 'https://a/b.mp4', pageUrl: 'https://a/', kind: 'video', mime: 'video/mp4', sizeBytes: 123456, headers: { Referer: 'https://a/' } });
  assert.ok(validators['media-candidate'](c), JSON.stringify(validators['media-candidate'].errors));
  for (const engine of ['http', 'torrent', 'ytdlp']) {
    const t = makeDownloadTask({ engine, url: 'https://a/file', pageUrl: 'https://a/', headers: { Cookie: 'x=1' }, options: engine === 'ytdlp' ? { audioOnly: true, audioFormat: 'mp3' } : undefined });
    assert.ok(validators['download-task'](t), JSON.stringify(validators['download-task'].errors));
  }
  assert.throws(() => makeDownloadTask({ engine: 'ftp', url: 'x' }));
});

test('fixtures: valid pass, invalid fail', () => {
  const dir = path.join(__dirname, '..', '..', 'shared', 'fixtures');
  let n = 0;
  for (const f of fs.readdirSync(dir).filter((x) => /\.(valid|invalid)/.test(x))) {
    const [name, kind] = f.split('.');
    const ok = validators[name](JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8')));
    assert.equal(ok, kind === 'valid', f);
    n++;
  }
  assert.ok(n >= 10);
});

test('desktop and android sniffers agree with shared cases', () => {
  const { cases } = JSON.parse(fs.readFileSync(path.join(__dirname, '..', '..', 'shared', 'fixtures', 'sniffer-cases.json'), 'utf8'));
  for (const c of cases) {
    const input = { url: c.url, mime: c.mime, status: c.status, size: c.size };
    assert.equal(classify(input), c.expect, `desktop: ${c.name}`);
    assert.equal(androidClassify(input), c.expect, `android: ${c.name}`);
  }
});
