// ============================================================
//  Gestionnaire de sessions : un processus Spider (index.js) par numéro lié,
//  supervisé, relancé en cas de plantage et sauvegardé (chiffré) dans la base.
// ============================================================
import { fork as nodeFork } from 'node:child_process';
import crypto from 'node:crypto';
import fsp from 'node:fs/promises';
import path from 'node:path';
import { HttpError, deriveKey, maskNumber, normalizeNumber, redact } from './security.js';
import { MAX_FILE_BYTES, NAME_RE } from './store.js';

export const ID_RE = /^[a-f0-9]{12}$/;
const PENDING = new Set(['starting', 'code', 'qr']);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const sigOf = (st) => `${st.size}:${Math.floor(st.mtimeMs)}`;
const skipName = (n) => n.startsWith('.') || /\.tmp-\d+-\d+$/.test(n) || n.includes('.restore-') || n === '_corrompus';
const newId = () => crypto.randomBytes(6).toString('hex');

async function writeAtomic(file, data) {
  await fsp.mkdir(path.dirname(file), { recursive: true });
  const tmp = `${file}.restore-${process.pid}`;
  await fsp.writeFile(tmp, data, { mode: 0o600 });
  await fsp.rename(tmp, file);
}

function pipeLines(stream, cb) {
  if (!stream) return;
  let buf = '';
  stream.setEncoding('utf8');
  stream.on('data', (d) => {
    buf += d;
    let i;
    while ((i = buf.indexOf('\n')) >= 0) { const line = buf.slice(0, i).trim(); buf = buf.slice(i + 1); if (line) cb(line); }
    if (buf.length > 4000) buf = buf.slice(-1000);
  });
}

export class SessionManager {
  constructor({ cfg, store, qrToDataUrl, log = () => {}, fork = nodeFork, envSource = process.env }) {
    this.cfg = cfg; this.store = store; this.qr = qrToDataUrl; this.log = log; this.fork = fork; this.envSource = envSource;
    this.sessions = new Map();
    this.bans = new Map();
    this.pendingDeletes = new Set();
    this.timers = [];
    this.startedAt = Date.now();
    this.closing = false;
    this.restoreState = { done: false, restored: 0, failed: 0, lastError: '' };
  }

  // ---------- Règles de capacité ----------
  botInfo() { return { name: this.cfg.botName, version: this.cfg.version }; }
  banHash(number) { return crypto.createHmac('sha256', deriveKey(this.cfg.secret, 'ban')).update(String(number)).digest('hex').slice(0, 32); }
  isBanned(number) { return !!number && this.bans.has(this.banHash(number)); }
  isOwnerNumber(n) { return !!n && n === this.cfg.ownerNumber; }
  counts(s) { return PENDING.has(s.state) || s.state === 'linked' || (s.state === 'stopped' && !s.forgetAt); }
  active() { return [...this.sessions.values()].filter((s) => this.counts(s)); }
  byNumber(number, exceptId) { for (const s of this.sessions.values()) if (s.id !== exceptId && s.number === number && this.counts(s)) return s; return null; }
  // Un créneau est réservé au propriétaire quand MAX_SESSIONS ≥ 2
  visitorCap() { return this.cfg.maxSessions >= 2 ? this.cfg.maxSessions - 1 : 1; }
  visitorCount() { return this.active().filter((s) => !s.isOwner).length; }
  isFull() { return this.visitorCount() >= this.visitorCap(); }
  publicCounts() { return { connected: this.active().filter((s) => s.state === 'linked').length, capacity: this.cfg.maxSessions, full: this.isFull() }; }
  ensureSlot(number) {
    const owner = this.isOwnerNumber(number);
    if (this.active().length >= this.cfg.maxSessions || (!owner && this.isFull())) throw new HttpError(503, 'full', 'Le bot est complet pour le moment. Réessaie plus tard.');
  }

