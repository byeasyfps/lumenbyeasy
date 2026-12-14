const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('lumen', {
  state: () => ipcRenderer.invoke('state'),
  addFolders: (title) => ipcRenderer.invoke('add-folders', title),
  removeFolder: (f) => ipcRenderer.invoke('remove-folder', f),
  list: () => ipcRenderer.invoke('list'),
  thumb: (p) => ipcRenderer.invoke('thumb', p),
  cacheGet: (p, tag) => ipcRenderer.invoke('cache-get', p, tag),
  cachePut: (key, bytes) => ipcRenderer.invoke('cache-put', key, bytes),
  readImage: (p) => ipcRenderer.invoke('read-image', p),
  previewSize: () => ipcRenderer.invoke('preview-size'),
  previewMode: (on) => ipcRenderer.invoke('preview-mode', on),
  apply: (p) => ipcRenderer.invoke('apply', p),
  toggleFavorite: (p) => ipcRenderer.invoke('toggle-favorite', p),
  settings: (patch) => ipcRenderer.invoke('settings', patch),
  openFolder: (f) => ipcRenderer.send('open-folder', f),
  minimize: () => ipcRenderer.send('minimize'),
  quit: () => ipcRenderer.send('quit'),
});
