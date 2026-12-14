const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('lumen', {
  state: () => ipcRenderer.invoke('state'),
  addFolders: (title) => ipcRenderer.invoke('add-folders', title),
  removeFolder: (f) => ipcRenderer.invoke('remove-folder', f),
  list: () => ipcRenderer.invoke('list'),
  thumb: (p) => ipcRenderer.invoke('thumb', p),
  apply: (p) => ipcRenderer.invoke('apply', p),
  toggleFavorite: (p) => ipcRenderer.invoke('toggle-favorite', p),
  settings: (patch) => ipcRenderer.invoke('settings', patch),
  openFolder: (f) => ipcRenderer.send('open-folder', f),
  minimize: () => ipcRenderer.send('minimize'),
  quit: () => ipcRenderer.send('quit'),
});