  create({ id = newId(), method, number = null, linkedAt = 0, restored = false }) {
    const dir = path.join(this.cfg.dataDir, 'sessions', id);
    const s = {
      id, method, number, numberMasked: number ? maskNumber(number) : '',
      state: restored ? 'linked' : 'starting', status: 'connecting',
      createdAt: Date.now(), linkedAt, expiresAt: restored ? 0 : Date.now() + this.cfg.pendingTtlMs,
      code: '', codeAt: 0, qrData: '', qrAt: 0, message: '',
      child: null, stopping: false, dropping: false, restarts: 0, crashTimes: [], restartTimer: null, forgetAt: 0,
      persisted: restored, stats: { online: false, openedAt: 0, messages: 0, commands: 0, lastActivity: 0, rssMB: 0 },
      dir, authDir: path.join(dir, 'auth'), dbFile: path.join(dir, 'db.json'),
      syncIndex: new Map(), syncing: false, lastSyncAt: 0, syncError: '',
      isOwner: this.isOwnerNumber(number), spawnedAt: 0, logCount: 0, logWindow: 0,
    };
    this.sessions.set(id, s);
    return s;
  }

  // ---------- Démarrage d'une connexion (code ou QR) ----------
  async start({ method, number = null, sid = null }) {
    const prev = sid && this.sessions.get(sid);
    if (prev && prev.state === 'linked') throw new HttpError(409, 'already_linked', 'Tu as déjà un bot connecté. Ouvre ton tableau de bord (ou déconnecte-le) avant d’en lier un autre.');
    if (prev && PENDING.has(prev.state)) await this.drop(prev, { state: 'stopped' });
    if (prev && !this.counts(prev)) this.sessions.delete(prev.id);
    if (number) {
      if (this.isBanned(number)) throw new HttpError(403, 'banned', 'Ce numéro n’est pas autorisé sur ce site.');
      const dup = this.byNumber(number);
      if (dup) {
        throw new HttpError(409, 'already_linked', PENDING.has(dup.state)
          ? 'Une connexion est déjà en cours pour ce numéro. Réessaie dans quelques minutes.'
          : 'Ce numéro est déjà connecté au bot. Si c’est le tien : ouvre ton tableau de bord depuis le navigateur où tu t’es connecté, ou retire l’appareil dans WhatsApp ▸ Appareils connectés, puis réessaie.');
      }
    }
    this.ensureSlot(number);
    const s = this.create({ method, number });
    await this.spawn(s);
    return s;
  }
  startPairing(o) { return this.start({ ...o, method: 'pairing' }); }
  startQr(o) { return this.start({ ...o, method: 'qr', number: null }); }

  // ---------- Processus enfant ----------
  childEnv(s) {
    const src = this.envSource, e = {};
    for (const k of ['RELAY_TOKEN', 'RELAY_URL', 'YTDLP_PROXY']) if (src[k]) e[k] = src[k];
    for (const k of ['PATH', 'HOME', 'TZ', 'LANG', 'LC_ALL', 'NODE_ENV', 'YTDLP_PATH', 'TMPDIR', ...this.cfg.childEnvPass]) if (src[k] !== undefined) e[k] = src[k];
    const waiting = s.state !== 'linked' && s.method === 'pairing' && s.number;
    return {
      ...e,
      // Le propriétaire de CE robot = la personne liée (jamais le propriétaire du site, jamais de secret du site)
      OWNERS: s.number || '0',
      PAIRING_NUMBER: waiting ? s.number : '',
      SESSION_DIR: s.authDir, DATA_FILE: s.dbFile, LOG_DIR: path.join(s.dir, 'logs'), MSGSTORE_FILE: path.join(s.dir, 'msgstore.json'),
      ENV_FILE: '/dev/null', LOG_LEVEL: 'warn',
      LOW_MEMORY: '1', HEAVY_JOBS: '1', FFMPEG_THREADS: '1', MAX_RSS_MB: String(this.cfg.childMaxRssMB),
      NODE_OPTIONS: `--max-old-space-size=${this.cfg.childHeapMB}`,
    };
  }

