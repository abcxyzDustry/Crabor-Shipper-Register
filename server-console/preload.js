'use strict';
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('api', {
  getState:    () => ipcRenderer.invoke('getState'),
  restart:     () => ipcRenderer.invoke('restart'),
  openBrowser: (url) => ipcRenderer.invoke('openBrowser', url),
  getLogs:     () => ipcRenderer.invoke('getLogs'),
  setAutostart:(on) => ipcRenderer.invoke('setAutostart', on),
  getNet:      () => ipcRenderer.invoke('getNet'),
  setNetWatchdog: (on, thresholdSec) => ipcRenderer.invoke('setNetWatchdog', on, thresholdSec),
  cancelNetReboot: () => ipcRenderer.invoke('cancelNetReboot'),
  rebootNow:   () => ipcRenderer.invoke('rebootNow'),
  pickProject: () => ipcRenderer.invoke('pickProject'),
  appInfo:     () => ipcRenderer.invoke('appInfo'),
  onState: (cb) => ipcRenderer.on('state', (_e, s) => cb(s)),
});