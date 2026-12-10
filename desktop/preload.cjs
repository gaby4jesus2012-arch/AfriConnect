const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('africonnectDesktop', {
  platform: process.platform,
  notify: (title, body) => ipcRenderer.send('notify', { title, body }),
});
