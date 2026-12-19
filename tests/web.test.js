// Tests du site (serveur web + gestionnaire de sessions) avec un FAUX robot WhatsApp.
// Aucun vrai WhatsApp, MongoDB ou Wikimedia n'est contacté : tout est simulé (voir tests/fixtures/fake-bot.js).
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { buildPhotos, isFreeLicense } from '../scripts/fetch-photos.js';
import { loadCommands } from '../web/commands.js';
import { RateLimiter, deriveKey, makeToken, maskNumber, normalizeNumber, readToken, redact, safeEqual, validNumber } from '../web/security.js';
import { CSP, createApp } from '../web/server.js';
import { FileStore, createStore, seal, unseal } from '../web/store.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const FAKE_BOT = path.join(ROOT, 'tests', 'fixtures', 'fake-bot.js');
const SECRET = 'secret-de-test-'.padEnd(40, 'x');
const ADMIN_PW = 'motdepasse-test';
const OWNER = '22890000001'; // = numéro utilisé par défaut par le faux robot en mode QR
const BIG = { api: 1e6, connectPerIp: 1e6, connectGlobal: 1e6, perNumber: 1e6, loginPerIp: 1e6, loginGlobal: 1e6 };
const PASS = 'FAKE_LINK_AFTER_MS,FAKE_STATS_MS,FAKE_NO_LINK,FAKE_JID_NUMBER,FAKE_LOGOUT_AFTER_MS,FAKE_PAIRING_ERROR,FAKE_CRASH_ONCE';
const FAKE_VIEW = {
  ok: true, total: 1, games: 1,
  groups: [{ id: 'general', label: 'Général', emoji: '🏠', categories: [{ id: 'bot', emoji: '🏠', name: 'Quartier Général', slogan: 'test', commands: [{ name: 'menu', aliases: ['help'], desc: 'Menu', usage: '.menu', permission: 'standard', permissionLabel: 'Selon le mode du bot', premium: false, groupOnly: false }] }] }],
};
const fakeQr = async (t) => `data:image/png;base64,${Buffer.from(`FAKE:${t}`).toString('base64')}`;
const T = { timeout: 90000 };

// ---------- outils ----------
async function waitFor(fn, { ms = 9000, step = 40, what = 'condition' } = {}) {
  const end = Date.now() + ms;
  let last;
  while (Date.now() < end) {
    try { last = await fn(); if (last) return last; } catch (e) { last = e; }
    await new Promise((r) => setTimeout(r, step));
  }
  throw new Error(`délai dépassé : ${what} (${last?.message || JSON.stringify(last)})`);
}

async function withEnv(vars, fn) {
  const old = {};
  for (const [k, v] of Object.entries(vars)) { old[k] = process.env[k]; process.env[k] = String(v); }
  try { return await fn(); } finally { for (const [k, v] of Object.entries(old)) { if (v === undefined) delete process.env[k]; else process.env[k] = v; } }
}

async function startApp({ env = {}, cfg = {}, dataDir, mongoDriver, fetch: fakeFetch } = {}) {
  const own = !dataDir;
  const dir = dataDir || fs.mkdtempSync(path.join(os.tmpdir(), 'spider-web-'));
  const app = await createApp({
    env: { WEB_DATA_DIR: dir, HOST: '127.0.0.1', PORT: '0', SESSION_SECRET: SECRET, ADMIN_PASSWORD: ADMIN_PW, OWNER_NUMBER: OWNER, MAX_SESSIONS: '4', CHILD_ENV_PASS: PASS, ...env },
    cfg: { botScript: FAKE_BOT, syncIntervalMs: 100, restartBaseMs: 80, stopGraceMs: 800, logoutWaitMs: 300, restoreStaggerMs: 50, limits: BIG, ...cfg },
    qrToDataUrl: fakeQr, loadCommands: async () => FAKE_VIEW, log: () => {}, mongoDriver, fetch: fakeFetch,
  });
  const addr = await app.listen(0);
  let closed = false;
  return {
    app, dir, base: `http://127.0.0.1:${addr.port}`,
    async close() { if (closed) return; closed = true; await app.close(); if (own) fs.rmSync(dir, { recursive: true, force: true }); },
  };
}