  async spawn(s) {
    if (this.closing || s.child) return;
    s.stopping = false;
    try {
      await fsp.mkdir(s.authDir, { recursive: true });
      await fsp.rm(path.join(s.dir, '.stop'), { force: true });
      const child = this.fork(this.cfg.botScript, [], { env: { ...this.childEnv(s), ...Object.fromEntries(['RELAY_TOKEN', 'RELAY_URL', 'YTDLP_PROXY'].filter((k) => this.envSource[k]).map((k) => [k, this.envSource[k]])) /* RELAY_FORCE */ }, cwd: this.cfg.root, stdio: ['ignore', 'pipe', 'pipe', 'ipc'] });
      s.child = child; s.spawnedAt = Date.now(); s.status = 'connecting';
      pipeLines(child.stdout, (l) => this.botLog(s, l));
      pipeLines(child.stderr, (l) => this.botLog(s, l));
      child.on('message', (m) => { this.onIpc(s, child, m).catch((e) => this.log(`[web] ${redact(e?.message)}`)); });
      child.on('error', (e) => this.log(`[bot ${s.id}] erreur de processus : ${redact(e?.message)}`));
      child.on('exit', (code, sig) => this.onExit(s, child, code, sig));
    } catch (e) {
      this.log(`[web] démarrage du robot ${s.id} impossible : ${redact(e?.message)}`);
      if (PENDING.has(s.state)) this.failSoon(s, 'Impossible de démarrer le robot. Réessaie dans un instant.');
    }
  }

  botLog(s, line) {
    if (!this.cfg.logChild) return;
    const now = Date.now();
    if (now - s.logWindow > 60000) { s.logWindow = now; s.logCount = 0; }
    if (++s.logCount <= 80) this.log(`[bot ${s.id}] ${redact(line)}`);
  }

  stopChild(child, logout = false) {
    return new Promise((resolve) => {
      if (!child || child.exitCode !== null || child.signalCode) return resolve();
      let t1, t2;
      const done = () => { clearTimeout(t1); clearTimeout(t2); resolve(); };
      child.once('exit', done);
      t1 = setTimeout(() => { try { child.kill('SIGKILL'); } catch {} t2 = setTimeout(done, 1500); }, this.cfg.stopGraceMs);
      if (logout && child.connected) {
        try { child.send({ type: 'logout' }); } catch {}
        const t = setTimeout(() => { try { child.kill('SIGTERM'); } catch {} }, this.cfg.logoutWaitMs);
        t.unref?.();
      } else { try { child.kill('SIGTERM'); } catch {} }
    });
  }

  async onIpc(s, child, m) {
    if (s.child !== child || !m || typeof m !== 'object') return;
    switch (m.type) {
      case 'pairing-code': {
        if (s.state === 'linked') return this.lost(s, 'Ta session WhatsApp n’est plus valide : reconnecte-toi depuis le site.');
        if (s.state === 'starting' || s.state === 'code') {
          const raw = String(m.code || '').replace(/[^A-Za-z0-9]/g, '').toUpperCase();
          s.code = raw.length === 8 ? `${raw.slice(0, 4)}-${raw.slice(4)}` : raw;
          s.codeAt = Date.now(); s.state = 'code';
        }
        return undefined;
      }
      case 'pairing-error':
        if (PENDING.has(s.state)) this.failSoon(s, 'WhatsApp n’a pas pu générer de code pour ce numéro. Vérifie l’indicatif et le numéro (sans 0 devant), puis réessaie dans quelques minutes.');
        return undefined;
      case 'qr': {
        if (s.state === 'linked') return this.lost(s, 'Ta session WhatsApp n’est plus valide : reconnecte-toi depuis le site.');
        if (s.method !== 'qr' || !PENDING.has(s.state)) return undefined;
        try {
          const data = await this.qr(String(m.qr));
          if (s.child === child && PENDING.has(s.state)) { s.qrData = data; s.qrAt = Date.now(); s.state = 'qr'; }
        } catch (e) {
          this.log(`[web] QR illisible : ${redact(e?.message)}`);
          this.failSoon(s, 'Impossible de dessiner le QR code. Utilise plutôt le code de jumelage.');
        }
        return undefined;
      }
      case 'open': return this.onOpen(s, m);
      case 'stats':
        s.stats = { online: !!m.online, openedAt: Number(m.openedAt) || 0, messages: Number(m.messages) || 0, commands: Number(m.commands) || 0, lastActivity: Number(m.lastActivity) || 0, rssMB: Number(m.rssMB) || 0 };
        if (s.state === 'linked') s.status = s.stats.online ? 'online' : 'connecting';
        return undefined;
      case 'logged-out': return this.lost(s, 'Cet appareil a été retiré depuis WhatsApp : le bot est déconnecté. Reconnecte-toi depuis le site pour le réactiver.');
      case 'replaced':
        s.status = 'offline';
        this.log(`[web] session ${s.id} remplacée par une autre connexion (même compte lié ailleurs ?)`);
        return undefined;
      default: return undefined;
    }
  }

