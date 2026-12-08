// wexio-desktop – lokálny backend nahradzujúci api.php (jednofirmový offline režim)
// Zero-dependency: iba Node stdlib. Dáta: $WEXIO_DATA_DIR (default: ~/.local/share/wexio-desktop)
// v1.1.0: save odpoveď obsahuje hlavičku X-Sklad-Rev (appka po uložení preberá novú verziu dát,
//         inak si pri ďalšom uložení mylne myslí, že dáta zmenil iný používateľ = falošný 409 konflikt)
'use strict';
const http = require('http');
const fs = require('fs');
const path = require('path');
const os = require('os');
const crypto = require('crypto');

const DATA_DIR = process.env.WEXIO_DATA_DIR || path.join(os.homedir(), '.local', 'share', 'wexio-desktop');
const DATA_FILE = path.join(DATA_DIR, 'data.json');
const BACKUP_DIR = path.join(DATA_DIR, 'backups');
const AUDIT_LOG = path.join(DATA_DIR, 'audit.log');
const APP_DIR = __dirname;

let rev = 0; // verzia dát (zámok proti súbežnej editácii – v desktop režime vždy jedna appka)

function ensureDirs() {
  [DATA_DIR, BACKUP_DIR].forEach(d => fs.mkdirSync(d, { recursive: true }));
  if (fs.existsSync(DATA_FILE)) {
    try { rev = Number(JSON.parse(fs.readFileSync(DATA_FILE, 'utf8')).__rev) || 0; } catch (e) { rev = 0; }
  }
}

function loadData() {
  if (!fs.existsSync(DATA_FILE)) return null;
  try {
    const raw = JSON.parse(fs.readFileSync(DATA_FILE, 'utf8'));
    if (raw && typeof raw === 'object' && raw.__wexioDesktop === true) {
      rev = Number(raw.__rev) || 0;
      return raw.state;
    }
    return raw; // starý formát: priamo state (import z online exportu)
  } catch (e) { return null; }
}

function saveData(body, clientRev, cb) {
  let stateObj = null;
  try { stateObj = JSON.parse(body); } catch (e) { return cb({ ok: false, error: 'bad json' }, 400); }
  if (clientRev !== null && Number(clientRev) !== rev) {
    return cb({ error: 'conflict', rev: rev }, 409); // dáta medzitým zmenené (iné okno)
  }
  rev++;
  const wrapped = { __wexioDesktop: true, __rev: rev, state: stateObj };
  const tmp = DATA_FILE + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(wrapped)); // atomický zápis cez tmp+rename
  fs.renameSync(tmp, DATA_FILE);
  dailyBackup();
  cb({ ok: true, rev: rev }, 200, { 'X-Sklad-Rev': String(rev) }); // v1.1.0: appka čaká hlavičku
}

function dailyBackup() { // jedna záloha na deň (rovnaká filozofia ako online verzia)
  try {
    const today = new Date().toISOString().slice(0, 10);
    const dst = path.join(BACKUP_DIR, 'data-' + today + '.json');
    if (!fs.existsSync(dst)) {
      fs.copyFileSync(DATA_FILE, dst);
      pruneBackups(30); // ponechaj posledných 30 dní
    }
  } catch (e) { /* záloha nesmie zlyhať ukladanie */ }
}

function pruneBackups(keep) {
  const files = fs.readdirSync(BACKUP_DIR).filter(f => f.startsWith('data-') && f.endsWith('.json')).sort();
  while (files.length > keep) fs.unlinkSync(path.join(BACKUP_DIR, files.shift()));
}

function audit(msg) {
  try { fs.appendFileSync(AUDIT_LOG, new Date().toISOString() + ' ' + String(msg).slice(0, 200) + '\n'); } catch (e) {}
}

function json(res, code, obj, extraHeaders) {
  const body = JSON.stringify(obj);
  res.writeHead(code, Object.assign({ 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' }, extraHeaders || {}));
  res.end(body);
}

function handleApi(req, res, urlObj, body) {
  const fn = urlObj.searchParams.get('fn') || '';
  switch (fn) {
    case '': // jednofirmový režim (boot bez session): vráť rovno dáta
    case 'load': {
      const state = loadData();
      if (state === null) return json(res, 200, { __nodata: true }, { 'X-Sklad-Rev': String(rev) });
      return json(res, 200, state, { 'X-Sklad-Rev': String(rev) });
    }
    case 'save': {
      const clientRev = req.headers['x-sklad-rev'];
      const msg = urlObj.searchParams.get('audit');
      return saveData(body, clientRev === undefined ? null : clientRev, (obj, code, extra) => {
        if (msg) audit(msg);
        json(res, code || 200, obj, extra);
      });
    }
    case 'backup': { // manuálne stiahnutie zálohy (apiBackupUrl)
      const state = loadData();
      if (state === null) return json(res, 200, {});
      return json(res, 200, state);
    }
    case 'companies': return json(res, 200, { ok: true, multi: false }); // desktop = jednofirmový režim
    case 'track': return json(res, 200, { ok: true }); // analytika: lokálne ignorujeme
    case 'ggclient': return json(res, 200, { ok: false }); // Google login v desktope nie je
    case 'e2eestatus': return json(res, 200, { version: 1 }); // E2EE v desktope nepodporované (dáta sú lokálne)
    default:
      // apikeys / order / changepw / gd* / gg* / register / requestreset ... = online funkcie
      return json(res, 200, { ok: false, error: 'Funkcia je dostupná iba v online verzii (wexio na webe).' });
  }
}

function requestHandler(req, res) {
  let body = '';
  req.on('data', c => { body += c; if (body.length > 64 * 1024 * 1024) req.destroy(); });
  req.on('end', () => {
    const urlObj = new URL(req.url, 'http://127.0.0.1');
    if (urlObj.pathname === '/api.php') return handleApi(req, res, urlObj, body);
    if (urlObj.pathname === '/' || urlObj.pathname === '/index.html') {
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' });
      return res.end(fs.readFileSync(path.join(APP_DIR, 'index.html')));
    }
    json(res, 404, { error: 'not found' });
  });
}

function start(port, cb) {
  ensureDirs();
  const srv = http.createServer(requestHandler);
  srv.listen(port, '127.0.0.1', () => cb(srv));
  return srv;
}

module.exports = { start, ensureDirs, loadData, saveData, DATA_DIR, DATA_FILE, BACKUP_DIR, requestHandler };

if (require.main === module) {
  const port = Number(process.env.PORT) || 8599;
  start(port, () => console.log('wexio-desktop backend beží na http://127.0.0.1:' + port + ' | dáta: ' + DATA_DIR));
}
