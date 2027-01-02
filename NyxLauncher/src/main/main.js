'use strict';
const path = require('path');
const { app, BrowserWindow, Menu, Tray, nativeImage, safeStorage, shell } = require('electron');
const paths = require('./core/paths');
const store = require('./core/store');
const instances = require('./core/instances');
const launch = require('./core/launch');
const ipc = require('./ipc');

let win = null;
let tray = null;

function showWindow() {
  if (!win) return;
  win.show();
  if (win.isMinimized()) win.restore();
  win.focus();
}

/** Minimising hides the launcher next to the clock; it keeps running (game, Discord status, party voice). */
function hideToTray() {
  if (!win || store.get().settings.minimizeToTray === false) return;
  if (!tray) {
    try {
      const icon = nativeImage.createFromPath(path.join(__dirname, '..', '..', 'assets', 'icon.png'));
      tray = new Tray(icon.resize({ width: process.platform === 'darwin' ? 18 : 32, height: process.platform === 'darwin' ? 18 : 32 }));
      tray.setToolTip('NYX Launcher');
      tray.setContextMenu(Menu.buildFromTemplate([{ label: 'Open NYX Launcher', click: showWindow }, { type: 'separator' }, { label: 'Quit', click: () => { launch.stopAll(); app.quit(); } }]));
      tray.on('click', showWindow);
    } catch { return; } // no tray on this desktop: stay a normal minimised window
  }
  win.hide();
}

function createWindow() {
  win = new BrowserWindow({
    width: 1180,
    height: 720,
    minWidth: 980,
    minHeight: 620,
    // macOS keeps its own traffic-light buttons; elsewhere the launcher draws its own title bar
    ...(process.platform === 'darwin' ? { titleBarStyle: 'hiddenInset', trafficLightPosition: { x: 14, y: 13 } } : { frame: false }),
    show: false, // shown on ready-to-show: no white flash before the splash is painted
    backgroundColor: '#0a0e1d',
    title: 'NYX Launcher',
    icon: path.join(__dirname, '..', '..', 'assets', 'icon.png'),
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      backgroundThrottling: false, // party voice keeps working while hidden
    },
  });
  // the microphone (party voice) is the only permission the launcher window ever gets
  win.webContents.session.setPermissionRequestHandler((wc, permission, cb) => cb(permission === 'media' && wc === win.webContents));
  win.setMenuBarVisibility(false);
  win.once('ready-to-show', () => win.show());
  win.loadFile(path.join(__dirname, '..', 'renderer', 'index.html'));
  // Never navigate inside the app window; open links in the system browser.
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https:\/\//.test(url)) shell.openExternal(url);
    return { action: 'deny' };
  });
  win.webContents.on('will-navigate', (e) => e.preventDefault());
  win.on('minimize', hideToTray);
  win.on('closed', () => (win = null));
}

const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
} else {
  app.on('second-instance', showWindow); // starting NYX again brings the hidden window back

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
    // without a menu macOS has no Cmd+C / Cmd+V / Cmd+Q
    if (process.platform === 'darwin') Menu.setApplicationMenu(Menu.buildFromTemplate([{ role: 'appMenu' }, { role: 'editMenu' }, { role: 'windowMenu' }]));
    createWindow();
  });

  app.on('window-all-closed', () => {
    launch.stopAll();
    app.quit();
  });
}
