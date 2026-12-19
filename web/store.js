// ============================================================
//  Stockage durable des sessions (Render efface le disque à chaque redémarrage)
//  • MongoStore : MongoDB Atlas (gratuit) — utilisé dès que MONGODB_URI est défini
//  • FileStore  : dossier local — essai en local / serveur avec disque durable
//  Tout est chiffré (AES-256-GCM) avec une clé dérivée de SESSION_SECRET : la base seule ne livre rien.
// ============================================================
import crypto from 'node:crypto';
import fsp from 'node:fs/promises';
import path from 'node:path';
import { deriveKey, redact } from './security.js';

export const NAME_RE = /^(db\.json|auth\/[A-Za-z0-9._@+=,~-]{1,180})$/;
export const MAX_FILE_BYTES = 8 * 1024 * 1024;
const ID_RE = /^[a-f0-9]{12}$/;

export function seal(key, data, aad) {
  const iv = crypto.randomBytes(12);
  const c = crypto.createCipheriv('aes-256-gcm', key, iv);
  c.setAAD(Buffer.from(String(aad)));
  const enc = Buffer.concat([c.update(data), c.final()]);
  return Buffer.concat([iv, c.getAuthTag(), enc]).toString('base64');
}

export function unseal(key, b64, aad) {
  const raw = Buffer.from(String(b64), 'base64');
  if (raw.length < 29) throw new Error('données chiffrées invalides');
  const d = crypto.createDecipheriv('aes-256-gcm', key, raw.subarray(0, 12));
  d.setAAD(Buffer.from(String(aad)));
  d.setAuthTag(raw.subarray(12, 28));
  return Buffer.concat([d.update(raw.subarray(28)), d.final()]);
}

class BaseStore {
  constructor({ secret }) {
    this.key = deriveKey(secret, 'store-v1');
    this.ok = true;
    this.lastError = '';
    this.lastOkAt = 0;
  }
  async run(label, fn) {
    try {
      const r = await fn();
      this.ok = true; this.lastOkAt = Date.now();
      return r;
    } catch (e) {
      this.ok = false; this.lastError = redact(`${label} : ${e?.message || e}`).slice(0, 300);
      throw e;
    }
  }
  sealMeta(id, meta) { return seal(this.key, Buffer.from(JSON.stringify(meta)), `meta/${id}`); }
  openMeta(id, sealed) { return JSON.parse(unseal(this.key, sealed, `meta/${id}`).toString('utf8')); }
  sealFile(id, name, buf) { return seal(this.key, buf, `file/${id}/${name}`); }
  openFile(id, name, sealed) { return unseal(this.key, sealed, `file/${id}/${name}`); }
}

const checkId = (id) => { if (!ID_RE.test(String(id))) throw new Error('identifiant de session invalide'); };
const checkName = (name) => { if (!NAME_RE.test(String(name))) throw new Error('nom de fichier de session invalide'); };

async function writeAtomic(file, data) {
  await fsp.mkdir(path.dirname(file), { recursive: true });
  const tmp = `${file}.tmp-${process.pid}-${crypto.randomBytes(3).toString('hex')}`;
  await fsp.writeFile(tmp, data, { mode: 0o600 });
  await fsp.rename(tmp, file);
}

// ---------------- Fichiers locaux ----------------
export class FileStore extends BaseStore {
  constructor(opts) {
    super(opts);
    this.kind = 'file';
    this.dir = opts.dir;
  }
  sessionFile(id) { checkId(id); return path.join(this.dir, 'sessions', `${id}.json`); }
  filesDir(id) { checkId(id); return path.join(this.dir, 'files', id); }
  async init() { await this.run('init', () => fsp.mkdir(path.join(this.dir, 'sessions'), { recursive: true })); }
  async ping() { return this.ok; }

  async listSessions() {
    return this.run('listSessions', async () => {
      const out = [];
      let names = [];
      try { names = await fsp.readdir(path.join(this.dir, 'sessions')); } catch {}
      for (const f of names) {
        if (!f.endsWith('.json')) continue;
        const id = f.slice(0, -5);
        if (!ID_RE.test(id)) continue;
        try {
          const doc = JSON.parse(await fsp.readFile(path.join(this.dir, 'sessions', f), 'utf8'));
          out.push({ id, meta: this.openMeta(id, doc.meta) });
        } catch { out.push({ id, error: 'illisible' }); }
      }
      return out;
    });
  }
  async putSession(id, meta) {
    return this.run('putSession', () => writeAtomic(this.sessionFile(id), JSON.stringify({ meta: this.sealMeta(id, meta), updatedAt: Date.now() })));
  }
  async deleteSession(id) {
    return this.run('deleteSession', async () => {
      await fsp.rm(this.sessionFile(id), { force: true });
      await fsp.rm(this.filesDir(id), { recursive: true, force: true });
    });
  }
  async listFiles(id) {
    return this.run('listFiles', async () => {
      const dir = this.filesDir(id);
      let names = [];
      try { names = await fsp.readdir(dir); } catch {}
      const out = [];
      for (const f of names) {
        let name = '';
        try {
          name = decodeURIComponent(f);
          checkName(name);
          out.push({ name, data: this.openFile(id, name, await fsp.readFile(path.join(dir, f), 'utf8')) });
        } catch { out.push({ name: name || f, error: 'illisible' }); }
      }
      return out;
    });
  }
  async putFile(id, name, buf) {
    checkName(name);
    return this.run('putFile', () => writeAtomic(path.join(this.filesDir(id), encodeURIComponent(name)), this.sealFile(id, name, buf)));
  }
  async deleteFile(id, name) {
    checkName(name);
    return this.run('deleteFile', () => fsp.rm(path.join(this.filesDir(id), encodeURIComponent(name)), { force: true }));
  }
  async listBans() {
    return this.run('listBans', async () => {
      try { const l = JSON.parse(await fsp.readFile(path.join(this.dir, 'bans.json'), 'utf8')); return Array.isArray(l) ? l : []; } catch { return []; }
    });
  }
  async saveBans(list) { return this.run('saveBans', () => writeAtomic(path.join(this.dir, 'bans.json'), JSON.stringify(list))); }
  async addBan(b) { const l = (await this.listBans()).filter((x) => x.hash !== b.hash); l.push(b); await this.saveBans(l); }
  async removeBan(hash) { await this.saveBans((await this.listBans()).filter((x) => x.hash !== hash)); }
  async close() {}
}

