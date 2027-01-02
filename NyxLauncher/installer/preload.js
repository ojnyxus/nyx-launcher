'use strict';
const { contextBridge, ipcRenderer } = require('electron');
contextBridge.exposeInMainWorld('setup', {
  info: () => ipcRenderer.invoke('setup:info'),
  pickDir: (current) => ipcRenderer.invoke('setup:pickDir', current),
  install: (opts) => ipcRenderer.invoke('setup:install', opts),
  launch: (dir) => ipcRenderer.invoke('setup:launch', dir),
  quit: () => ipcRenderer.invoke('setup:quit'),
  minimize: () => ipcRenderer.invoke('setup:minimize'),
  onProgress: (cb) => ipcRenderer.on('setup:progress', (_e, p) => cb(p)),
});
