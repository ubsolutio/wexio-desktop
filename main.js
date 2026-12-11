// wexio-desktop – Electron main process (Linux/Windows)
// Spustí lokálny backend (server.js) a otvorí okno s wexio.
// v1.0.7: vlastný náhľad tlače – okno s náhľadom, tlač cez systémový dialóg, uloženie do PDF.
'use strict';
const { app, BrowserWindow, Menu, shell, ipcMain, dialog } = require('electron');
const path = require('path');
const fs = require('fs');
const server = require('./server');

let mainWindow = null;
let previewWindow = null;
let port = 8599;

// hook do appky: window.print() namiesto systémového dialógu bez náhľadu
// pošle obsah #printArea do main procesu, ktorý zobrazí okno s náhľadom
const PRINT_HOOK = `
(function () {
  if (window.__wexioPrintHooked) return; window.__wexioPrintHooked = true;
  var orig = window.print ? window.print.bind(window) : null;
  window.print = function () {
    var sent = false;
    try {
      var pa = document.getElementById('printArea');
      if (pa && pa.innerHTML.trim().length > 10 && window.wexioPrint) {
        var styles = '';
        var ss = document.querySelectorAll('style');
        for (var i = 0; i < ss.length; i++) styles += ss[i].textContent + '\\n';
        // dve kópie štýlov: originál (platí pri tlači) + print→screen (aby náhľad vyzeral ako tlač)
        var converted = styles.replace(/@media\\s+print/g, '@media screen');
        var html = '<!DOCTYPE html><html><head><meta charset="utf-8">'
          + '<base href="' + location.origin + '/">'
          + '<style>' + styles + '</style>'
          + '<style>' + converted + '</style>'
          + '</head><body><div id="printArea">' + pa.innerHTML + '</div></body></html>';
        window.wexioPrint(html);
        sent = true;
      }
    } catch (e) {}
    if (!sent && orig) orig();
  };
})();
`;

const TOOLBAR_CSS = `
#wxToolbar { position:fixed; top:0; left:0; right:0; z-index:99999; background:#1e3a5f; color:#fff;
  font:600 14px system-ui,sans-serif; padding:10px 14px; box-shadow:0 2px 12px rgba(0,0,0,.35); }
#wxToolbar .t { display:flex; justify-content:space-between; align-items:center; gap:16px; }
#wxToolbar button { cursor:pointer; font:600 13px system-ui,sans-serif; border:none; border-radius:6px;
  padding:7px 14px; margin-left:6px; background:#fff; color:#1e3a5f; }
#wxToolbar button:hover { background:#e2e8f0; }
#wxToolbar #wxPrint { background:#3b82f6; color:#fff; }
@media screen {
  #printArea { display:block !important; background:#fff; max-width:820px; margin:64px auto 24px;
    padding:28px 32px; box-shadow:0 4px 24px rgba(0,0,0,.18); }
  body { background:#eef2f7; }
}
body.wxPdf #printArea .docFooter { display:none !important; } /* v1.1.6 rev.4: päta kreslí natívny Electron footerTemplate, HTML päta sa v PDF skryje */
body.wxPdf #printArea tfoot.docFoot { display:none !important; } /* v1.1.7: web v1.35.022+ má pätu v tfoot – v PDF/načiatanej ceste tiež skryť, kreslí ju natívny footerTemplate (inak by bola dvojitá) */
@media print {
  @page { size: A4; margin: 10mm 10mm 14mm 10mm !important; } /* v1.1.7: web appka si žiada @page margin 10mm – natívna päta ale potrebuje spodný okraj 14 mm, inak sa ohrýba; toto pravidlo sa vstrekne do náhľadu až PO app štýloch a má !important, preto vyhráva */
  #wxToolbar { display:none !important; }
  #printArea { display:block !important; margin:0 !important; padding:0 !important; box-shadow:none !important; max-width:none !important; }
  html, :root { background:#fff !important; } /* v1.1.0beta: inak sa okolo listu tlačil sivý rám (#f4f5f7 z :root) */
  body { margin:0; background:#fff; } /* v1.1.1beta: obsah od okraja po okraj */
}
`;