// ---------------- MongoDB Atlas ----------------
export class MongoStore extends BaseStore {
  constructor(opts) {
    super(opts);
    this.kind = 'mongo';
    this.uri = opts.uri;
    this.dbName = opts.dbName || 'spider';
    this.driver = opts.driver || null; // injectable (tests)
    this.client = null;
    this.db = null;
    this.lastTry = 0;
  }
  async init() {
    const drv = this.driver || (await import('mongodb'));
    const MongoClient = drv.MongoClient || drv.default?.MongoClient;
    if (!MongoClient) throw new Error('pilote mongodb introuvable');
    this.lastTry = Date.now();
    const client = new MongoClient(this.uri, { serverSelectionTimeoutMS: 10000, connectTimeoutMS: 10000, socketTimeoutMS: 30000, maxPoolSize: 5, appName: 'spider-clown' });
    try {
      await this.run('connexion', async () => {
        await client.connect();
        const db = client.db(this.dbName);
        await db.command({ ping: 1 });
        await db.collection('files').createIndex({ sid: 1 });
        this.client = client; this.db = db;
      });
    } catch (e) { try { await client.close(); } catch {} throw e; }
  }
  // Se (re)connecte à la demande, au plus une fois toutes les 20 s
  async ready() {
    if (this.db) return;
    if (this.lastTry && Date.now() - this.lastTry < 20000) throw new Error(this.lastError || 'base de données indisponible');
    await this.init();
  }
  async op(label, fn) { return this.run(label, async () => { await this.ready(); return fn(this.db); }); }
  async ping() { try { await this.op('ping', (db) => db.command({ ping: 1 })); return true; } catch { return false; } }

  async listSessions() {
    return this.op('listSessions', async (db) => {
      const out = [];
      for (const d of await db.collection('sessions').find({}).toArray()) {
        try { out.push({ id: d._id, meta: this.openMeta(d._id, d.meta) }); } catch { out.push({ id: d._id, error: 'illisible' }); }
      }
      return out;
    });
  }
  async putSession(id, meta) {
    checkId(id);
    return this.op('putSession', (db) => db.collection('sessions').replaceOne({ _id: id }, { _id: id, meta: this.sealMeta(id, meta), updatedAt: Date.now() }, { upsert: true }));
  }
  async deleteSession(id) {
    checkId(id);
    return this.op('deleteSession', async (db) => {
      await db.collection('files').deleteMany({ sid: id });
      await db.collection('sessions').deleteOne({ _id: id });
    });
  }
  async listFiles(id) {
    checkId(id);
    return this.op('listFiles', async (db) => {
      const out = [];
      for (const d of await db.collection('files').find({ sid: id }).toArray()) {
        try { checkName(d.name); out.push({ name: d.name, data: this.openFile(id, d.name, d.data) }); } catch { out.push({ name: String(d.name), error: 'illisible' }); }
      }
      return out;
    });
  }
  async putFile(id, name, buf) {
    checkId(id); checkName(name);
    const _id = `${id}/${name}`;
    return this.op('putFile', (db) => db.collection('files').replaceOne({ _id }, { _id, sid: id, name, data: this.sealFile(id, name, buf), size: buf.length, updatedAt: Date.now() }, { upsert: true }));
  }
  async deleteFile(id, name) {
    checkId(id); checkName(name);
    return this.op('deleteFile', (db) => db.collection('files').deleteOne({ _id: `${id}/${name}` }));
  }
  async listBans() { return this.op('listBans', (db) => db.collection('bans').find({}).toArray()); }
  async addBan(b) { return this.op('addBan', (db) => db.collection('bans').replaceOne({ _id: b.hash }, { _id: b.hash, ...b }, { upsert: true })); }
  async removeBan(hash) { return this.op('removeBan', (db) => db.collection('bans').deleteOne({ _id: hash })); }
  async close() { try { await this.client?.close(); } catch {} this.client = null; this.db = null; }
}

// MongoDB si MONGODB_URI est défini (la connexion échouée n'empêche pas le site de démarrer : elle est retentée), sinon dossier local.
export async function createStore({ cfg, log = () => {}, driver } = {}) {
  if (cfg.mongoUri) {
    const s = new MongoStore({ secret: cfg.secret, uri: cfg.mongoUri, dbName: cfg.mongoDb, driver });
    try { await s.init(); log('[web] Base MongoDB connectée.'); } catch (e) { log(`[web] ⚠️ MongoDB injoignable pour l'instant (${redact(e?.message || e, [cfg.mongoUri])}). Nouvel essai automatique.`); }
    return s;
  }
  const s = new FileStore({ secret: cfg.secret, dir: path.join(cfg.dataDir, 'store') });
  await s.init();
  log('[web] Stockage local (aucun MONGODB_URI) : les sessions ne survivront pas à un redémarrage sans disque durable.');
  return s;
}
