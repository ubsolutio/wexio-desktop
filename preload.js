// wexio-desktop – preload (IPC medzi appkou a main procesom)
'use strict';
const { ipcRenderer } = require('electron');
window.wexioPrint = function (html) { ipcRenderer.send('wexio-print', html); };
window.wxAction = function (a) { ipcRenderer.send('wexio-preview', a); };
