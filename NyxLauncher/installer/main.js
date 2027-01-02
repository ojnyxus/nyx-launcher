'use strict';
// NYX Setup: a branded window that runs the real NSIS installer (embedded in resources/payload) silently, shows the
// progress, adds the shortcuts the user picked and starts the launcher. The launcher is installed by NSIS, so Windows
// "Apps" lists it and the launcher's automatic updates work exactly as with a normal installer.
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawn } = require('child_process');
const { app, BrowserWindow, dialog, ipcMain } = require('electron');
const lib = require('./lib');

let win = null;
let child = null;
const payloadDir = () => (app.isPackaged ? path.join(process.resourcesPath, 'payload') : path.join(__dirname, 'payload'));

function manifest() {
  try { return lib.parseManifest(fs.readFileSync(path.join(payloadDir(), 'manifest.json'), 'utf8')); } catch (e) { return { error: e.message }; }
}

async function dirSize(dir) {
  let total = 0;
  const stack = [dir];
  while (stack.length) {
    const d = stack.pop();
    let entries = [];
    try { entries = await fs.promises.readdir(d, { withFileTypes: true }); } catch { continue; }
    for (const e of entries) {
      const p = path.join(d, e.name);
      if (e.isDirectory()) stack.push(p);
      else { try { total += (await fs.promises.stat(p)).size; } catch { /* file vanished */ } }
    }
  }
  return total;
}

function createWindow() {
  win = new BrowserWindow({
    width: 860, height: 540, resizable: false, maximizable: false, frame: false, show: false, backgroundColor: '#0a0e1d',
    title: 'NYX Setup', icon: path.join(__dirname, 'assets', 'icon.png'),
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, nodeIntegration: false, sandbox: true },
  });
  win.setMenuBarVisibility(false);
  win.loadFile(path.join(__dirname, 'renderer', 'index.html'));
  win.once('ready-to-show', () => win.show());
  win.webContents.on('will-navigate', (e) => e.preventDefault());
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
}

if (!app.requestSingleInstanceLock()) app.quit();
else {
  app.whenReady().then(createWindow);
  app.on('window-all-closed', () => app.quit());

  ipcMain.handle('setup:info', () => {
    const m = manifest();
    return { manifest: m, dir: lib.defaultDir(process.env.LOCALAPPDATA || path.join(os.homedir(), 'AppData', 'Local')), platform: process.platform };
  });

  ipcMain.handle('setup:pickDir', async (_e, current) => {
    const r = await dialog.showOpenDialog(win, { title: 'Install NYX Launcher to...', properties: ['openDirectory', 'createDirectory'], defaultPath: String(current || '') });
    return r.canceled ? null : path.join(r.filePaths[0], 'NYX Launcher');
  });

  ipcMain.handle('setup:install', async (_e, opts) => {
    if (child) throw new Error('An installation is already running.');
    const m = manifest();
    if (m.error) throw new Error(m.error);
    const v = lib.validateDir(opts && opts.dir);
    if (!v.ok) throw new Error(v.error);
    try { // fail early and clearly when the folder is not writable
      fs.mkdirSync(v.dir, { recursive: true });
      const probe = path.join(v.dir, '.nyx-write-test');
      fs.writeFileSync(probe, 'x'); fs.rmSync(probe);
    } catch { throw new Error('Cannot write to that folder. Pick another one.'); }

    const exe = path.join(payloadDir(), m.file);
    if (!fs.existsSync(exe)) throw new Error('The installer file is missing from this setup program. Download it again.');

    child = spawn(exe, lib.installerArgs(v.dir), { windowsVerbatimArguments: true, windowsHide: true, stdio: 'ignore' });
    const timer = setInterval(async () => {
      const now = await dirSize(v.dir);
      if (win && !win.isDestroyed()) win.webContents.send('setup:progress', lib.estimateProgress(now, m.installedBytes, false));
    }, 400);
    const code = await new Promise((resolve) => { child.once('error', () => resolve(-1)); child.once('exit', (c) => resolve(c == null ? -1 : c)); });
    clearInterval(timer);
    child = null;
    if (code !== 0) throw new Error(lib.explainExit(code));

    if (opts && opts.desktopShortcut === false) {
      for (const base of [app.getPath('desktop'), path.join(os.homedir(), 'Desktop')]) {
        try { fs.rmSync(path.join(base, 'NYX Launcher.lnk'), { force: true }); } catch { /* ignore */ }
      }
    }
    if (win && !win.isDestroyed()) win.webContents.send('setup:progress', 100);
    return { dir: v.dir };
  });

  ipcMain.handle('setup:launch', (_e, dir) => {
    const v = lib.validateDir(dir);
    if (!v.ok) throw new Error(v.error);
    spawn(path.join(v.dir, 'NYX Launcher.exe'), [], { detached: true, stdio: 'ignore' }).unref();
    setTimeout(() => app.quit(), 400);
  });
  ipcMain.handle('setup:quit', () => { if (child) return false; app.quit(); return true; });
  ipcMain.handle('setup:minimize', () => win && win.minimize());
}
