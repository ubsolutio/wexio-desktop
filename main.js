// wexio-desktop – Electron main process (Linux/Windows)
// Spustí lokálny backend (server.js) a otvorí okno s wexio.
'use strict';
const { app, BrowserWindow, Menu, shell } = require('electron');
const path = require('path');
const server = require('./server');

let mainWindow = null;
let port = 8599;

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1400,
    height: 900,
    icon: path.join(__dirname, 'build', 'icon.png'),
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true
    }
  });
  mainWindow.loadURL('http://127.0.0.1:' + port + '/');
  // externé odkazy (https://...) otváraj v systémovom prehliadači, nie v appke
  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:\/\//.test(url)) { shell.openExternal(url); return { action: 'deny' }; }
    return { action: 'allow' };
  });
  mainWindow.on('closed', () => { mainWindow = null; });
}

// jediná inštancia (zámok dát)
const gotLock = app.requestSingleInstanceLock();
if (!gotLock) { app.quit(); } else {
  app.on('second-instance', () => { if (mainWindow) { if (mainWindow.isMinimized()) mainWindow.restore(); mainWindow.focus(); } });

  app.whenReady().then(() => {
    Menu.setApplicationMenu(null); // bez menu; skratky tlače fungujú normálne (Ctrl+P)
    server.start(0, (srv) => {
      port = srv.address().port;
      createWindow();
    });
    app.on('activate', () => { if (BrowserWindow.getAllWindows().length === 0) createWindow(); });
  });

  app.on('window-all-closed', () => { if (process.platform !== 'darwin') app.quit(); });
}
