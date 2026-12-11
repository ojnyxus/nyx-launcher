'use strict';
const path = require('path');
const { app, BrowserWindow, safeStorage, shell } = require('electron');
const paths = require('./core/paths');
const store = require('./core/store');
const instances = require('./core/instances');
const launch = require('./core/launch');
const ipc = require('./ipc');

let win = null;

function createWindow() {
  win = new BrowserWindow({
    width: 1180,
    height: 720,
    minWidth: 980,
    minHeight: 620,
    frame: false,
    backgroundColor: '#0A0A0C',
    title: 'NYX Launcher',
    icon: path.join(__dirname, '..', '..', 'assets', 'icon.png'),
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });
  win.setMenuBarVisibility(false);
  win.loadFile(path.join(__dirname, '..', 'renderer', 'index.html'));
  // Never navigate inside the app window; open links in the system browser.
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https:\/\//.test(url)) shell.openExternal(url);
    return { action: 'deny' };
  });
  win.webContents.on('will-navigate', (e) => e.preventDefault());
  win.on('closed', () => (win = null));
}

const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (win) {
      if (win.isMinimized()) win.restore();
      win.focus();
    }
  });

  app.whenReady().then(() => {
    paths.init(app.getPath('appData'));
    if (safeStorage.isEncryptionAvailable()) {
      store.setCrypto({
        encrypt: (s) => safeStorage.encryptString(s).toString('base64'),
        decrypt: (s) => safeStorage.decryptString(Buffer.from(s, 'base64')),
      });
    }
    store.load();
    instances.ensureDefault();
    ipc.register(() => win);
    createWindow();
  });

  app.on('window-all-closed', () => {
    launch.stopAll();
    app.quit();
  });
}