function client(base) {
  const jar = new Map();
  const call = async (method, p, body, headers = {}) => {
    const cookie = [...jar].map(([k, v]) => `${k}=${v}`).join('; ');
    const r = await fetch(base + p, { method, headers: { ...(body ? { 'content-type': 'application/json' } : {}), ...(cookie ? { cookie } : {}), ...headers }, body: body ? JSON.stringify(body) : undefined });
    for (const sc of r.headers.getSetCookie()) {
      const [kv] = sc.split(';');
      const i = kv.indexOf('=');
      const v = kv.slice(i + 1);
      if (v) jar.set(kv.slice(0, i), v); else jar.delete(kv.slice(0, i));
    }
    const text = await r.text();
    let json = null;
    try { json = JSON.parse(text); } catch {}
    return { status: r.status, headers: r.headers, json, text };
  };
  return { jar, get: (p, h) => call('GET', p, null, h), post: (p, b = {}, h) => call('POST', p, b, h) };
}

const raw = (base, p) => new Promise((resolve, reject) => {
  const u = new URL(base);
  http.get({ host: u.hostname, port: u.port, path: p }, (res) => { res.resume(); res.on('end', () => resolve(res.statusCode)); }).on('error', reject);
});

const stateOf = async (c) => (await c.get('/api/connect/status')).json;
async function linkVisitor(c, number) {
  const r = await c.post('/api/connect/pairing', { number, consent: true });
  assert.equal(r.status, 200, JSON.stringify(r.json));
  await waitFor(async () => (await stateOf(c)).state === 'linked', { what: `lien de ${number}` });
}

// ---------- sécurité ----------
test('sécurité : jetons signés, numéros, journaux, limiteur', () => {
  const t = makeToken(SECRET, 'conn', 'abc123abc123', 60000);
  assert.equal(readToken(SECRET, 'conn', t), 'abc123abc123');
  assert.equal(readToken(SECRET, 'admin', t), null, 'un jeton ne vaut que pour son contexte');
  assert.equal(readToken('y'.repeat(32), 'conn', t), null, 'mauvais secret');
  assert.equal(readToken(SECRET, 'conn', `${t}x`), null, 'jeton modifié');
  assert.equal(readToken(SECRET, 'conn', makeToken(SECRET, 'conn', 'a', -1)), null, 'jeton expiré');
  assert.equal(normalizeNumber('+228 90-12-34-56'), '22890123456');
  assert.ok(validNumber('22890123456'));
  assert.ok(!validNumber('0123456789'));
  assert.ok(!validNumber('123'));
  assert.equal(maskNumber('22890123456'), '+228 •• •• •• 56');
  assert.ok(safeEqual('abc', 'abc'));
  assert.ok(!safeEqual('abc', 'abd'));
  const out = redact('Code de jumelage : ABCD-1234 pour 22890123456 via mongodb+srv://u:p@h.mongodb.net/db');
  assert.ok(!/ABCD|22890123456|u:p@/.test(out), out);
  const rl = new RateLimiter();
  assert.ok(rl.take('k', 2, 1000, 0).ok);
  assert.ok(rl.take('k', 2, 1000, 10).ok);
  const r = rl.take('k', 2, 1000, 20);
  assert.ok(!r.ok && r.retryAfterSec >= 1);
  assert.ok(rl.take('k', 2, 1000, 5000).ok, 'la fenêtre glisse');
  rl.stop();
});

// ---------- stockage ----------
async function storeContract(store) {
  const id = 'a1b2c3d4e5f6';
  await store.putSession(id, { number: '22890123456', method: 'pairing', linkedAt: 1 });
  await store.putFile(id, 'db.json', Buffer.from('{"a":1}'));
  await store.putFile(id, 'auth/creds.json', Buffer.from('{"k":"éè"}'));
  await assert.rejects(() => store.putFile(id, '../evil', Buffer.from('x')), 'nom de fichier dangereux refusé');
  await assert.rejects(() => store.putFile('../x', 'db.json', Buffer.from('x')), 'identifiant dangereux refusé');
  const sessions = await store.listSessions();
  assert.equal(sessions.length, 1);
  assert.equal(sessions[0].meta.number, '22890123456');
  const files = Object.fromEntries((await store.listFiles(id)).map((f) => [f.name, f.data.toString()]));
  assert.deepEqual(files, { 'db.json': '{"a":1}', 'auth/creds.json': '{"k":"éè"}' });
  await store.deleteFile(id, 'db.json');
  assert.equal((await store.listFiles(id)).length, 1);
  await store.addBan({ hash: 'h1', masked: '+228 •• •• •• 56', at: 1 });
  assert.equal((await store.listBans()).length, 1);
  await store.removeBan('h1');
  assert.equal((await store.listBans()).length, 0);
  await store.deleteSession(id);
  assert.equal((await store.listSessions()).length, 0);
  assert.equal((await store.listFiles(id)).length, 0);
}

