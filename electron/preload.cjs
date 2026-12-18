'use strict';

const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('meteorAPI', {
  isElectron: true,
  window: {
    minimize: () => ipcRenderer.invoke('window:minimize'),
    toggleMaximize: () => ipcRenderer.invoke('window:toggle-maximize'),
    close: () => ipcRenderer.invoke('window:close'),
    isMaximized: () => ipcRenderer.invoke('window:is-maximized'),
    onMaximized: (cb) => {
      const listener = (_ev, val) => cb(val);
      ipcRenderer.on('window:maximized', listener);
      return () => ipcRenderer.removeListener('window:maximized', listener);
    }
  },
  hw: {
    scan: () => ipcRenderer.invoke('hw:scan'),
    cached: () => ipcRenderer.invoke('hw:cached'),
    openSoundPanel: () => ipcRenderer.invoke('hw:open-sound-panel'),
    openApoConfigurator: () => ipcRenderer.invoke('hw:open-apo-configurator'),
    restartAudio: () => ipcRenderer.invoke('hw:restart-audio'),
    openApoFolder: () => ipcRenderer.invoke('hw:open-apo-folder'),
    openExternal: (url) => ipcRenderer.invoke('hw:open-external', url)
  },
  media: {
    now: () => ipcRenderer.invoke('media:now'),
    control: (action) => ipcRenderer.invoke('media:control', action)
  },
  apo: {
    write: (payload) => ipcRenderer.invoke('apo:write', payload),
    bind: () => ipcRenderer.invoke('apo:bind')
  },
  state: {
    load: () => ipcRenderer.invoke('state:load'),
    save: (data) => ipcRenderer.invoke('state:save', data)
  },
  dialog: {
    saveText: (opts) => ipcRenderer.invoke('dialog:save-text', opts),
    openText: (opts) => ipcRenderer.invoke('dialog:open-text', opts)
  }
});
