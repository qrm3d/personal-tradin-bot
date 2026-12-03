const { contextBridge, ipcRenderer } = require('electron');
contextBridge.exposeInMainWorld('api', {
  discover: () => ipcRenderer.invoke('discover'),
  open: (addr) => ipcRenderer.invoke('open', addr),
  refresh: () => ipcRenderer.invoke('refresh'),
  close: () => ipcRenderer.invoke('close'),
  info: () => ipcRenderer.invoke('info'),
});