  async onOpen(s, m) {
    const jidNum = normalizeNumber(String(m.jid || '').split('@')[0].split(':')[0]);
    if (!s.number && jidNum) {
      if (this.isBanned(jidNum)) return this.drop(s, { logout: true, state: 'error', message: 'Ce numéro n’est pas autorisé sur ce site.' });
      if (this.byNumber(jidNum, s.id)) return this.drop(s, { logout: true, state: 'error', message: 'Ce numéro est déjà connecté au bot sur ce site.' });
      s.number = jidNum; s.numberMasked = maskNumber(jidNum); s.isOwner = this.isOwnerNumber(jidNum);
    }
    const first = s.state !== 'linked';
    s.state = 'linked'; s.status = 'online'; s.expiresAt = 0; s.code = ''; s.qrData = ''; s.message = '';
    if (!s.linkedAt) s.linkedAt = Date.now();
    s.stats.online = true;
    if (first || !s.persisted) await this.persist(s);
    return undefined;
  }

  onExit(s, child, code, sig) {
    if (s.child !== child) return;
    s.child = null; s.status = 'offline'; s.stats.online = false;
    if (s.stopping || this.closing) return;
    if (PENDING.has(s.state)) { this.failSoon(s, 'Le robot s’est arrêté pendant la connexion. Réessaie.'); return; }
    if (s.state !== 'linked') return;
    const now = Date.now();
    s.crashTimes = s.crashTimes.filter((t) => now - t < 30 * 60000);
    s.crashTimes.push(now); s.restarts++;
    if (s.crashTimes.length > this.cfg.maxCrashes) {
      s.state = 'stopped'; s.message = 'Le robot s’est arrêté trop souvent : il est en pause. Le propriétaire du site peut le relancer.';
      return;
    }
    const delay = Math.min(60000, this.cfg.restartBaseMs * 2 ** Math.min(s.crashTimes.length - 1, 5));
    this.log(`[web] session ${s.id} arrêtée (${code ?? sig}) : relance dans ${Math.round(delay / 1000)} s`);
    s.restartTimer = setTimeout(() => { s.restartTimer = null; if (!s.stopping && !this.closing && s.state === 'linked') this.spawn(s); }, delay);
    s.restartTimer.unref?.();
  }

  failSoon(s, message) { this.drop(s, { state: 'error', message }).catch(() => {}); }
  lost(s, message) { return this.drop(s, { state: 'error', message }); }

  // Arrête le robot, efface ses fichiers locaux ET sa sauvegarde ; garde une trace 10 min pour afficher le message
  async drop(s, { logout = false, state = 'stopped', message = '', keepMs = 10 * 60000 } = {}) {
    if (s.dropping) return;
    s.dropping = true; s.stopping = true;
    clearTimeout(s.restartTimer);
    s.state = state; s.status = 'offline'; s.message = message; s.code = ''; s.qrData = ''; s.expiresAt = 0; s.stats.online = false;
    const child = s.child; s.child = null;
    await this.stopChild(child, logout);
    await fsp.rm(s.dir, { recursive: true, force: true }).catch(() => {});
    try { await this.store.deleteSession(s.id); } catch (e) { this.pendingDeletes.add(s.id); this.log(`[web] suppression en base impossible (${s.id}) : ${redact(e?.message)}`); }
    s.persisted = false; s.syncIndex.clear();
    s.forgetAt = Date.now() + keepMs;
    if (!keepMs) this.sessions.delete(s.id);
  }

