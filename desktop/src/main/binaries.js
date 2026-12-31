'use strict';
const path = require('node:path');
const fs = require('node:fs');

const isWin = process.platform === 'win32';
const exe = (name) => (isWin ? `${name}.exe` : name);

function binDir() {
  if (process.env.UNIBROWSER_BIN_DIR) return process.env.UNIBROWSER_BIN_DIR;
  // Packaged: <resources>/bin. Dev: desktop/resources/bin/<win|linux>.
  if (process.resourcesPath && !process.defaultApp) {
    const packaged = path.join(process.resourcesPath, 'bin');
    if (fs.existsSync(packaged)) return packaged;
  }
  return path.join(__dirname, '..', '..', 'resources', 'bin', isWin ? 'win' : 'linux');
}

/** Absolute path of a bundled tool, or the bare name (resolved via PATH) if not bundled. */
function binPath(name) {
  const p = path.join(binDir(), exe(name));
  return fs.existsSync(p) ? p : exe(name);
}

module.exports = { binDir, binPath, exe, isWin };
