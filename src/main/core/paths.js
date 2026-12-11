'use strict';
// All launcher folders live in %APPDATA%\NyxLauncher (shared libraries/assets, per-instance game dirs).
const path = require('path');
const { ensureDir } = require('./util');

let root = null;

function init(appDataDir) {
  root = path.join(appDataDir, 'NyxLauncher');
  for (const d of ['libraries', 'assets', 'versions', 'runtime', 'instances', 'natives', 'logs']) {
    ensureDir(path.join(root, d));
  }
  return root;
}

function dir(...parts) {
  if (!root) throw new Error('paths.init() was not called');
  return path.join(root, ...parts);
}

module.exports = { init, dir, get root() { return root; } };
