'use strict';
// Keep in sync with desktop/src/main/sniffer-core.js; both are checked against
// shared/fixtures/sniffer-cases.json by desktop/test/contracts.test.js.
(function (root) {
  var MIN_DIRECT_BYTES = 200 * 1024;
  var SEGMENT_EXT = /\.(ts|m4s|cmfv|cmfa)(\?|#|$)/i;
  var MEDIA_EXT = /\.(mp4|m4v|webm|mkv|mov|flv|avi|mp3|m4a|aac|ogg|oga|opus|wav|flac)(\?|#|$)/i;
  var AUDIO_EXT = /\.(mp3|m4a|aac|ogg|oga|opus|wav|flac)(\?|#|$)/i;

  function classify(r) {
    var status = r.status, size = r.size;
    if (status !== 200 && status !== 206) return null;
    var m = String(r.mime || '').split(';')[0].trim().toLowerCase();
    var u = String(r.url || '');
    if (SEGMENT_EXT.test(u) || m === 'video/mp2t' || m === 'video/iso.segment') return null;
    if (m === 'application/vnd.apple.mpegurl' || m === 'application/x-mpegurl' || m === 'audio/mpegurl' || m === 'audio/x-mpegurl' || /\.m3u8(\?|#|$)/i.test(u)) return 'hls';
    if (m === 'application/dash+xml' || /\.mpd(\?|#|$)/i.test(u)) return 'dash';
    var kind = null;
    if (m.indexOf('video/') === 0) kind = 'video';
    else if (m.indexOf('audio/') === 0) kind = 'audio';
    else if (m === 'application/octet-stream' || m === 'binary/octet-stream' || m === '') {
      if (MEDIA_EXT.test(u)) kind = AUDIO_EXT.test(u) ? 'audio' : 'video';
    }
    if (!kind) return null;
    if (typeof size === 'number' && size < MIN_DIRECT_BYTES) return null;
    return kind;
  }

  root.UniClassify = classify;
  if (typeof module !== 'undefined' && module.exports) module.exports = { classify: classify };
})(typeof globalThis !== 'undefined' ? globalThis : this);