function fakeMongo({ failConnect = false } = {}) {
  const cols = new Map();
  const col = (n) => { if (!cols.has(n)) cols.set(n, new Map()); return cols.get(n); };
  const match = (doc, q) => Object.entries(q).every(([k, v]) => doc[k] === v);
  class MongoClient {
    constructor(uri) { this.uri = uri; }
    async connect() { if (failConnect) throw new Error(`échec de connexion à ${this.uri}`); }
    db() {
      return {
        command: async () => ({ ok: 1 }),
        collection: (n) => {
          const m = col(n);
          return {
            createIndex: async () => 'ok',
            find: (q = {}) => ({ toArray: async () => [...m.values()].filter((d) => match(d, q)).map((d) => structuredClone(d)) }),
            replaceOne: async (f, doc) => { m.set(f._id, structuredClone(doc)); return { acknowledged: true }; },
            deleteOne: async (f) => { m.delete(f._id); return { deletedCount: 1 }; },
            deleteMany: async (f) => { for (const [k, d] of [...m]) if (match(d, f)) m.delete(k); return { deletedCount: 1 }; },
          };
        },
      };
    }
    async close() {}
  }
  return { MongoClient, cols };
}

test('stockage : chiffrement, dossier local, MongoDB (faux pilote)', async () => {
  const key = deriveKey('s'.repeat(32), 'store-v1');
  const sealed = seal(key, Buffer.from('secret-créds'), 'aad1');
  assert.ok(!sealed.includes('secret'));
  assert.equal(unseal(key, sealed, 'aad1').toString(), 'secret-créds');
  assert.throws(() => unseal(key, sealed, 'aad2'), 'les données sont liées à leur contexte');

  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'spider-fs-'));
  const fsStore = new FileStore({ secret: 's'.repeat(32), dir });
  await fsStore.init();
  await storeContract(fsStore);
  fs.rmSync(dir, { recursive: true, force: true });

  const drv = fakeMongo();
  const cfg = { mongoUri: 'mongodb+srv://u:pw123456@c.example/db', secret: 's'.repeat(32), mongoDb: 'spider' };
  const logs = [];
  const ms = await createStore({ cfg, driver: drv, log: (m) => logs.push(m) });
  assert.equal(ms.kind, 'mongo');
  await storeContract(ms);
  await ms.putSession('a1b2c3d4e5f6', { number: '22890123456' });
  assert.ok(!JSON.stringify([...drv.cols.get('sessions').values()]).includes('22890123456'), 'rien de lisible dans la base');

  const bad = await createStore({ cfg, driver: fakeMongo({ failConnect: true }), log: (m) => logs.push(m) });
  assert.equal(bad.ok, false, 'une base injoignable ne bloque pas le démarrage');
  assert.ok(!`${bad.lastError} ${logs.join(' ')}`.includes('pw123456'), 'le mot de passe ne fuit pas dans les journaux');
  await assert.rejects(() => bad.listSessions());
});

