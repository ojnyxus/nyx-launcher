'use strict';
// Exposes a small, explicit API to the UI. No Node access in the renderer.
const { contextBridge, ipcRenderer } = require('electron');

const call = (channel, ...args) =>
  ipcRenderer.invoke(channel, ...args).then((r) => {
    if (!r.ok) {
      const err = new Error(r.error);
      err.code = r.code;
      throw err;
    }
    return r.data;
  });

const on = (channel, cb) => {
  const listener = (_e, payload) => cb(payload);
  ipcRenderer.on(channel, listener);
  return () => ipcRenderer.removeListener(channel, listener);
};

contextBridge.exposeInMainWorld('api', {
  state: () => call('state:get'),
  rpcView: (v) => call('rpc:view', v),
  setSettings: (p) => call('settings:set', p),
  library: { list: () => call('library:list'), add: () => call('library:add'), remove: (sha) => call('library:remove', sha) },
  accounts: {
    changeSkin: (id, variant) => call('accounts:changeSkin', id, variant),
    addOffline: (n) => call('accounts:addOffline', n),
    addMicrosoft: () => call('accounts:addMicrosoft'),
    select: (id) => call('accounts:select', id),
    remove: (id) => call('accounts:remove', id),
  },
  instances: {
    create: (o) => call('instances:create', o),
    worlds: (id) => call('worlds:list', id),
    backupWorld: (id, w) => call('worlds:backup', id, w),
    restoreWorld: (id, w, f) => call('worlds:restore', id, w, f),
    versions: () => call('versions:list'),
    importPack: () => call('instances:import'),
    exportPack: (id) => call('instances:export', id),
    update: (id, p) => call('instances:update', id, p),
    remove: (id) => call('instances:remove', id),
    select: (id) => call('instances:select', id),
    openFolder: (id) => call('instances:openFolder', id),
  },
  cf: { search: (o) => call('cf:search', o), project: (id) => call('cf:project', id), install: (id, m, t) => call('cf:install', id, m, t) },
  content: {
    addFiles: (id, t) => call('content:addFiles', id, t),
    list: (id, t) => call('content:list', id, t),
    toggle: (id, t, f) => call('content:toggle', id, t, f),
    remove: (id, t, f) => call('content:remove', id, t, f),
  },
  voice: {
    report: (state) => call('voice:report', state),
  },
  onVoiceCommand: (cb) => on('voice-command', cb),
  social: {
    call: (method, path, body) => call('social:call', method, path, body),
    ping: (addresses) => call('modes:ping', addresses),
    compat: (o) => call('modes:compat', o),
    skin: (o) => call('skin:get', o),
  },
  diagnose: {
    run: (o) => call('diagnose:run', o),
    fix: (id, o) => call('diagnose:fix', id, o),
  },
  perf: {
    status: (id) => call('perf:status', id),
    profiles: () => call('perf:profiles'),
    apply: (id, name, options) => call('perf:apply', id, name, options),
    set: (id, key, on) => call('perf:set', id, key, on),
  },
  mods: {
    project: (id) => call('mods:project', id),
    search: (o) => call('mods:search', o),
    install: (id, pid, t) => call('mods:install', id, pid, t),
  },
  servers: {
    save: (l) => call('servers:save', l),
    ping: (a) => call('servers:ping', a),
  },
  game: {
    launch: (o) => call('game:launch', o),
    continueInfo: () => call('home:continue'),
    updateMods: (id) => call('mods:updateAll', id),
    undoModUpdate: (id) => call('mods:undoUpdate', id),
    canUndoModUpdate: (id) => call('mods:canUndo', id),
    stop: (id) => call('game:stop', id),
  },
  nyx: {
    status: () => call('nyx:status'),
    browserLogin: () => call('nyx:browserLogin'),
    browserCancel: () => call('nyx:browserCancel'),
    syncUpload: () => call('nyx:syncUpload'),
    syncDownload: () => call('nyx:syncDownload'),
    init: (u) => call('nyx:init', u),
    logout: () => call('nyx:logout'),
    me: () => call('nyx:me'),
    catalog: () => call('nyx:catalog'),
    news: (n) => call('nyx:news', n),
    event: () => call('nyx:event'),
    claim: (id) => call('nyx:claim', id),
    uploadSkin: (png, model) => call('nyx:uploadSkin', png, model),
    removeSkin: () => call('nyx:removeSkin'),
    equip: (id) => call('nyx:equip', id),
    unequip: (slot) => call('nyx:unequip', slot),
    redeem: (code) => call('nyx:redeem', code),
    link: () => call('nyx:link'),
    unlink: () => call('nyx:unlink'),
  },
  testJava: (p) => call('java:test', p),
  win: {
    minimize: () => call('window:minimize'),
    maximize: () => call('window:maximize'),
    close: () => call('window:close'),
  },
  update: {
    state: () => call('update:state'),
    check: () => call('update:check'),
    install: () => call('update:install'),
  },
  openExternal: (u) => call('open:external', u),
  onProgress: (cb) => on('progress', cb),
  onLog: (cb) => on('log', cb),
  onGameState: (cb) => on('game-state', cb),
  onUpdateState: (cb) => on('update-state', cb),
});

if (process.platform === 'darwin') window.addEventListener('DOMContentLoaded', () => document.body.classList.add('mac'));
