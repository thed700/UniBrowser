'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { normalizeInput } = require('../src/main/url-input');
const { parseLine, buildArgs } = require('../src/main/engines/ytdlp');
const { sizeOf, header } = require('../src/main/sniffer');
const { isTorrentUrl } = require('../src/main/downloads');

test('normalizeInput', () => {
  assert.equal(normalizeInput('https://a.com/x'), 'https://a.com/x');
  assert.equal(normalizeInput('example.com/path'), 'https://example.com/path');
  assert.equal(normalizeInput('localhost:3000'), 'https://localhost:3000');
  assert.equal(normalizeInput('magnet:?xt=urn:btih:abc'), 'magnet:?xt=urn:btih:abc');
  assert.equal(normalizeInput('how to cook rice'), 'https://duckduckgo.com/?q=how%20to%20cook%20rice');
  assert.equal(normalizeInput('   '), 'about:blank');
});

test('yt-dlp output parsing', () => {
  assert.deepEqual(parseLine('UNIPROG|1000|4000|NA|250.5'), { progress: { bytesDone: 1000, bytesTotal: 4000, speedBps: 251 } });
  assert.deepEqual(parseLine('UNIPROG|1000|NA|8000|NA'), { progress: { bytesDone: 1000, bytesTotal: 8000, speedBps: 0 } });
  assert.deepEqual(parseLine('[download] Destination: /tmp/a [x].mp4'), { destination: '/tmp/a [x].mp4' });
  assert.deepEqual(parseLine('[Merger] Merging formats into "/tmp/a.mp4"'), { destination: '/tmp/a.mp4' });
  assert.equal(parseLine('[info] something else'), null);
});

test('yt-dlp args', () => {
  const v = buildArgs({ url: 'https://x/y', dir: '/d', headers: { Referer: 'https://x/' } });
  assert.ok(v.includes('--merge-output-format') && v.includes('bv*+ba/b'));
  assert.deepEqual(v.slice(-2), ['--', 'https://x/y']);
  assert.ok(v.join(' ').includes('--add-header Referer:https://x/'));
  const a = buildArgs({ url: 'u', dir: '/d', options: { audioOnly: true, audioFormat: 'm4a' } });
  assert.ok(a.includes('-x') && a.includes('m4a'));
});

test('sniffer header helpers', () => {
  assert.equal(header({ 'Content-Type': ['video/mp4'] }, 'content-type'), 'video/mp4');
  assert.equal(sizeOf({ 'content-range': ['bytes 0-9/12345'] }), 12345);
  assert.equal(sizeOf({ 'Content-Length': ['777'] }), 777);
  assert.equal(sizeOf({}), null);
});

test('torrent url detection', () => {
  assert.ok(isTorrentUrl('magnet:?xt=urn:btih:abc'));
  assert.ok(isTorrentUrl('https://x/y.torrent?z=1'));
  assert.ok(!isTorrentUrl('https://x/y.zip'));
});