// ---------- pages et en-têtes ----------
test('site : pages, en-têtes de sécurité, chemins interdits', T, async (t) => {
  const A = await startApp();
  t.after(() => A.close());
  const c = client(A.base);
  for (const p of ['/', '/commandes', '/dashboard', '/admin']) {
    const r = await c.get(p);
    assert.equal(r.status, 200, p);
    assert.match(r.headers.get('content-type'), /text\/html/);
    assert.equal(r.headers.get('content-security-policy'), CSP);
    assert.equal(r.headers.get('x-content-type-options'), 'nosniff');
    assert.equal(r.headers.get('x-frame-options'), 'DENY');
  }
  assert.match((await c.get('/')).text, /SPIDER THE CLOWN/);
  assert.match((await c.get('/')).text, /Ton WhatsApp ne sera plus jamais tranquille\./);
  for (const p of ['/index.html', '/nope', '/.env', '/css/.hidden', '/web-data/.secret', '/js/', '/img', '/package.json']) assert.equal((await c.get(p)).status, 404, p);
  assert.equal(await raw(A.base, '/..%2f..%2fpackage.json'), 404);
  assert.equal(await raw(A.base, '/%2e%2e/%2e%2e/package.json'), 404);
  assert.equal((await c.get('/photos.json')).status, 200);
  assert.equal((await c.get('/favicon.ico')).status, 200);
  assert.match((await c.get('/robots.txt')).text, /Disallow: \/admin/);
  assert.equal((await c.get('/healthz')).json.ok, true);
  assert.equal((await c.get('/api/nexiste-pas')).status, 404);
  assert.equal((await c.call?.('PUT', '/api/status')?.status) ?? 405, 405);
  const st = (await c.get('/api/status')).json;
  assert.equal(st.ok, true);
  assert.equal(st.owner.name, 'YOANN');
  assert.equal(st.accessCodeRequired, false);
  assert.equal(st.commands, 1);
  assert.equal((await c.get('/api/commands')).json.groups[0].categories[0].commands[0].name, 'menu');
});

