'use strict';
// IPC bridge between the UI (renderer) and the core modules. Every handler returns { ok, data | error }.
const os = require('os');
const { app, ipcMain, shell, BrowserWindow, dialog } = require('electron');
const fs = require('fs');
const path = require('path');
const mrpack = require('./core/mrpack');
const backups = require('./core/backups');
const loaders = require('./core/loaders');
const library = require('./core/library');
const curseforge = require('./core/curseforge');
const modupdate = require('./core/modupdate');
const mcskin = require('./core/mcskin');
const { spawn } = require('child_process');
const paths = require('./core/paths');
const store = require('./core/store');
const auth = require('./core/auth');
const instances = require('./core/instances');
const modrinth = require('./core/modrinth');
const servers = require('./core/servers');
const launch = require('./core/launch');
const nyx = require('./core/nyxapi');
const diagnose = require('./core/diagnose');
const fixes = require('./core/fixes');
const social = require('./core/social');
const compat = require('./core/compat');
const bridge = require('./core/bridge');
const browserlogin = require('./core/browserlogin');
const discord = require('./core/discord');
const presence = require('./core/presence');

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
    state: (s) => { send('game-state', s); rpcGameState(s); },
  };

  // ---- Discord Rich Presence (Application ID is public; only what the player sees in the launcher/game is shown) ----
  const DISCORD_CLIENT_ID = '1580929161835585560';
  let rpc = null, rpcGame = null, rpcActivity = '', rpcViewName = 'home', rpcParty = null, rpcPoll = null;
  function rpcOn() { return store.get().settings.discordRpc !== false; }
  function rpcRefresh() {
    if (!rpcOn()) { if (rpc) { rpc.set(null); rpc.stop(); rpc = null; } clearInterval(rpcPoll); rpcPoll = null; return; }
    if (!rpc) rpc = discord.create({ clientId: DISCORD_CLIENT_ID });
    if (!rpcPoll) {
      rpcPoll = setInterval(async () => {
        try {
          if (!nyx.status().signedIn) { rpcParty = null; return; }
          const snap = await social.call('GET', '/social');
          const p = snap && snap.party;
          rpcParty = p && Array.isArray(p.members) ? { size: p.members.length, max: Number(p.maxSize) || p.members.length } : null;
          rpc.set(presence.build({ enabled: true, game: rpcGame, party: rpcParty, activity: rpcActivity, view: rpcViewName }));
        } catch { rpcParty = null; }
      }, 30 * 1000);
      if (rpcPoll.unref) rpcPoll.unref();
    }
    rpc.set(presence.build({ enabled: true, game: rpcGame, party: rpcParty, activity: rpcActivity, view: rpcViewName }));
  }
  // the new look ships without snow and lights; people who want them turn the Winter theme on in Settings
  if (!store.get().settings.look3) { Object.assign(store.get().settings, { look3: true, festive: 'off' }); store.save(); }
  // NYX 4 look: monochrome by default (the accent can be changed back in Settings)
  if (!store.get().settings.look4) { Object.assign(store.get().settings, { look4: true, accent: 5 }); store.save(); }
  let playingSince = 0;
  let pingTimer = null;
  const ping = () => { if (nyx.status().signedIn) nyx.playtimePing().catch(() => {}); };
  function trackPlaytime(st) {
    if (st.state === 'running' && !pingTimer) { ping(); pingTimer = setInterval(ping, 5 * 60 * 1000); }
    else if (st.state === 'stopped' && pingTimer) { ping(); clearInterval(pingTimer); pingTimer = null; }
    if (st.state === 'running' && !playingSince) playingSince = Date.now();
    else if (st.state === 'stopped' && playingSince) {
      const d = new Date(), key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
      const data = store.get();
      data.playtime = data.playtime || {};
      data.playtime[key] = (data.playtime[key] || 0) + Math.round((Date.now() - playingSince) / 60000);
      for (const old of Object.keys(data.playtime).sort().slice(0, -60)) delete data.playtime[old];
      playingSince = 0;
      store.save();
    }
  }
  function rpcGameState(st) {
    if (!st) return;
    trackPlaytime(st);
    if (st.state === 'preparing' || st.state === 'running') {
      const inst = instances.read(st.id) || {};
      const since = rpcGame && rpcGame.id === st.id ? rpcGame.since : Date.now();
      rpcGame = { id: st.id, phase: st.state, since, instanceName: inst.name, mcVersion: inst.mcVersion };
    } else if (st.state === 'stopped') { rpcGame = null; rpcActivity = ''; }
    rpcRefresh();
  }
  handle('rpc:view', (v) => { rpcViewName = String(v || 'home').slice(0, 20); rpcRefresh(); return true; });
  app.on('before-quit', () => { if (rpc) rpc.stop(); });
  setTimeout(rpcRefresh, 3000);

  // ---- automatic updates (electron-updater, generic provider = the website's /updates folder) ----
  let au = new (require('events').EventEmitter)();
  if (app.isPackaged && process.platform === 'win32') { try { au = require('electron-updater').autoUpdater; } catch { /* dependency missing: updates stay off */ } }
  const updater = require('./core/updater').create({
    autoUpdater: au, currentVersion: app.getVersion(), isPackaged: app.isPackaged && typeof au.checkForUpdates === 'function',
    send: (st) => send('update-state', st),
    canInstall: () => !instances.list().some((i) => launch.isRunning(i.id)),
    enabled: () => store.get().settings.autoUpdate !== false,
  });
  updater.start();
  handle('update:state', () => updater.state);
  handle('update:check', () => updater.check({ manual: true }));
  handle('update:install', () => updater.install());

  handle('state:get', () => {
    const d = store.get();
    return {
      settings: d.settings,
      accounts: store.publicAccounts(),
      selectedInstance: d.selectedInstance,
      instances: instances.list(),
      servers: d.servers,
      playtime: d.playtime || {},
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
    if ('autoUpdate' in patch) s.autoUpdate = !!patch.autoUpdate;
    if ('autoBackup' in patch) s.autoBackup = !!patch.autoBackup;
    if ('minimizeToTray' in patch) s.minimizeToTray = !!patch.minimizeToTray;
    if ('offlineSkin' in patch) s.offlineSkin = !!patch.offlineSkin;
    if ('seenVersion' in patch) s.seenVersion = String(patch.seenVersion).slice(0, 20);
    if ('discordRpc' in patch) { s.discordRpc = !!patch.discordRpc; setImmediate(() => rpcRefresh()); }
    if ('festive' in patch) s.festive = ['auto', 'on', 'off'].includes(patch.festive) ? patch.festive : 'auto';
    store.save();
    return s;
  });

  // Accounts
  handle('accounts:addOffline', (name) => (auth.addOffline(String(name || '').trim()), store.publicAccounts()));
  handle('accounts:addMicrosoft', async () => (await auth.addMicrosoft(), store.publicAccounts()));
  handle('accounts:select', (id) => (auth.select(String(id)), store.publicAccounts()));
  handle('accounts:remove', (id) => (auth.remove(String(id)), store.publicAccounts()));

  // Instances
  handle('instances:import', async () => {
    const r = await dialog.showOpenDialog({ title: 'Import modpack', properties: ['openFile'], filters: [{ name: 'Modrinth modpack', extensions: ['mrpack'] }] });
    if (r.canceled || !r.filePaths[0]) return null;
    const done = await mrpack.importPack(r.filePaths[0], { instances, mcVersion: instances.MC_VERSION });
    return { ...done, instances: instances.list() };
  });
  handle('instances:export', async (id) => {
    const inst = instances.read(assertId(id));
    const r = await dialog.showSaveDialog({ title: 'Export modpack', defaultPath: String((inst && inst.name) || 'pack').replace(/[^\w .-]/g, '') + '.mrpack', filters: [{ name: 'Modrinth modpack', extensions: ['mrpack'] }] });
    if (r.canceled || !r.filePath) return null;
    return mrpack.exportPack(id, r.filePath, { instances, mcVersion: instances.MC_VERSION });
  });
  handle('accounts:changeSkin', async (accountId, variant) => {
    const acc = store.get().accounts.find((a) => a.id === String(accountId));
    if (!acc || acc.type !== 'msa') throw new Error('Only a Microsoft account has a Minecraft skin that can be changed.');
    const r = await dialog.showOpenDialog({ title: 'Choose a skin (PNG)', properties: ['openFile'], filters: [{ name: 'Skin', extensions: ['png'] }] });
    if (r.canceled || !r.filePaths[0]) return null;
    const session = await auth.resolveSession(acc.id);
    await mcskin.change(session.token, fs.readFileSync(r.filePaths[0]), variant);
    return true;
  });
  // look settings follow the NYX account (RAM and Java stay per computer)
  const SYNC_KEYS = ['accent', 'festive', 'discordRpc', 'autoUpdate'];
  handle('nyx:syncUpload', () => { const s = store.get().settings; return nyx.saveSettings(Object.fromEntries(SYNC_KEYS.map((k) => [k, s[k]]))); });
  handle('nyx:syncDownload', async () => {
    const d = (await nyx.loadSettings()).data;
    if (!d) throw new Error('Nothing saved in your account yet.');
    const s = store.get().settings;
    if (Number.isInteger(d.accent) && d.accent >= 0 && d.accent < 16) s.accent = d.accent;
    if (['auto', 'on', 'off'].includes(d.festive)) s.festive = d.festive;
    for (const k of ['discordRpc', 'autoUpdate']) if (typeof d[k] === 'boolean') s[k] = d[k];
    store.save();
    return true;
  });
  handle('worlds:list', (id) => { const root = instances.gameDir(assertId(id)); return backups.worlds(root).map((w) => ({ name: w, backups: backups.list(root, w) })); });
  handle('worlds:backup', (id, world) => backups.create(instances.gameDir(assertId(id)), String(world)));
  handle('worlds:restore', (id, world, file) => backups.restore(instances.gameDir(assertId(id)), String(world), String(file)));
  handle('library:list', () => library.list());
  handle('library:remove', (sha) => library.remove(String(sha)));
  handle('library:add', async () => {
    const r = await dialog.showOpenDialog({ title: 'Choose mod jars', properties: ['openFile', 'multiSelections'], filters: [{ name: 'Mods', extensions: ['jar'] }] });
    return r.canceled ? null : library.add(r.filePaths);
  });
  handle('mods:updateAll', (id) => modupdate.updateAll(assertId(id)));
  handle('mods:undoUpdate', (id) => modupdate.undo(assertId(id)));
  handle('mods:canUndo', (id) => modupdate.canUndo(assertId(id)));
  handle('home:continue', () => {
    let best = null;
    for (const i of instances.list()) {
      const root = instances.gameDir(i.id);
      for (const w of backups.worlds(root)) {
        const at = fs.statSync(path.join(root, 'saves', w, 'level.dat')).mtimeMs;
        if (!best || at > best.at) best = { instanceId: i.id, world: w, label: w, at };
      }
    }
    const s = store.get().lastServer;
    if (s && instances.read(s.instanceId) && (!best || s.at > best.at)) best = { instanceId: s.instanceId, address: s.address, label: s.address, at: s.at };
    return best;
  });
  const cfBase = () => { const api = nyx.status().api; return api ? api.replace(/\/+$/, '') + '/curseforge' : ''; };
  if (store.get().settings.curseKey) { delete store.get().settings.curseKey; store.save(); } // personal keys are no longer used
  const target = (id) => { const i = id && instances.read(assertId(id)); return i ? { mc: i.mcVersion, loader: i.loader } : {}; };
  handle('cf:search', (o) => curseforge.search(cfBase(), { query: String((o && o.query) || '').slice(0, 80), type: assertType(o.type), offset: Number(o.offset) || 0, ...target(o.instanceId) }));
  handle('cf:project', (id) => curseforge.project(cfBase(), id));
  handle('cf:install', (id, modId, type) => curseforge.install(cfBase(), assertId(id), Number(modId), assertType(type)));
  handle('mods:project', async (id) => {
    const p = await require('./core/util').fetchJson('https://api.modrinth.com/v2/project/' + encodeURIComponent(String(id)));
    return { body: String(p.body || p.description || '').replace(/!\[[^\]]*\]\([^)]*\)/g, '').replace(/\[([^\]]*)\]\([^)]*\)/g, '$1').replace(/<[^>]*>/g, '').replace(/^#+\s*/gm, '').replace(/[*_`]{1,3}/g, '').replace(/\n{3,}/g, '\n\n').slice(0, 6000) };
  });
  handle('content:addFiles', async (id, type) => {
    const dir = instances.typeDir(assertId(id), assertType(type));
    const r = await dialog.showOpenDialog({ title: 'Add files', properties: ['openFile', 'multiSelections'], filters: [{ name: 'Mods and packs', extensions: ['jar', 'zip'] }] });
    if (r.canceled) return null;
    fs.mkdirSync(dir, { recursive: true });
    for (const f of r.filePaths) fs.copyFileSync(f, path.join(dir, path.basename(f)));
    return r.filePaths.length;
  });
  handle('versions:list', async () => {
    const m = await require('./core/util').fetchJson('https://piston-meta.mojang.com/mc/game/version_manifest_v2.json');
    return { latest: m.latest.release, versions: m.versions.map((v) => ({ id: v.id, type: v.type })), loaders: loaders.LOADERS };
  });
  handle('instances:create', (o) => (instances.create({ name: o.name, ramMax: o.ramMax, perfMods: o.perfMods !== false, ...(o.mcVersion ? { mcVersion: String(o.mcVersion) } : {}), ...(o.loader ? { loader: String(o.loader) } : {}) }), instances.list()));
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
    ...(() => { const i = opts && opts.instanceId && instances.read(assertId(opts.instanceId)); return i ? { mc: i.mcVersion, loader: i.loader } : {}; })(),
    query: String(opts.query || '').slice(0, 100),
    type: assertType(opts.type || 'mod'),
    sort: ['relevance', 'downloads', 'follows', 'newest', 'updated'].includes(opts.sort) ? opts.sort : 'relevance',
    offset: Math.max(0, Number(opts.offset) || 0),
    limit: 20,
  }));
  // ---- problem sheet: explain an error and offer one-click fixes ----
  handle('diagnose:run', (o = {}) => {
    const id = o.instanceId ? assertId(o.instanceId) : null;
    const inst = id ? instances.read(id) : null;
    const gameDir = id ? instances.gameDir(id) : null;
    const since = Number(o.sinceMs) || 0;
    const mods = id ? instances.content(id, 'mod').map((m) => m.file) : [];
    const log = Array.isArray(o.log) ? o.log.slice(-300).map(String) : [];
    const diagnosis = diagnose.diagnose({
      message: String(o.message || '').slice(0, 4000), code: o.code, exitCode: typeof o.exitCode === 'number' ? o.exitCode : null,
      log, mods, crash: gameDir ? diagnose.readCrash(gameDir, since) : null, latest: gameDir ? diagnose.readLatestLog(gameDir) : '',
    });
    const report = diagnose.buildReport({
      diagnosis, mods, log,
      instance: inst ? { name: inst.name, mcVersion: inst.mcVersion, ramMax: inst.ramMax } : {},
      system: { version: app.getVersion(), platform: `${process.platform} ${os.release()}`, totalMemMB: Math.round(os.totalmem() / 1048576) },
    });
    return { ...diagnosis, report };
  });
  handle('diagnose:fix', (fixId, o = {}) => fixes.run(String(fixId), {
    instanceId: o.instanceId ? assertId(o.instanceId) : null, args: o.args && typeof o.args === 'object' ? o.args : {}, sinceMs: Number(o.sinceMs) || 0,
  }, { openPath: (p) => shell.openPath(p) }));
  // ---- bridge to the game (token + party voice control), loopback only ----
  let voiceState = { joined: false, muted: false, deafened: false, peers: [], speaking: [], party: false };
  bridge.start({
    getToken: () => nyx.bridgeToken(),
    onActivity: (a) => { rpcActivity = a.activity || ''; rpcRefresh(); },
    voice: {
      state: () => voiceState,
      command: (action) => { send('voice-command', action); return new Promise((r) => setTimeout(() => r({ ...voiceState, pending: true }), 250)); },
    },
  }).then((b) => { nyx.setBridge(b); app.on('before-quit', () => b.stop()); }).catch(() => { /* the game then simply has no lobby link */ });
  handle('voice:report', (st) => { if (st && typeof st === 'object') voiceState = { joined: !!st.joined, muted: !!st.muted, deafened: !!st.deafened, peers: Array.isArray(st.peers) ? st.peers.slice(0, 8) : [], speaking: Array.isArray(st.speaking) ? st.speaking.slice(0, 8) : [], party: !!st.party }; return true; });

  // ---- NYX lobby: social API gateway, real pings, compatibility, skins ----
  handle('social:call', (method, p, body) => social.call(String(method), String(p), body && typeof body === 'object' ? body : undefined));
  handle('modes:ping', (addrs) => social.pingMany(Array.isArray(addrs) ? addrs : []));
  handle('modes:compat', (o = {}) => {
    const id = assertId(o.instanceId);
    const inst = instances.read(id);
    if (!inst) throw new Error('Instance not found.');
    return compat.check(o.server, { name: inst.name, mcVersion: inst.mcVersion }, instances.content(id, 'mod'), o.ping || null);
  });
  handle('skin:get', (o) => social.getSkin(o && typeof o === 'object' ? o : {}));
  handle('perf:status', (id) => modrinth.perfStatus(assertId(id)));
  handle('perf:profiles', () => require('./core/perfprofile').list());
  handle('perf:apply', (id, name, options) => { const r = require('./core/perfprofile').apply(assertId(id), String(name), { options: !!options }); return { ...r, status: modrinth.perfStatus(id), instance: instances.read(id) }; });
  handle('perf:set', (id, key, on) => modrinth.setPerf(assertId(id), String(key), !!on));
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
  handle('game:launch', async ({ instanceId, joinAddress, world }) => {
    assertId(instanceId);
    const bundledDir = launch.bundledModsDir(app.isPackaged, process.resourcesPath, app.getAppPath());
    if (store.get().settings.autoBackup !== false) {
      try { backups.backupAll(instances.gameDir(instanceId), (m) => send('log', m)); } catch (e) { send('log', 'World backup failed: ' + e.message); }
    }
    if (joinAddress) { store.get().lastServer = { instanceId, address: String(joinAddress), at: Date.now() }; store.save(); }
    const result = await launch.launch({ instanceId, joinAddress: joinAddress || null, world: world ? String(world) : null, bundledDir }, emit);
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
  handle('nyx:browserLogin', async () => {
    const flow = await browserlogin.begin();
    await shell.openExternal(flow.url);
    const session = await flow.wait;
    const result = await nyx.loginWithSession(session);
    const win = BrowserWindow.getAllWindows()[0];       // bring the launcher back to the front
    if (win) { if (win.isMinimized()) win.restore(); win.show(); win.focus(); }
    return result;
  });
  handle('nyx:browserCancel', () => browserlogin.cancel());
  handle('nyx:init', (u) => nyx.initProfile(String(u || '')));
  handle('nyx:logout', () => nyx.logout());
  handle('nyx:me', () => nyx.me());
  handle('nyx:catalog', () => nyx.catalog());
  handle('nyx:event', () => nyx.event());
  handle('nyx:claim', (id) => nyx.claimEvent(id ? String(id).slice(0, 40) : undefined));
  handle('nyx:news', (n) => nyx.news(Number(n) || 5));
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
