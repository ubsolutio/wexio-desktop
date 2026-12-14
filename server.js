// wexio-desktop – lokálny backend nahradzujúci api.php (offline režim)
// Zero-dependency: iba Node stdlib. Dáta: $WEXIO_DATA_DIR (default: ~/.local/share/wexio-desktop)
// v1.1.0: save odpoveď obsahuje hlavičku X-Sklad-Rev (appka po uložení preberie novú verziu dát,
//         inak si pri ďalšom uložení mylne myslí, že dáta zmenil iný používateľ = falošný 409 konflikt)
// v1.1.4: VIACFIRMOVÝ režim – registr firiem companies.json (meno + dátový súbor), load/save/backup
//         podľa cid z query; nové fn wxcompanies / wxcompanysave / wxcompanydel (správa v Nastaveniach
//         a pri výbere firmy pri štarte appky). Spätná kompatibilita: bez cid = prvá firma v registri.
'use strict';
const http = require('http');
const fs = require('fs');
const path = require('path');
const os = require('os');
const crypto = require('crypto');

const DATA_DIR = process.env.WEXIO_DATA_DIR || path.join(os.homedir(), '.local', 'share', 'wexio-desktop');
const REG_FILE = path.join(DATA_DIR, 'companies.json'); // registr firiem (v1.1.4)
const BACKUP_DIR = path.join(DATA_DIR, 'backups');
const AUDIT_LOG = path.join(DATA_DIR, 'audit.log');
const APP_DIR = __dirname;

const revs = {}; // verzia dát per firma (zámok proti súbežnej editácii – v desktop režime vždy jedna appka)

// ====== registr firiem (v1.1.4) ======
function loadRegistry() {
  try {
    const reg = JSON.parse(fs.readFileSync(REG_FILE, 'utf8'));
    if (reg && Array.isArray(reg.companies) && reg.companies.length) return reg;
  } catch (e) {}
  return null;
}
function saveRegistry(reg) { // atomický zápis
  const tmp = REG_FILE + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(reg, null, 2));
  fs.renameSync(tmp, REG_FILE);
  return reg;
}
function getCompanies() {
  const reg = loadRegistry();
  if (reg) return reg.companies;
  return []; // v1.1.4beta2: čistá inštalácia = prázdny registr (žiadna placeholder firma); zaeviduje sa pri prvom vytvorení firmy
}
// bezpečné meno dátového súboru: iba [A-Za-z0-9._-], žiadne cesty, vždy .json
function sanitizeFile(name) {
  let f = String(name || '').trim().replace(/[^A-Za-z0-9._-]+/g, '-').replace(/^[-.]+|[-]+$/g, '');
  if (!f || f === '.json' || f.indexOf('.') === 0) f = 'firma';
  if (!/\.json$/i.test(f)) f += '.json';
  if (f.length > 100) f = f.slice(0, 96) + '.json';
  return f;
}
function newId() { return 'c' + crypto.randomBytes(6).toString('hex'); }
function companyDataFile(c) { return path.join(DATA_DIR, sanitizeFile(c.file)); }

function ensureDirs() {
  [DATA_DIR, BACKUP_DIR].forEach(d => fs.mkdirSync(d, { recursive: true }));
  if (!loadRegistry()) { // prvé spustenie alebo migrácia zo staršej verzie
    // migrácia: existujúce data.json = firma „Moja firma“ (cid local sedí s desktop session)
    if (fs.existsSync(path.join(DATA_DIR, 'data.json'))) saveRegistry({ companies: [{ id: 'local', name: 'Moja firma', file: 'data.json' }] });
    else saveRegistry({ companies: [] }); // v1.1.4beta2: čistá inštalácia – žiadna firma, appka ukáže len „Vytvoriť novú firmu“
  }
}