  // ---------- Vues pour l'API ----------
  async cancel(sid) {
    const s = sid && this.sessions.get(sid);
    if (!s) return false;
    if (PENDING.has(s.state)) { await this.drop(s, { state: 'stopped', keepMs: 0 }); return true; }
    if (!this.counts(s)) { this.sessions.delete(s.id); return true; }
    return false;
  }

  connectView(sid) {
    const s = sid && this.sessions.get(sid);
    if (!s) return { ok: true, state: 'none' };
    const state = s.state === 'stopped' ? (s.forgetAt ? 'error' : 'linked') : s.state;
    const v = { ok: true, state, method: s.method, now: Date.now(), elapsedSec: Math.floor((Date.now() - s.createdAt) / 1000) };
    if (s.numberMasked) v.numberMasked = s.numberMasked;
    if (state === 'code') { v.code = s.code; v.codeAt = s.codeAt; }
    if (state === 'qr') { v.qr = s.qrData; v.qrAt = s.qrAt; v.qrTtlSec = 20; }
    if (PENDING.has(state)) v.expiresAt = s.expiresAt;
    if (s.message) v.message = s.message;
    return v;
  }

  meView(sid) {
    const s = sid && this.sessions.get(sid);
    if (!s || !(s.state === 'linked' || (s.state === 'stopped' && !s.forgetAt))) return null;
    const online = s.status === 'online';
    return {
      ok: true, owner: !!s.isOwner, bot: this.botInfo(), numberMasked: s.numberMasked, method: s.method, status: s.status,
      uptimeSec: online && s.stats.openedAt ? Math.floor((Date.now() - s.stats.openedAt) / 1000) : null,
      messages: s.stats.messages, commands: s.stats.commands, lastActivity: s.stats.lastActivity || null, linkedAt: s.linkedAt,
      message: s.message || undefined,
      server: { ok: true, uptimeSec: Math.floor((Date.now() - this.startedAt) / 1000), sessions: { connected: this.publicCounts().connected, capacity: this.cfg.maxSessions } },
    };
  }

  async disconnect(sid) {
    const s = sid && this.sessions.get(sid);
    if (!s) return;
    await this.drop(s, { logout: true, state: 'stopped', message: 'Déconnecté.', keepMs: 0 });
  }