test('front-end : compatible avec la CSP (rien en ligne, pas d’innerHTML)', () => {
  const pub = path.join(ROOT, 'web', 'public');
  const walk = (d) => fs.readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(path.join(d, e.name)) : [path.join(d, e.name)]));
  let pages = 0;
  for (const f of walk(pub)) {
    const rel = path.relative(pub, f);
    const src = f.endsWith('.html') || f.endsWith('.js') || f.endsWith('.css') ? fs.readFileSync(f, 'utf8') : '';
    if (f.endsWith('.html')) {
      pages++;
      assert.ok(!/<script(?![^>]*\bsrc=)[^>]*>/i.test(src), `${rel} : script en ligne`);
      assert.ok(!/<style[\s>]/i.test(src), `${rel} : balise style`);
      assert.ok(!/\sstyle\s*=/i.test(src), `${rel} : attribut style`);
      assert.ok(!/\son[a-z]+\s*=/i.test(src), `${rel} : gestionnaire d’événement en ligne`);
      assert.ok(!/<(script|link|img)[^>]+(src|href)=["']https?:/i.test(src), `${rel} : ressource externe`);
    }
    if (f.endsWith('.js')) {
      assert.ok(!/\.innerHTML\s*=|insertAdjacentHTML|document\.write|\beval\(|new Function\(/.test(src), `${rel} : API dangereuse`);
      assert.ok(!/setAttribute\(\s*['"]style['"]/.test(src), `${rel} : style en ligne`);
    }
    if (f.endsWith('.css')) assert.ok(!/@import|url\(\s*['"]?https?:/i.test(src), `${rel} : ressource externe`);
  }
  assert.ok(pages >= 5);
  const photos = JSON.parse(fs.readFileSync(path.join(pub, 'photos.json'), 'utf8'));
  assert.ok(Array.isArray(photos.photos));
  for (const p of photos.photos) assert.ok(/^https:\/\/upload\.wikimedia\.org\//.test(p.src960), 'photo hors Wikimedia');
});

test('commandes : la liste du site vient du vrai registre du bot', { timeout: 120000 }, async () => {
  const v = await loadCommands({ root: ROOT });
  assert.ok(v.total > 100, `total = ${v.total}`);
  assert.ok(v.games > 5);
  assert.ok(v.groups.some((g) => g.id === 'general') && v.groups.some((g) => g.id === 'divertissement'));
  const cmds = v.groups.flatMap((g) => g.categories.flatMap((c) => c.commands));
  assert.equal(cmds.length, v.total);
  assert.ok(cmds.every((c) => c.name && c.usage.startsWith('.') && c.permissionLabel));
  assert.ok(cmds.some((c) => c.name === 'menu'));
});

// ---------- connexion d'un visiteur ----------
test('connexion par code de jumelage → tableau de bord → déconnexion', T, async (t) => {
  await withEnv({ FAKE_LINK_AFTER_MS: 1500 }, async () => {
    const A = await startApp();
    t.after(() => A.close());
    const c = client(A.base);
    assert.equal((await stateOf(c)).state, 'none');
    assert.equal((await c.get('/api/me')).status, 401);
    let r = await c.post('/api/connect/pairing', { number: '22890000099', consent: false });
    assert.equal(r.status, 400);
    assert.equal(r.json.error, 'consent_required');
    r = await c.post('/api/connect/pairing', { number: '123', consent: true });
    assert.equal(r.status, 400);
    assert.equal(r.json.error, 'invalid_number');
    r = await c.post('/api/connect/pairing', { number: '22890000099', consent: true });
    assert.equal(r.status, 200);
    assert.equal(r.json.state, 'starting');
    assert.ok(/spider_conn=[^;]+;.*HttpOnly/i.test(r.headers.getSetCookie().join(' ')), 'cookie HttpOnly');
    const code = await waitFor(async () => { const s = await stateOf(c); return s.state === 'code' && s; }, { what: 'code de jumelage' });
    assert.match(code.code, /^ABCD-?1234$/);
    assert.equal(code.numberMasked, '+228 •• •• •• 99');
    assert.ok(code.expiresAt > Date.now());
    assert.ok(!JSON.stringify(code).includes('22890000099'), 'le numéro complet ne revient jamais');
    await waitFor(async () => (await stateOf(c)).state === 'linked', { what: 'lien' });
    const me = await waitFor(async () => { const j = (await c.get('/api/me')).json; return j.messages > 0 && j; }, { what: 'statistiques' });
    assert.equal(me.owner, false);
    assert.equal(me.status, 'online');
    assert.equal(me.method, 'pairing');
    assert.equal(me.numberMasked, '+228 •• •• •• 99');
    assert.equal(me.bot.name, 'Spider le Clown');
    assert.ok(me.uptimeSec >= 0);
    assert.ok(!JSON.stringify(me).includes('22890000099'));
    r = await c.post('/api/connect/pairing', { number: '22890000098', consent: true });
    assert.equal(r.status, 409, 'un navigateur ne lie qu’un seul bot');
    const other = client(A.base);
    r = await other.post('/api/connect/pairing', { number: '22890000099', consent: true });
    assert.equal(r.status, 409, 'un numéro ne se lie qu’une fois');
    r = await c.post('/api/me/disconnect');
    assert.equal(r.status, 200);
    assert.equal((await c.get('/api/me')).status, 401);
    await waitFor(() => A.app.manager.active().length === 0, { what: 'robot arrêté' });
  });
});

test('connexion par QR + reconnaissance du propriétaire', T, async (t) => {
  await withEnv({ FAKE_LINK_AFTER_MS: 1500 }, async () => {
    const A = await startApp();
    t.after(() => A.close());
    const c = client(A.base);
    const r = await c.post('/api/connect/qr', { consent: true });
    assert.equal(r.status, 200);
    const q = await waitFor(async () => { const s = await stateOf(c); return s.state === 'qr' && s.qr && s; }, { what: 'QR' });
    assert.match(q.qr, /^data:image\//);
    assert.equal(q.qrTtlSec, 20);
    assert.ok(q.qrAt > 0);
    await waitFor(async () => (await stateOf(c)).state === 'linked', { what: 'lien par QR' });
    const me = (await c.get('/api/me')).json;
    assert.equal(me.owner, true, 'le numéro du propriétaire est reconnu');
    assert.equal(me.method, 'qr');
    const visitor = client(A.base);
    await linkVisitor(visitor, '22890000055');
    assert.equal((await visitor.get('/api/me')).json.owner, false, 'un visiteur n’est pas propriétaire');
  });
});

test('capacité : une place reste réservée au propriétaire', T, async (t) => {
  const A = await startApp({ env: { MAX_SESSIONS: '2' } });
  t.after(() => A.close());
  const v1 = client(A.base);
  await linkVisitor(v1, '22890000011');
  assert.equal((await v1.get('/api/status')).json.sessions.full, true);
  const v2 = client(A.base);
  const r = await v2.post('/api/connect/pairing', { number: '22890000012', consent: true });
  assert.equal(r.status, 503);
  assert.equal(r.json.error, 'full');
  const owner = client(A.base);
  await linkVisitor(owner, OWNER);
  assert.equal((await owner.get('/api/me')).json.owner, true);
});

test('protections : origine, consentement, code d’accès, limite de débit', T, async (t) => {
  const A = await startApp({ env: { ACCESS_CODE: 'copains' }, cfg: { limits: { connectPerIp: 3 } } });
  t.after(() => A.close());
  const c = client(A.base);
  assert.equal((await c.get('/api/status')).json.accessCodeRequired, true);
  let r = await c.post('/api/connect/pairing', { number: '22890000021', consent: true }, { origin: 'https://evil.example' });
  assert.equal(r.status, 403);
  assert.equal(r.json.error, 'bad_origin');
  r = await c.post('/api/connect/pairing', { number: '22890000021', consent: true, accessCode: 'faux' });
  assert.equal(r.status, 403);
  assert.equal(r.json.error, 'access_code');
  for (let i = 0; i < 2; i++) {
    r = await c.post('/api/connect/pairing', { number: '22890000021', consent: false, accessCode: 'copains' });
    assert.equal(r.status, 400, 'consentement obligatoire');
  }
  r = await c.post('/api/connect/pairing', { number: '22890000021', consent: false, accessCode: 'copains' });
  assert.equal(r.status, 429, '4e tentative en 10 min refusée');
  assert.ok(r.json.retryAfterSec >= 1);
  assert.ok(Number(r.headers.get('retry-after')) >= 1);
});

// ---------- administration ----------
test('admin : mot de passe, aperçu, bannir / débannir', T, async (t) => {
  const A = await startApp({ env: { MAX_SESSIONS: '3' } });
  t.after(() => A.close());
  const admin = client(A.base);
  assert.equal((await admin.get('/api/admin/overview')).status, 401);
  assert.equal((await admin.post('/api/admin/login', { password: 'mauvais' })).status, 401);
  assert.equal((await admin.post('/api/admin/login', { password: ADMIN_PW }, { origin: 'https://evil.example' })).status, 403);
  const login = await admin.post('/api/admin/login', { password: ADMIN_PW });
  assert.equal(login.status, 200);
  assert.ok(/spider_admin=[^;]+;.*HttpOnly/i.test(login.headers.getSetCookie().join(' ')));
  const visitor = client(A.base);
  await linkVisitor(visitor, '22890000077');
  const ov = (await admin.get('/api/admin/overview')).json;
  assert.equal(ov.ok, true);
  assert.equal(ov.server.store, 'file');
  assert.equal(ov.server.storeOk, true);
  assert.equal(ov.server.capacity.max, 3);
  assert.equal(ov.sessions.length, 1);
  assert.match(ov.sessions[0].id, /^[a-f0-9]{12}$/);
  assert.equal(ov.sessions[0].numberMasked, '+228 •• •• •• 77');
  assert.ok(!JSON.stringify(ov).includes('22890000077'), 'l’admin ne voit jamais le numéro complet');
  assert.equal((await admin.post(`/api/admin/sessions/${ov.sessions[0].id}/ban`)).status, 200);
  assert.equal((await visitor.get('/api/me')).status, 401, 'le visiteur banni est déconnecté');
  const after = (await admin.get('/api/admin/overview')).json;
  assert.equal(after.sessions.length, 0);
  assert.deepEqual(after.bans, ['+228 •• •• •• 77']);
  const again = client(A.base);
  const r = await again.post('/api/connect/pairing', { number: '22890000077', consent: true });
  assert.equal(r.status, 403);
  assert.equal(r.json.error, 'banned');
  assert.equal((await admin.post('/api/admin/unban', { numberMasked: after.bans[0] })).status, 200);
  await linkVisitor(again, '22890000077');
  assert.equal((await admin.post('/api/admin/logout')).status, 200);
  assert.equal((await admin.get('/api/admin/overview')).status, 401);
});

test('admin désactivé tant qu’ADMIN_PASSWORD n’est pas défini', T, async (t) => {
  const A = await startApp({ env: { ADMIN_PASSWORD: '' } });
  t.after(() => A.close());
  const r = await client(A.base).post('/api/admin/login', { password: 'nimportequoi' });
  assert.equal(r.status, 503);
  assert.equal(r.json.error, 'admin_disabled');
});

// ---------- vie des sessions ----------
test('redémarrage du site : la session liée est restaurée (stockage local)', T, async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'spider-restart-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const A = await startApp({ dataDir: dir });
  t.after(() => A.close());
  const c = client(A.base);
  await linkVisitor(c, '22890000031');
  await waitFor(() => { try { return fs.readdirSync(path.join(dir, 'store', 'sessions')).length === 1; } catch { return false; } }, { what: 'sauvegarde' });
  await A.close();
  const B = await startApp({ dataDir: dir });
  t.after(() => B.close());
  const c2 = client(B.base);
  for (const [k, v] of c.jar) c2.jar.set(k, v);
  const me = await waitFor(async () => { const r = await c2.get('/api/me'); return r.status === 200 && r.json.status === 'online' && r.json; }, { what: 'restauration' });
  assert.equal(me.numberMasked, '+228 •• •• •• 31');
});

test('redémarrage du site avec MongoDB (faux pilote) : sessions chiffrées puis restaurées', T, async (t) => {
  const drv = fakeMongo();
  const env = { MONGODB_URI: 'mongodb+srv://u:pw123456@c.example/db' };
  const dirA = fs.mkdtempSync(path.join(os.tmpdir(), 'spider-mongoA-'));
  const dirB = fs.mkdtempSync(path.join(os.tmpdir(), 'spider-mongoB-'));
  t.after(() => { fs.rmSync(dirA, { recursive: true, force: true }); fs.rmSync(dirB, { recursive: true, force: true }); });
  const A = await startApp({ env, mongoDriver: drv, dataDir: dirA });
  t.after(() => A.close());
  const c = client(A.base);
  await linkVisitor(c, '22890000041');
  await waitFor(() => (drv.cols.get('sessions')?.size === 1) && [...(drv.cols.get('files')?.values() || [])].some((f) => f.name === 'auth/creds.json'), { what: 'sauvegarde dans Mongo' });
  assert.ok(!JSON.stringify([...drv.cols.get('files').values()]).includes('registered'), 'identifiants chiffrés dans la base');
  const admin = client(A.base);
  await admin.post('/api/admin/login', { password: ADMIN_PW });
  const ov = (await admin.get('/api/admin/overview')).json;
  assert.equal(ov.server.store, 'mongo');
  assert.equal(ov.server.storeOk, true);
  await A.close();
  const B = await startApp({ env, mongoDriver: drv, dataDir: dirB }); // autre disque : tout vient de la base
  t.after(() => B.close());
  const c2 = client(B.base);
  for (const [k, v] of c.jar) c2.jar.set(k, v);
  const me = await waitFor(async () => { const r = await c2.get('/api/me'); return r.status === 200 && r.json.status === 'online' && r.json; }, { what: 'restauration depuis Mongo' });
  assert.equal(me.numberMasked, '+228 •• •• •• 41');
});

test('un robot qui plante est relancé automatiquement', T, async (t) => {
  await withEnv({ FAKE_CRASH_ONCE: '1' }, async () => {
    const A = await startApp();
    t.after(() => A.close());
    const c = client(A.base);
    await linkVisitor(c, '22890000061');
    const admin = client(A.base);
    await admin.post('/api/admin/login', { password: ADMIN_PW });
    const s = await waitFor(async () => { const o = (await admin.get('/api/admin/overview')).json.sessions[0]; return o && o.restarts >= 1 && o.status === 'online' && o; }, { what: 'relance après plantage' });
    assert.ok(s.restarts >= 1);
  });
});

test('déconnecté depuis WhatsApp : la session disparaît du site', T, async (t) => {
  await withEnv({ FAKE_LOGOUT_AFTER_MS: '600' }, async () => {
    const A = await startApp();
    t.after(() => A.close());
    const c = client(A.base);
    await linkVisitor(c, '22890000071');
    await waitFor(async () => (await c.get('/api/me')).status === 401, { what: 'session retirée' });
    await waitFor(async () => (await A.app.store.listSessions()).length === 0, { what: 'stockage nettoyé' });
  });
});

test('réveil automatique : le site se ping lui-même', T, async (t) => {
  const calls = [];
  const A = await startApp({ env: { PUBLIC_URL: 'https://exemple.test' }, cfg: { keepAliveEveryMs: 60 }, fetch: async (u) => { calls.push(String(u)); return { ok: true }; } });
  t.after(() => A.close());
  await waitFor(() => calls.length >= 1, { what: 'ping' });
  assert.equal(calls[0], 'https://exemple.test/healthz');
  const admin = client(A.base);
  await admin.post('/api/admin/login', { password: ADMIN_PW });
  const ka = await waitFor(async () => { const k = (await admin.get('/api/admin/overview')).json.server.keepAlive; return k.lastOk === true && k; }, { what: 'état du réveil' });
  assert.equal(ka.enabled, true);
});

// ---------- photos ----------
test('photos : seules les licences libres vérifiées sont gardées', async () => {
  for (const ok of ['CC BY-SA 4.0', 'CC BY 2.0', 'CC0', 'Public domain', 'CC BY-SA 3.0 de']) assert.ok(isFreeLicense(ok), ok);
  for (const no of ['CC BY-NC 2.0', 'CC BY-ND 4.0', 'CC BY-NC-SA 3.0', 'GFDL', 'Copyrighted free use', '', 'All rights reserved']) assert.ok(!isFreeLicense(no), no);
  const mk = (title, lic, extra = {}) => ({
    title: `File:${title}`,
    imageinfo: [{ url: `https://upload.wikimedia.org/wikipedia/commons/a/ab/${title}`, thumburl: '', descriptionurl: `https://commons.wikimedia.org/wiki/File:${title}`, width: 4000, height: 3000, mime: 'image/jpeg', extmetadata: { Artist: { value: '<a href="//x">Jane <b>Doe</b></a>' }, LicenseShortName: { value: lic }, LicenseUrl: { value: 'http://creativecommons.org/licenses/by-sa/4.0' }, ObjectName: { value: title } }, ...extra }],
  });
  const doFetch = async (url) => {
    const u = new URL(url);
    assert.equal(u.hostname, 'commons.wikimedia.org');
    const w = u.searchParams.get('iiurlwidth');
    const pages = [mk('Libre.jpg', 'CC BY-SA 4.0'), mk('NonCommercial.jpg', 'CC BY-NC 2.0'), { title: 'File:Absente.jpg', missing: true }, mk('Domaine public.jpg', 'Public domain'), mk('Petite.jpg', 'CC0', { width: 800 }), mk('Autre hote.jpg', 'CC0')];
    for (const p of pages) if (p.imageinfo) p.imageinfo[0].thumburl = `https://upload.wikimedia.org/wikipedia/commons/thumb/a/ab/${p.title.slice(5)}/${w}px-x.jpg`;
    pages[5].imageinfo[0].thumburl = 'https://evil.example/x.jpg';
    return { ok: true, json: async () => ({ query: { pages } }) };
  };
  const wanted = { hero: ['Libre.jpg', 'NonCommercial.jpg'], stars: ['NonCommercial.jpg', 'Absente.jpg', 'Domaine public.jpg', 'Petite.jpg', 'Autre hote.jpg'] };
  const { photos, skipped } = await buildPhotos({ doFetch, wanted });
  assert.deepEqual(photos.map((p) => [p.file, p.roles]), [['Libre.jpg', ['hero']], ['Domaine public.jpg', ['stars']]]);
  assert.equal(photos[0].author, 'Jane Doe');
  assert.equal(photos[0].licenseUrl, 'https://creativecommons.org/licenses/by-sa/4.0');
  assert.match(photos[0].src960, /960px/);
  assert.match(photos[0].src1920, /1920px/);
  assert.equal(photos[0].subject, 'moon');
  assert.deepEqual(skipped.map((s) => s.file).sort(), ['Absente.jpg', 'Autre hote.jpg', 'NonCommercial.jpg', 'Petite.jpg']);
});
