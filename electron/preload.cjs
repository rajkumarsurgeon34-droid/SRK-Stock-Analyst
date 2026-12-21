const { contextBridge, ipcRenderer } = require('electron');
contextBridge.exposeInMainWorld('srkNative', { http: req => ipcRenderer.invoke('srk-http', req) });