const TOOLBAR_HTML = `
<div id="wxToolbar"><div class="t">
  <span>👁 Náhľad tlače – wexio</span>
  <div>
    <button id="wxPrint" type="button">🖨️ Tlačiť</button>
    <button id="wxPdf" type="button">💾 Uložiť PDF</button>
    <button id="wxClose" type="button">✖ Zavrieť</button>
  </div>
</div></div>
<script>
(function(){
  function a(x){ if (window.wxAction) window.wxAction(x); }
  document.getElementById('wxPrint').onclick = function(){ a('print'); };
  document.getElementById('wxPdf').onclick = function(){ a('pdf'); };
  document.getElementById('wxClose').onclick = function(){ a('close'); };
})();
</script>
`;

function showPrintPreview(html) {
  if (previewWindow) { try { previewWindow.close(); } catch (e) {} previewWindow = null; }
  const doc = html
    .replace('</head>', '<style>' + TOOLBAR_CSS + '</style></head>')
    .replace('</body>', TOOLBAR_HTML + '</body>');
  const tmp = path.join(app.getPath('userData'), 'print-preview.html');
  try { fs.writeFileSync(tmp, doc, 'utf8'); } catch (e) { return; }
  previewWindow = new BrowserWindow({
    width: 920, height: 1020,
    title: 'Náhľad tlače – wexio',
    icon: path.join(__dirname, 'build', 'icon.png'),
    autoHideMenuBar: true,
    webPreferences: { contextIsolation: true, nodeIntegration: false, sandbox: true,
      preload: path.join(__dirname, 'preload.js') }
  });
  previewWindow.loadFile(tmp);
  previewWindow.on('closed', () => { previewWindow = null; });
}

// v1.1.9: logo wexio do PDF päty – footerTemplate nenačíta externé súúbory ani SVG z HTML päty,\n// preto inline base64 data URI (rovnaké logo ako WEXIO_LOGO_SVG na webe, 48×48 viewBox, kreslené 11×11 px)\nconst WEXIO_LOGO_B64 = 'PHN2ZyB4bWxucz0iaHR0cDovL3d3dy53My5vcmcvMjAwMC9zdmciIHdpZHRoPSI0OCIgaGVpZ2h0PSI0OCIgdmlld0JveD0iMCAwIDQ4IDQ4Ij48Zz48cmVjdCB4PSI0IiB5PSIyNiIgd2lkdGg9IjEwIiBoZWlnaHQ9IjEwIiBmaWxsPSIjMWUzYTVmIi8+PHJlY3QgeD0iMTkiIHk9IjE2IiB3aWR0aD0iMTAiIGhlaWdodD0iMTAiIGZpbGw9IiMzYjViZGIiLz48cmVjdCB4PSIzNCIgeT0iMjYiIHdpZHRoPSIxMCIgaGVpZ2h0PSIxMCIgZmlsbD0iIzFlM2E1ZiIvPjxyZWN0IHg9IjQiIHk9IjE0IiB3aWR0aD0iMTAiIGhlaWdodD0iOCIgZmlsbD0iIzNiNWJkYiIvPjxyZWN0IHg9IjE5IiB5PSIyOCIgd2lkdGg9IjEwIiBoZWlnaHQ9IjgiIGZpbGw9IiNmNTllMGIiLz48cmVjdCB4PSIzNCIgeT0iMTQiIHdpZHRoPSIxMCIgaGVpZ2h0PSI4IiBmaWxsPSIjM2I1YmRiIi8+PC9nPjwvc3ZnPg==';\n\n// v1.1.6 rev.4: natívna päta Electronu – kreslí sa na KAŽDEJ strane PDF úplne dole,
// MIMO obsahu (v spodnom okraji), takže sa s obsahom nemôže prekrývať.
// Position:fixed päta v CSS nefungovala: Chromium PDF ju opakoval per-strana,
// ale Windows tlačový pipeline (wc.print) ju nakreslí len raz na konci plátna.
async function makePdf(wc) {
  await wc.executeJavaScript("document.body.classList.add('wxPdf')", true); // skryje HTML pätu
  return await wc.printToPDF({
    printBackground: true, pageSize: 'A4',
    displayHeaderFooter: true, // v1.1.6 rev.4: natívna päta na každej strane
    headerTemplate: '<span></span>',
    footerTemplate: '<div style="font-size:8.5px;color:#666;width:100%;display:flex;align-items:center;justify-content:center;gap:4px;">' +'<img src="data:image/svg+xml;base64,' + WEXIO_LOGO_B64 + '" style="height:11px;width:11px;" alt="wexio">' +'<span> Vytvorené programom wexio – Skladová evidencia · www.wexio.sk</span></div>',
    margins: { top: 0.39, right: 0.39, bottom: 0.55, left: 0.39 } // v1.1.6 rev.4: spodok 14 mm = priestor pre pätu
  });
}

