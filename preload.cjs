const {contextBridge, ipcRenderer} = require('electron');
contextBridge.exposeInMainWorld('remote', {request: payload => ipcRenderer.invoke('remote', payload), shortcuts: () => ipcRenderer.invoke('shortcut-info'), onShortcut: callback => ipcRenderer.on('shortcut-command', (_, command) => callback(command)), onEvent: callback => ipcRenderer.on('bridge-event', (_, msg) => callback(msg))});