  // ---------- Administration ----------
  overview() {
    const now = Date.now();
    const sessions = this.active().map((s) => ({
      id: s.id, numberMasked: s.numberMasked || '—', method: s.method, state: s.state, status: s.status, linkedAt: s.linkedAt || null,
      uptimeSec: s.status === 'online' && s.stats.openedAt ? Math.floor((now - s.stats.openedAt) / 1000) : null,
      messages: s.stats.messages, commands: s.stats.commands, lastActivity: s.stats.lastActivity || null, restarts: s.restarts, isOwner: !!s.isOwner,
    }));
    const banList = [...this.bans.values()].map((b) => ({ id: b.hash, numberMasked: b.masked, at: b.at }));
    return { sessions, bans: banList.map((b) => b.numberMasked), banList };
  }
  getOrFail(id) {
    const s = this.sessions.get(id);
    if (!s || !this.counts(s)) throw new HttpError(404, 'not_found', 'Session introuvable.');
    return s;
  }
  async adminDisconnect(id) { const s = this.getOrFail(id); await this.drop(s, { logout: true, state: 'stopped', message: 'Déconnecté par l’administrateur.', keepMs: 0 }); }
  async restart(id) {
    const s = this.getOrFail(id);
    if (!(s.state === 'linked' || s.state === 'stopped')) throw new HttpError(409, 'bad_state', 'Cette connexion n’est pas encore liée.');
    clearTimeout(s.restartTimer);
    s.stopping = true;
    const c = s.child; s.child = null;
    await this.stopChild(c);
    s.state = 'linked'; s.message = ''; s.crashTimes = []; s.forgetAt = 0;
    await this.spawn(s);
  }
  async ban(id) {
    const s = this.getOrFail(id);
    if (!s.number) throw new HttpError(409, 'no_number', 'Le numéro de cette connexion n’est pas encore connu.');
    if (this.isOwnerNumber(s.number)) throw new HttpError(409, 'owner', 'Impossible de bannir le propriétaire.');
    const entry = { hash: this.banHash(s.number), masked: maskNumber(s.number), at: Date.now() };
    this.bans.set(entry.hash, entry);
    try { await this.store.addBan(entry); } catch (e) { this.log(`[web] bannissement non sauvegardé : ${redact(e?.message)}`); }
    await this.drop(s, { logout: true, state: 'stopped', message: 'Accès retiré par l’administrateur.', keepMs: 0 });
  }
  async unban(masked) {
    let n = 0;
    for (const [hash, b] of [...this.bans]) {
      if (b.masked !== masked && hash !== masked) continue;
      this.bans.delete(hash); n++;
      try { await this.store.removeBan(hash); } catch (e) { this.log(`[web] débannissement non sauvegardé : ${redact(e?.message)}`); }
    }
    if (!n) throw new HttpError(404, 'not_found', 'Ce numéro n’est pas dans la liste des bannis.');
  }

  // ---------- Sauvegarde / restauration ----------
  async persist(s) {
    try {
      await this.store.putSession(s.id, { number: s.number, method: s.method, linkedAt: s.linkedAt, createdAt: s.createdAt });
      s.persisted = true;
      await this.syncSession(s, { force: true });
    } catch (e) { s.persisted = false; this.log(`[web] sauvegarde de la session ${s.id} impossible : ${redact(e?.message)}`); }
  }

  async syncSession(s, { force = false } = {}) {
    if (s.syncing) return;
    if (!force && (this.closing || s.state !== 'linked')) return;
    s.syncing = true;
    try {
      const cur = new Map();
      let names = [];
      try { names = await fsp.readdir(s.authDir); } catch {}
      for (const n of names) {
        if (skipName(n)) continue;
        const key = `auth/${n}`;
        if (!NAME_RE.test(key)) continue;
        const st = await fsp.stat(path.join(s.authDir, n)).catch(() => null);
        if (st?.isFile()) cur.set(key, { file: path.join(s.authDir, n), sig: sigOf(st), size: st.size });
      }
      const dst = await fsp.stat(s.dbFile).catch(() => null);
      if (dst?.isFile()) cur.set('db.json', { file: s.dbFile, sig: sigOf(dst), size: dst.size });
      for (const [name, f] of cur) {
        if (s.syncIndex.get(name) === f.sig || f.size > MAX_FILE_BYTES) continue;
        const buf = await fsp.readFile(f.file).catch(() => null);
        if (!buf) continue;
        await this.store.putFile(s.id, name, buf);
        s.syncIndex.set(name, f.sig);
      }
      for (const name of [...s.syncIndex.keys()]) {
        if (!cur.has(name)) { await this.store.deleteFile(s.id, name); s.syncIndex.delete(name); }
      }
      s.lastSyncAt = Date.now(); s.syncError = '';
    } catch (e) { s.syncError = redact(e?.message || e).slice(0, 200); } finally { s.syncing = false; }
  }

