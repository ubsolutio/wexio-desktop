// wexio-desktop – preload (IPC medzi appkou a main procesom)
// v1.0.9: contextBridge.exposeInMainWorld – pri contextIsolation:true nie je
// priradenie window.xxx z preloadu viditelne v hlavnom kontexte appky!
'use strict';
const { contextBridge, ipcRenderer } = require('electron');
contextBridge.exposeInMainWorld('wexioPrint', function (html) { ipcRenderer.send('wexio-print', html); });
contextBridge.exposeInMainWorld('wxAction', function (a) { ipcRenderer.send('wexio-preview', a); });