function loadData(cid) {
  const c = companyByCid(cid);
  if (!c) return { err: 'unknown_company' };
  const fp = companyDataFile(c);
  if (!fs.existsSync(fp)) return { nodata: true };
  try {
    const raw = JSON.parse(fs.readFileSync(fp, 'utf8'));
    if (raw && typeof raw === 'object' && raw.__wexioDesktop === true) {
      revs[c.id] = Number(raw.__rev) || 0;
      return { state: raw.state };
    }
    return { state: raw }; // starý formát: priamo state (import z online exportu)
  } catch (e) { return { nodata: true }; }
}

function saveData(cid, body, clientRev, cb) {
  const c = companyByCid(cid);
  if (!c) return cb({ ok: false, error: 'unknown_company' }, 404);
  const fp = companyDataFile(c);
  if (!(c.id in revs)) { // po premenovaní/Presune súboru: prečíti __rev z nového súboru
    revs[c.id] = 0;
    try { if (fs.existsSync(fp)) revs[c.id] = Number(JSON.parse(fs.readFileSync(fp, 'utf8')).__rev) || 0; } catch (e) {}
  }
  let stateObj = null;
  try { stateObj = JSON.parse(body); } catch (e) { return cb({ ok: false, error: 'bad json' }, 400); }
  if (clientRev !== null && Number(clientRev) !== revs[c.id]) {
    return cb({ error: 'conflict', rev: revs[c.id] }, 409); // dáta medzitým zmenené (iné okno)
  }
  revs[c.id] = (revs[c.id] || 0) + 1;
  const wrapped = { __wexioDesktop: true, __rev: revs[c.id], state: stateObj };
  const tmp = fp + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(wrapped)); // atomický zápis cez tmp+rename
  fs.renameSync(tmp, fp);
  dailyBackup(c);
  cb({ ok: true, rev: revs[c.id] }, 200, { 'X-Sklad-Rev': String(revs[c.id]) }); // v1.1.0: appka čaká hlavičku
}

function companyByCid(cid) { // cid z query; chýbajúci/neznámy → null (explicitná chyba, žiadne tiché fallbacky)
  if (cid === undefined || cid === null || cid === '') return getCompanies()[0];
  return getCompanies().find(c => c.id === String(cid)) || null;
}

// ====== v1.3.0: heslo na firmu (desktop) – scrypt hash so soľou v companies.json (c.pass = {s, h}) ======
function hashPass(pw, saltHex) {
  return crypto.scryptSync(String(pw), Buffer.from(saltHex, 'hex'), 32).toString('hex');
}
function verifyCompanyPass(c, pw) {
  if (!c || !c.pass || !c.pass.s || !c.pass.h) return false;
  try {
    const h = Buffer.from(hashPass(pw, c.pass.s), 'hex');
    const stored = Buffer.from(c.pass.h, 'hex');
    return h.length === stored.length && crypto.timingSafeEqual(h, stored);
  } catch (e) { return false; }
}

function dailyBackup(c) { // jedna záloha na deň per firma (rovnaká filozofia ako online verzia)
  try {
    const today = new Date().toISOString().slice(0, 10);
    const base = sanitizeFile(c.file).replace(/\.json$/i, '');
    const dst = path.join(BACKUP_DIR, base + '-' + today + '.json');
    if (!fs.existsSync(dst)) {
      fs.copyFileSync(companyDataFile(c), dst);
      pruneBackups(base, 30); // ponechaj posledných 30 dní per firma
    }
  } catch (e) { /* záloha nesmie zlyhať ukladanie */ }
}

