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
  setSettings: (p) => call('settings:set', p),
  accounts: {
    addOffline: (n) => call('accounts:addOffline', n),
    addMicrosoft: () => call('accounts:addMicrosoft'),
    select: (id) => call('accounts:select', id),
    remove: (id) => call('accounts:remove', id),
  },
  instances: {
    create: (o) => call('instances:create', o),
    update: (id, p) => call('instances:update', id, p),
    remove: (id) => call('instances:remove', id),
    select: (id) => call('instances:select', id),
    openFolder: (id) => call('instances:openFolder', id),
  },
  content: {
    list: (id, t) => call('content:list', id, t),
    toggle: (id, t, f) => call('content:toggle', id, t, f),
    remove: (id, t, f) => call('content:remove', id, t, f),
  },
  mods: {
    search: (o) => call('mods:search', o),
    install: (id, pid, t) => call('mods:install', id, pid, t),
  },
  servers: {
    save: (l) => call('servers:save', l),
    ping: (a) => call('servers:ping', a),
  },
  game: {
    launch: (o) => call('game:launch', o),
    stop: (id) => call('game:stop', id),
  },
  nyx: {
    status: () => call('nyx:status'),
    register: (e, u, p) => call('nyx:register', e, u, p),
    login: (e, p) => call('nyx:login', e, p),
    init: (u) => call('nyx:init', u),
    reset: (e) => call('nyx:reset', e),
    logout: () => call('nyx:logout'),
    me: () => call('nyx:me'),
    catalog: () => call('nyx:catalog'),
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
  openExternal: (u) => call('open:external', u),
  onProgress: (cb) => on('progress', cb),
  onLog: (cb) => on('log', cb),
  onGameState: (cb) => on('game-state', cb),
});