async function savePdf(wc) {
  try {
    const buf = await makePdf(wc);
    const r = await dialog.showSaveDialog(BrowserWindow.fromWebContents(wc), {
      title: 'Uložiť ako PDF', defaultPath: 'wexio-doklad.pdf',
      filters: [{ name: 'PDF', extensions: ['pdf'] }]
    });
    if (r && !r.canceled && r.filePath) fs.writeFileSync(r.filePath, buf);
  } catch (e) {}
}

// v1.1.6 rev.4: Tlačiť = vygeneruje PDF (s pätou na každej strane) a otvorí ho
// v predvolenom PDF prehliadači, odkiaľ sa tlačí. Priame wc.print (systémová
// tlač) by pätu nakreslilo len raz na konci dokumentu (Windows pipeline).
async function printViaPdf(wc) {
  try {
    const buf = await makePdf(wc);
    const tmp = path.join(app.getPath('temp'), 'wexio-tlac.pdf');
    fs.writeFileSync(tmp, buf);
    shell.openPath(tmp);
  } catch (e) {}
}

// v1.1.0: Electron workaround – po natívnom dialógu (alert/confirm, napr. pri ukladaní
// alebo konflikte) niekedy prestane pole prijímať klávesy, kým sa aplikácia nereštartuje.
// Po zavretí dialógu vrátime fokus na pôvodne aktívny prvok a nútením blur+focus
// "prebudieme" vstupné polia (textarea Poznámka, Odberateľ a pod.).
const FOCUS_HOOK = `
(function () {
  if (window.__wexioFocusHooked) return; window.__wexioFocusHooked = true;
  function refocus(el) {
    try {
      if (el && el.focus && el.tagName) {
        el.blur();
        el.focus();
      } else {
        var main = document.getElementById('main');
        if (main) { main.focus && main.focus(); }
      }
    } catch (e) {}
  }
  function wrap(name) {
    var orig = window[name];
    if (typeof orig !== 'function') return;
    window[name] = function () {
      var ae = document.activeElement;
      var r = orig.apply(this, arguments);
      setTimeout(function () { refocus(ae); }, 60);
      return r;
    };
  }
  wrap('confirm'); wrap('alert');
  // ked niekde zlyha input, jeden klik do body focus zachrani (event delegation)
  document.addEventListener('mousedown', function (e) {
    var t = e.target;
    if (t && t.matches && t.matches('input, textarea')) {
      try { if (document.activeElement !== t) { t.blur(); t.focus(); } } catch (err) {}
    }
  }, true);
})();
`;

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1400,
    height: 900,
    icon: path.join(__dirname, 'build', 'icon.png'),
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      preload: path.join(__dirname, 'preload.js')
    }
  });
  mainWindow.loadURL('http://127.0.0.1:' + port + '/');
  mainWindow.webContents.on('did-finish-load', () => {
    mainWindow.webContents.executeJavaScript(PRINT_HOOK, true).catch(() => {});
    mainWindow.webContents.executeJavaScript(FOCUS_HOOK, true).catch(() => {});
  });
  // externé odkazy (https://...) otváraj v systémovom prehliadači, nie v appke
  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:\/\//.test(url)) { shell.openExternal(url); return { action: 'deny' }; }
    return { action: 'allow' };
  });
  mainWindow.on('closed', () => { mainWindow = null; });
}

ipcMain.on('wexio-print', (e, html) => { showPrintPreview(html); });
ipcMain.on('wexio-preview', (e, action) => {
  const wc = e.sender;
  if (action === 'print') { printViaPdf(wc); } /* v1.1.6 rev.4: tlač cez PDF – päta na každej strane */
  else if (action === 'pdf') { savePdf(wc); }
  else if (action === 'close') { const w = BrowserWindow.fromWebContents(wc); if (w) w.close(); }
});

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
