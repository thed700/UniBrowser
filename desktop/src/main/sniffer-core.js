'use strict';
// Pure classification logic (no Electron imports) so it can be unit-tested.
// Keep in sync with android/browser-gecko/src/main/assets/sniffer/classify.js;
// both are checked against shared/fixtures/sniffer-cases.json.

const MIN_DIRECT_BYTES = 200 * 1024;
const SEGMENT_EXT = /\.(ts|m4s|cmfv|cmfa)(\?|#|$)/i;
const MEDIA_EXT = /\.(mp4|m4v|webm|mkv|mov|flv|avi|mp3|m4a|aac|ogg|oga|opus|wav|flac)(\?|#|$)/i;
const AUDIO_EXT = /\.(mp3|m4a|aac|ogg|oga|opus|wav|flac)(\?|#|$)/i;

/** @returns {'video'|'audio'|'hls'|'dash'|null} */
function classify({ url, mime, status, size }) {
  if (status !== 200 && status !== 206) return null;
  const m = (mime || '').split(';')[0].trim().toLowerCase();
  const u = String(url || '');

  if (SEGMENT_EXT.test(u) || m === 'video/mp2t' || m === 'video/iso.segment') return null;

  if (m === 'application/vnd.apple.mpegurl' || m === 'application/x-mpegurl' || m === 'audio/mpegurl' || m === 'audio/x-mpegurl' || /\.m3u8(\?|#|$)/i.test(u)) return 'hls';
  if (m === 'application/dash+xml' || /\.mpd(\?|#|$)/i.test(u)) return 'dash';

  let kind = null;
  if (m.startsWith('video/')) kind = 'video';
  else if (m.startsWith('audio/')) kind = 'audio';
  else if (m === 'application/octet-stream' || m === 'binary/octet-stream' || m === '') {
    if (MEDIA_EXT.test(u)) kind = AUDIO_EXT.test(u) ? 'audio' : 'video';
  }
  if (!kind) return null;
  if (typeof size === 'number' && size < MIN_DIRECT_BYTES) return null;
  return kind;
}

module.exports = { classify, MIN_DIRECT_BYTES };
