'use strict';
// IPC bridge between the UI (renderer) and the core modules. Every handler returns { ok, data | error }.
const os = require('os');
const { app, ipcMain, shell, BrowserWindow } = require('electron');
const { spawn } = require('child_process');
const paths = require('./core/paths');
const store = require('./core/store');
const auth = require('./core/auth');
const instances = require('./core/instances');
const modrinth = require('./core/modrinth');
const servers = require('./core/servers');
const launch = require('./core/launch');
const nyx = require('./core/nyxapi');

const ID_RE = /^[a-z0-9][a-z0-9-]{0,60}$/;
const TYPES = ['mod', 'resourcepack', 'shader'];

function assertId(id) {
  if (!ID_RE.test(String(id))) throw new Error('Invalid instance id.');
  return id;
}
function assertType(t) {
  if (!TYPES.includes(t)) throw new Error('Invalid content type.');
  return t;
}

function handle(channel, fn) {
  ipcMain.handle(channel, async (_e, ...args) => {
    try {
      return { ok: true, data: await fn(...args) };
    } catch (e) {
      return { ok: false, error: e && e.message ? e.message : String(e), code: e && e.code ? e.code : null };
    }
  });
}

function register(getWindow) {
  const send = (ch, payload) => {
    const w = getWindow();
    if (w && !w.isDestroyed()) w.webContents.send(ch, payload);
  };
  const emit = {
    progress: (p) => send('progress', p),
    log: (line) => send('log', line),
    state: (s) => send('game-state', s),
  };

  handle('state:get', () => {
    const d = store.get();
    return {
      settings: d.settings,
      accounts: store.publicAccounts(),
      selectedInstance: d.selectedInstance,
      instances: instances.list(),
      servers: d.servers,
      system: { totalMemMB: Math.floor(os.totalmem() / 1048576), platform: process.platform, version: app.getVersion(), dataDir: paths.root },
    };
  });

  handle('settings:set', (patch) => {
    const s = store.get().settings;
    const num = (v, min, max, def) => (Number.isFinite(Number(v)) ? Math.max(min, Math.min(max, Math.round(Number(v)))) : def);
    if ('ramMax' in patch) s.ramMax = num(patch.ramMax, 512, 65536, s.ramMax);
    if ('javaPath' in patch) s.javaPath = String(patch.javaPath || '').slice(0, 500);
    if ('jvmArgs' in patch) s.jvmArgs = String(patch.jvmArgs || '').slice(0, 1000);
    if ('closeOnLaunch' in patch) s.closeOnLaunch = !!patch.closeOnLaunch;
    if ('accent' in patch) s.accent = num(patch.accent, 0, 5, 0);
    if ('supabaseUrl' in patch) {
      const u = String(patch.supabaseUrl || '').trim().replace(/\/+$/, '').slice(0, 200);
      if (u && !/^https?:\/\/[^\s]+$/.test(u)) throw new Error('Supabase URL must be a http(s) URL, e.g. https://abcd.supabase.co');
      s.supabaseUrl = u;
    }
    if ('supabaseKey' in patch) s.supabaseKey = String(patch.supabaseKey || '').trim().slice(0, 600);
    store.save();
    return s;
  });

  // Accounts
  handle('accounts:addOffline', (name) => (auth.addOffline(String(name || '').trim()), store.publicAccounts()));
  handle('accounts:addMicrosoft', async () => (await auth.addMicrosoft(), store.publicAccounts()));
  handle('accounts:select', (id) => (auth.select(String(id)), store.publicAccounts()));
  handle('accounts:remove', (id) => (auth.remove(String(id)), store.publicAccounts()));

  // Instances
  handle('instances:create', (o) => (instances.create({ name: o.name, ramMax: o.ramMax, perfMods: o.perfMods !== false }), instances.list()));
  handle('instances:update', (id, patch) => (instances.update(assertId(id), patch || {}), instances.list()));
  handle('instances:remove', (id) => {
    assertId(id);
    if (launch.isRunning(id)) throw new Error('Stop the game first.');
    instances.remove(id);
    const d = store.get();
    if (d.selectedInstance === id) d.selectedInstance = (instances.list()[0] || {}).id || null;
    store.save();
    return instances.list();
  });
  handle('instances:select', (id) => {
    store.get().selectedInstance = assertId(id);
    store.save();
  });
  handle('instances:openFolder', (id) => shell.openPath(instances.gameDir(assertId(id))));

  // Installed content
  handle('content:list', (id, type) => instances.content(assertId(id), assertType(type)));
  handle('content:toggle', (id, type, file) => (instances.toggle(assertId(id), assertType(type), String(file)), instances.content(id, type)));
  handle('content:remove', (id, type, file) => (instances.removeContent(assertId(id), assertType(type), String(file)), instances.content(id, type)));

  // Modrinth
  handle('mods:search', (opts) => modrinth.search({
    query: String(opts.query || '').slice(0, 100),
    type: assertType(opts.type || 'mod'),
    sort: ['relevance', 'downloads', 'follows', 'newest', 'updated'].includes(opts.sort) ? opts.sort : 'relevance',
    offset: Math.max(0, Number(opts.offset) || 0),
    limit: 20,
  }));
  handle('mods:install', (id, projectId, type) => modrinth.install(assertId(id), String(projectId), assertType(type)));

  // Servers
  handle('servers:save', (list) => {
    const clean = (Array.isArray(list) ? list : []).slice(0, 100).map((s) => ({
      name: String(s.name || '').trim().slice(0, 40),
      address: String(s.address || '').trim().slice(0, 100),
    })).filter((s) => s.name && s.address);
    store.get().servers = clean;
    store.save();
    return clean;
  });
  handle('servers:ping', (address) => servers.ping(String(address)));

  // Game
  handle('game:launch', async ({ instanceId, joinAddress }) => {
    assertId(instanceId);
    const bundledDir = launch.bundledModsDir(app.isPackaged, process.resourcesPath, app.getAppPath());
    const result = await launch.launch({ instanceId, joinAddress: joinAddress || null, bundledDir }, emit);
    if (store.get().settings.closeOnLaunch) {
      const w = getWindow();
      if (w) w.minimize();
    }
    return result;
  });
  handle('game:stop', (id) => launch.stop(assertId(id)));

  handle('java:test', (p) => new Promise((resolve, reject) => {
    const child = spawn(String(p), ['-version']);
    let out = '';
    child.stderr.on('data', (d) => (out += d));
    child.stdout.on('data', (d) => (out += d));
    child.on('error', (e) => reject(new Error('Cannot run Java: ' + e.message)));
    child.on('exit', () => resolve(out.split(/\r?\n/)[0] || 'Unknown output'));
  }));

  // NYX account
  handle('nyx:status', () => nyx.status());
  handle('nyx:register', (e, u, p) => nyx.register(String(e || ''), String(u || ''), String(p || '')));
  handle('nyx:login', (e, p) => nyx.login(String(e || ''), String(p || '')));
  handle('nyx:init', (u) => nyx.initProfile(String(u || '')));
  handle('nyx:reset', (e) => nyx.resetPassword(String(e || '')));
  handle('nyx:logout', () => nyx.logout());
  handle('nyx:me', () => nyx.me());
  handle('nyx:catalog', () => nyx.catalog());
  handle('nyx:uploadSkin', (png, model) => nyx.uploadSkin(String(png || ''), String(model || 'classic')));
  handle('nyx:removeSkin', () => nyx.removeSkin());
  handle('nyx:equip', (id) => nyx.equip(String(id || '')));
  handle('nyx:unequip', (slot) => nyx.unequip(String(slot || '')));
  handle('nyx:redeem', (code) => nyx.redeem(String(code || '')));
  handle('nyx:link', () => nyx.link());
  handle('nyx:unlink', () => nyx.unlink());

  // Window + links
  handle('window:minimize', () => BrowserWindow.getFocusedWindow() && BrowserWindow.getFocusedWindow().minimize());
  handle('window:maximize', () => {
    const w = BrowserWindow.getFocusedWindow();
    if (w) (w.isMaximized() ? w.unmaximize() : w.maximize());
  });
  handle('window:close', () => BrowserWindow.getFocusedWindow() && BrowserWindow.getFocusedWindow().close());
  handle('open:external', (url) => {
    if (!/^https:\/\//.test(String(url))) throw new Error('Only https links can be opened.');
    return shell.openExternal(String(url));
  });
}

module.exports = { register };