  async restoreOne({ id, meta }) {
    if (!ID_RE.test(id) || !meta?.number) throw new Error('métadonnées invalides');
    const files = await this.store.listFiles(id);
    const s = this.create({ id, method: meta.method || 'pairing', number: meta.number, linkedAt: meta.linkedAt || Date.now(), restored: true });
    s.createdAt = meta.createdAt || s.linkedAt;
    await fsp.mkdir(s.authDir, { recursive: true });
    let creds = false;
    for (const f of files) {
      if (f.error || !NAME_RE.test(f.name)) continue;
      const target = f.name === 'db.json' ? s.dbFile : path.join(s.authDir, f.name.slice(5));
      await writeAtomic(target, f.data);
      s.syncIndex.set(f.name, sigOf(await fsp.stat(target)));
      if (f.name === 'auth/creds.json') creds = true;
    }
    if (!creds) {
      this.sessions.delete(id);
      await fsp.rm(s.dir, { recursive: true, force: true }).catch(() => {});
      throw new Error('creds.json absent ou illisible (SESSION_SECRET changé ?)');
    }
    await this.spawn(s);
  }

  async restoreAll() {
    if (this.closing || this.restoring) return;
    this.restoring = true;
    try {
      if (!this.bansLoaded) { for (const b of await this.store.listBans()) this.bans.set(b.hash, b); this.bansLoaded = true; }
      const list = await this.store.listSessions();
      this.restoreState.lastError = '';
      for (const it of list) {
        if (this.closing) break;
        if (it.error) { this.restoreState.failed++; this.log(`[web] session ${it.id} illisible (clé de chiffrement différente ?) : ignorée, non supprimée.`); continue; }
        if (this.sessions.has(it.id)) continue;
        try { await this.restoreOne(it); this.restoreState.restored++; } catch (e) { this.restoreState.failed++; this.log(`[web] restauration de ${it.id} impossible : ${redact(e?.message)}`); }
        await sleep(this.cfg.restoreStaggerMs);
      }
      this.restoreState.done = true;
      this.log(`[web] restauration terminée : ${this.restoreState.restored} session(s) relancée(s).`);
    } catch (e) {
      this.restoreState.lastError = redact(e?.message || e).slice(0, 200);
      this.log(`[web] restauration impossible pour l’instant : ${this.restoreState.lastError} (nouvel essai dans 30 s)`);
      const t = setTimeout(() => { this.restoring = false; this.restoreAll(); }, 30000);
      t.unref?.(); this.timers.push(t);
      return;
    }
    this.restoring = false;
  }

  startLoops() {
    const every = (ms, fn) => { const t = setInterval(() => fn().catch((e) => this.log(`[web] ${redact(e?.message || e)}`)), ms); t.unref?.(); this.timers.push(t); };
    every(this.cfg.syncIntervalMs, async () => {
      for (const id of [...this.pendingDeletes]) { try { await this.store.deleteSession(id); this.pendingDeletes.delete(id); } catch { break; } }
      for (const s of [...this.sessions.values()]) {
        if (s.state !== 'linked') continue;
        if (!s.persisted) await this.persist(s); else await this.syncSession(s);
      }
    });
    every(5000, async () => {
      const now = Date.now();
      for (const s of [...this.sessions.values()]) {
        if (PENDING.has(s.state) && s.expiresAt && now > s.expiresAt) await this.drop(s, { state: 'expired', message: 'Le délai est dépassé : recommence pour obtenir un nouveau code.' });
        else if (s.forgetAt && now > s.forgetAt) this.sessions.delete(s.id);
        else if (s.state === 'linked' && s.crashTimes.length && s.status === 'online' && now - s.spawnedAt > 5 * 60000) { s.crashTimes = []; s.restarts = 0; }
      }
    });
  }

  // Arrêt propre : on laisse les robots écrire leur état, puis on sauvegarde une dernière fois
  async shutdown() {
    this.closing = true;
    for (const t of this.timers) clearInterval(t);
    const all = [...this.sessions.values()];
    for (const s of all) clearTimeout(s.restartTimer);
    await Promise.all(all.map((s) => { s.stopping = true; const c = s.child; s.child = null; return this.stopChild(c); }));
    for (const s of all) {
      const t0 = Date.now();
      while (s.syncing && Date.now() - t0 < 5000) await sleep(50);
      if (s.state === 'linked' && s.persisted) await this.syncSession(s, { force: true });
    }
  }
}
