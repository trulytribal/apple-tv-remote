const {contextBridge, ipcRenderer} = require('electron');
contextBridge.exposeInMainWorld('remote', {request: payload => ipcRenderer.invoke('remote', payload), preferences: () => ipcRenderer.invoke('preferences-get'), savePreferences: value => ipcRenderer.invoke('preferences-save',value), onEvent: callback => ipcRenderer.on('bridge-event', (_, msg) => callback(msg))});
