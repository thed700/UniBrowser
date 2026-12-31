'use strict';
const fs = require('node:fs');
const path = require('node:path');

/** Enables Ghostery's adblocker (uBlock-compatible filter lists) on a session. Returns a toggle. */
async function setupAdblock(ses, cacheDir) {
  const { ElectronBlocker } = require('@ghostery/adblocker-electron');
  fs.mkdirSync(cacheDir, { recursive: true });
  const blocker = await ElectronBlocker.fromPrebuiltAdsAndTracking(fetch, {
    path: path.join(cacheDir, 'engine.bin'),
    read: fs.promises.readFile,
    write: fs.promises.writeFile,
  });
  let enabled = false;
  const set = (on) => {
    if (on && !enabled) blocker.enableBlockingInSession(ses);
    else if (!on && enabled) blocker.disableBlockingInSession(ses);
    enabled = on;
    return enabled;
  };
  set(true);
  return { set, isEnabled: () => enabled };
}

module.exports = { setupAdblock };