function pruneBackups(base, keep) {
  const pref = base + '-';
  const files = fs.readdirSync(BACKUP_DIR).filter(f => f.startsWith(pref) && f.endsWith('.json')).sort();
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

// ====== správa firiem (v1.1.4) – volá shim z Nastavení a zo štartového výberu ======
function handleCompaniesApi(req, res, urlObj) {
  const fn = urlObj.searchParams.get('fn');
  if (fn === 'wxcompanies') { // GET: zoznam firiem pre picker a Nastavenia
    const list = getCompanies().map(c => ({ id: c.id, name: c.name, file: sanitizeFile(c.file), hasData: fs.existsSync(companyDataFile(c)), locked: !!(c.pass && c.pass.h), hasLogo: !!companyLogoOf(c) })); // v1.3.1: hasLogo = firma má v Nastaveniach logo; v1.3.0: locked = firma má heslo
    return json(res, 200, { ok: true, companies: list });
  }
  if (fn === 'wxcompanysave') { // POST: vytvoriť novú (bez id) alebo premenovať firmu (s id)
    const id = urlObj.searchParams.get('id') || '';
    const name = String(urlObj.searchParams.get('name') || '').trim().slice(0, 80) || 'Nová firma';
    const file = sanitizeFile(urlObj.searchParams.get('file'));
    const reg = loadRegistry() || { companies: getCompanies() };
    if (id) {
      const c = reg.companies.find(x => x.id === id);
      if (!c) return json(res, 404, { ok: false, error: 'Firma sa nenašla.' });
      if (reg.companies.some(x => x.id !== id && sanitizeFile(x.file) === file)) {
        return json(res, 409, { ok: false, error: 'Dátový súbor už používa iná firma.' });
      }
      c.name = name; c.file = file;
      delete revs[id]; // rev sa znova prečíta z (premenovaného) súboru
    } else {
      if (reg.companies.some(x => sanitizeFile(x.file) === file)) {
        return json(res, 409, { ok: false, error: 'Dátový súbor už používa iná firma.' });
      }
      const nid = newId();
      reg.companies.push({ id: nid, name, file });
      saveRegistry(reg);
      audit('NEW COMPANY: ' + name + ' (' + file + ')');
      return json(res, 200, { ok: true, id: nid, companies: reg.companies });
    }
    saveRegistry(reg);
    audit('COMPANY UPDATE: ' + name + ' (' + file + ')');
    return json(res, 200, { ok: true, id: id, companies: reg.companies });
  }
  if (fn === 'wxcompanydel') { // odstráni firmu z registru (dátový súbor a zálohy ostanú na disku)
    const id = String(urlObj.searchParams.get('id') || '');
    const reg = loadRegistry();
    if (!reg) return json(res, 404, { ok: false, error: 'Registr firiem neexistuje.' });
    const c = reg.companies.find(x => x.id === id);
    if (!c) return json(res, 404, { ok: false, error: 'Firma sa nenašla.' });
    // v1.1.4beta2: povolené zmazať AJ poslednú firmu – appka sa vráti na „vytvoriť prvú firmu“ (dátový súbor ostáva na disku)
    reg.companies = reg.companies.filter(x => x.id !== id);
    saveRegistry(reg);
    delete revs[id];
    audit('COMPANY DEL: ' + c.name);
    return json(res, 200, { ok: true, companies: reg.companies });
  }
  if (fn === 'wxcompanylogo') { // v1.3.1: logo firmy (data URL z Nastavení) pre výber firiem
    const id = String(urlObj.searchParams.get('id') || '');
    const c = getCompanies().find(x => x.id === id);
    if (!c) return json(res, 404, { ok: false, error: 'Firma sa nenašla.' });
    return json(res, 200, { ok: true, logo: companyLogoOf(c) || '' });
  }
  if (fn === 'wxcheckpass') { // v1.3.0: overenie hesla firmy (picker + zmena/zmazanie)
    const id = String(urlObj.searchParams.get('id') || '');
    const c = getCompanies().find(x => x.id === id);
    if (!c) return json(res, 404, { ok: false, error: 'Firma sa nenašla.' });
    if (!c.pass) return json(res, 200, { ok: true }); // bez hesla – priechod
    return json(res, 200, { ok: verifyCompanyPass(c, String(urlObj.searchParams.get('pw') || '')) });
  }
  if (fn === 'wxsetpass') { // v1.3.0: nastaviť / zmeniť (nw neprázdne) alebo zmazať (nw prázdne) heslo firmy
    const id = String(urlObj.searchParams.get('id') || '');
    const cur = String(urlObj.searchParams.get('cur') || '');
    const nw = String(urlObj.searchParams.get('nw') || '');
    const reg = loadRegistry();
    if (!reg) return json(res, 404, { ok: false, error: 'Registr firiem neexistuje.' });
    const c = reg.companies.find(x => x.id === id);
    if (!c) return json(res, 404, { ok: false, error: 'Firma sa nenašla.' });
    if (c.pass && !verifyCompanyPass(c, cur)) return json(res, 403, { ok: false, error: 'Nesprávne aktuálne heslo.' });
    if (nw === '') {
      delete c.pass;
      saveRegistry(reg);
      audit('COMPANY PASS DEL: ' + c.name);
      return json(res, 200, { ok: true, has: false });
    }
    if (nw.length < 3) return json(res, 400, { ok: false, error: 'Heslo musí mať aspoň 3 znaky.' });
    const salt = crypto.randomBytes(16).toString('hex');
    c.pass = { s: salt, h: hashPass(nw, salt) };
    saveRegistry(reg);
    audit('COMPANY PASS SET: ' + c.name);
    return json(res, 200, { ok: true, has: true });
  }
  return false; // nie je to companies fn
}

function companyLogoOf(c) { // v1.3.1: logo firmy (data URL) z dátového súboru (state.companyLogo z Nastavení)
  const r = loadData(c.id);
  if (r && r.state && r.state.companyLogo && typeof r.state.companyLogo === 'string') return r.state.companyLogo;
  return '';
}

function handleApi(req, res, urlObj, body) {
  const fn = urlObj.searchParams.get('fn') || '';
  if (fn === 'wxcompanies' || fn === 'wxcompanysave' || fn === 'wxcompanydel' || fn === 'wxcheckpass' || fn === 'wxsetpass' || fn === 'wxcompanylogo') { // v1.3.1: + logo // v1.3.0: + heslá // v1.1.4: presné mená (prefix 'wxcompany' nezachytil 'wxcompanies'!)
    handleCompaniesApi(req, res, urlObj);
    return;
  }
  const cid = urlObj.searchParams.get('cid'); // v1.1.4: firma podľa cid (bez cid = prvá v registri)
  const c = companyByCid(cid);
  if (!c && (fn === '' || fn === 'load')) return json(res, 200, { __nodata: true }, { 'X-Sklad-Rev': '0' }); // v1.1.4beta2: čistá inštalácia (prázdny registr)
  if (!c) return json(res, 404, { ok: false, error: 'Neznáma firma (cid).' });
  switch (fn) {
    case '': // jednofirmový režim (boot bez session): vráť rovno dáta
    case 'load': {
      const r = loadData(cid);
      if (r.err) return json(res, 404, { ok: false, error: 'Neznáma firma (cid).' });
      if (r.nodata) return json(res, 200, { __nodata: true }, { 'X-Sklad-Rev': String(revs[c.id] || 0) });
      return json(res, 200, r.state, { 'X-Sklad-Rev': String(revs[c.id] || 0) });
    }
    case 'save': {
      const clientRev = req.headers['x-sklad-rev'];
      const msg = urlObj.searchParams.get('audit');
      return saveData(cid, body, clientRev === undefined ? null : clientRev, (obj, code, extra) => {
        if (msg) audit(msg);
        json(res, code || 200, obj, extra);
      });
    }
    case 'backup': { // manuálne stiahnutie zálohy (apiBackupUrl)
      const r = loadData(cid);
      if (r.err || r.nodata) return json(res, 200, {});
      return json(res, 200, r.state);
    }
    case 'companies': return json(res, 200, { ok: true, multi: true, companies: getCompanies() }); // v1.1.4: desktop už vie viac firiem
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

module.exports = { start, ensureDirs, loadData, saveData, DATA_DIR, REG_FILE, BACKUP_DIR, requestHandler };

if (require.main === module) {
  const port = Number(process.env.PORT) || 8599;
  start(port, () => console.log('wexio-desktop backend beží na http://127.0.0.1:' + port + ' | dáta: ' + DATA_DIR + ' | firiem: ' + getCompanies().length));
}
