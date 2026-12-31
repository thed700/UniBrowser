'use strict';
const SEARCH = 'https://duckduckgo.com/?q=';

/** Turns whatever the user typed in the address bar into a loadable URL. */
function normalizeInput(input) {
  const s = String(input || '').trim();
  if (!s) return 'about:blank';
  if (/^(https?:|magnet:|file:|about:)/i.test(s)) return s;
  if (/^[^\s/]+\.[^\s/]{2,}(\/\S*)?$/.test(s) || /^localhost(:\d+)?(\/\S*)?$/.test(s)) return `https://${s}`;
  return SEARCH + encodeURIComponent(s);
}

module.exports = { normalizeInput, SEARCH };
