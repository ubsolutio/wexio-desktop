// test-desktop.js – smoke test backendu (node test-desktop.js)
'use strict';
const { execFileSync, spawn } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');

const DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'wexio-test-'));
const PORT = 8697;

let pass = 0, fail = 0;
const t = (name, cond) => { cond ? (pass++, console.log('OK  ' + name)) : (fail++, console.log('FAIL ' + name)); };
const http = (method, p, headers, body) => new Promise((res, rej) => {
  const req = require('http').request({ host: '127.0.0.1', port: PORT, path: p, method, headers: headers || {} }, r => {
    let b = ''; r.on('data', c => b += c); r.on('end', () => res({ status: r.statusCode, headers: r.headers, body: b }));
  });
  req.on('error', rej); if (body) req.write(body); req.end();
});

(async () => {
  const child = spawn(process.execPath, ['server.js'], { env: Object.assign({}, process.env, { WEXIO_DATA_DIR: DIR, PORT: String(PORT) }), stdio: 'ignore' });
  await new Promise(r => setTimeout(r, 700));

  try {
    // 1. prazdne load
    let r = await http('GET', '/api.php?fn=load&cid=local');
    t('T1 prazdny stav vracia __nodata', r.status === 200 && JSON.parse(r.body).__nodata === true);
    t('T2 X-Sklad-Rev hlavička', r.headers['x-sklad-rev'] === '0');

    // 2. save
    r = await http('POST', '/api.php?fn=save&cid=local&audit=Test', { 'Content-Type': 'application/json', 'X-Sklad-Rev': '0' },
      JSON.stringify({ dph: 23, items: [{ id: 'i1', name: 'RAM' }], docs: [], partners: [] }));
    t('T3 save ok rev 1', r.status === 200 && JSON.parse(r.body).rev === 1);

    // 3. load po save
    r = await http('GET', '/api.php?fn=load&cid=local');
    t('T4 load vracia data', JSON.parse(r.body).items[0].name === 'RAM');
    t('T5 rev sa zvyšil', r.headers['x-sklad-rev'] === '1');

    // 4. konflikt revizii
    r = await http('POST', '/api.php?fn=save&cid=local', { 'Content-Type': 'application/json', 'X-Sklad-Rev': '0' }, JSON.stringify({ dph: 23 }));
    t('T6 konflikt starej rev', r.status === 409 && JSON.parse(r.body).error === 'conflict');

    // 5. index.html + shim
    r = await http('GET', '/');
    t('T7 servuje index.html s desktop shimom', r.status === 200 && r.body.includes('wexio-desktop: offline shim'));

    // 6. subory: data, zaloha, audit
    t('T8 data.json existuje', fs.existsSync(path.join(DIR, 'data.json')));
    t('T9 denna zaloha existuje', fs.readdirSync(path.join(DIR, 'backups')).some(f => f.startsWith('data-')));
    t('T10 audit log zapisany', fs.readFileSync(path.join(DIR, 'audit.log'), 'utf8').includes('Test'));

    // 7. online funkcie = stub
    r = await http('GET', '/api.php?fn=ggclient');
    t('T11 online funkcie bezia len na stub', JSON.parse(r.body).ok === false);
    r = await http('GET', '/api.php?fn=companies');
    t('T12 jednofirmovy rezim', JSON.parse(r.body).multi === false);

    // 8. zly JSON
    r = await http('POST', '/api.php?fn=save&cid=local', { 'Content-Type': 'application/json', 'X-Sklad-Rev': '1' }, 'not json');
    t('T13 zly JSON odmietnuty', r.status === 400);
  } finally {
    child.kill();
  }
  console.log('\n' + pass + ' OK, ' + fail + ' FAIL');
  fs.rmSync(DIR, { recursive: true, force: true });
  process.exit(fail ? 1 : 0);
})();
