// ============================================================
//  Dossier de session WhatsApp : écritures atomiques, réparation, verrou
// ============================================================
//  Pourquoi ce fichier existe : Baileys enregistre ses clés de chiffrement dans
//  des dizaines de petits fichiers JSON (session/…). Si le bot est tué pendant
//  qu'un de ces fichiers s'écrit (OOM sur Termux, redémarrage brutal d'un
//  conteneur…), le fichier reste tronqué : la clé est perdue, les messages
//  suivants ne se déchiffrent plus (« Bad MAC ») et WhatsApp affiche
//  « En attente de ce message ». Ici on :
//   1. rend chaque écriture atomique (écrit à côté puis renomme),
//   2. attend la fin des écritures avant de quitter,
//   3. répare au démarrage (fichiers tronqués, creds.json restauré depuis sa copie),
//   4. empêche deux processus d'utiliser la même session en même temps
//      (c'est LE moyen le plus sûr de se retrouver avec des messages en attente).
// ============================================================
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import fsp from 'node:fs/promises';
import { syncBuiltinESMExports } from 'node:module';
import { writeFileAtomicSync, backupJson, rmrf } from './fsx.js';

export const stats = { installed: false, atomicWrites: 0, pending: 0 };
const pending = new Set();
const roots = new Set();
let counter = 0;
let origWriteFile = null;

// Rend atomiques TOUTES les écritures de fichiers faites par fs/promises.writeFile dans `dir`
// (c'est ce que fait useMultiFileAuthState de Baileys). Les autres chemins ne sont pas touchés.
export function installAtomicWrites(dir) {
  roots.add(path.resolve(dir) + path.sep);
  if (stats.installed) return true;
  origWriteFile = fsp.writeFile;
  const orig = origWriteFile;
  fsp.writeFile = function writeFile(file, data, options) {
    const target = typeof file === 'string' ? path.resolve(file) : null;
    if (!target || /\.tmp-\d+-\d+$/.test(target) || ![...roots].some((r) => target.startsWith(r))) return orig.apply(this, arguments);
    const tmp = `${target}.tmp-${process.pid}-${++counter}`;
    const p = (async () => {
      try {
        await orig.call(fsp, tmp, data, options);
        await fsp.rename(tmp, target);
        stats.atomicWrites++;
      } catch (e) { try { await fsp.unlink(tmp); } catch {} throw e; }
    })();
    pending.add(p); stats.pending = pending.size;
    const done = () => { pending.delete(p); stats.pending = pending.size; };
    p.then(done, done);
    return p;
  };
  try { syncBuiltinESMExports(); } catch {}
  stats.installed = true;
  return true;
}

// Retire le correctif (tests)
export function uninstallAtomicWrites() {
  if (origWriteFile) { fsp.writeFile = origWriteFile; try { syncBuiltinESMExports(); } catch {} }
  origWriteFile = null; stats.installed = false; roots.clear();
}

// Attend que toutes les écritures en cours soient terminées (arrêt propre)
export async function flushWrites(timeoutMs = 5000) {
  const t0 = Date.now();
  while (pending.size && Date.now() - t0 < timeoutMs) {
    await Promise.race([Promise.allSettled([...pending]), new Promise((r) => setTimeout(r, 200))]);
  }
  return pending.size === 0;
}

const isJson = (p) => { try { JSON.parse(fs.readFileSync(p, 'utf8')); return true; } catch { return false; } };

// À lancer AVANT de charger la session : nettoie et répare ce qu'un arrêt brutal a pu abîmer.
export function repairSessionDir(dir) {
  const report = { tmpRemoved: 0, quarantined: [], credsRestored: false, credsState: 'ok' };
  fs.mkdirSync(dir, { recursive: true });
  let names = [];
  try { names = fs.readdirSync(dir); } catch {}
  for (const n of names) if (/\.tmp-\d+-\d+$/.test(n)) { rmrf(path.join(dir, n)); report.tmpRemoved++; }
  const bad = path.join(dir, '_corrompus');
  for (const n of names) {
    if (!n.endsWith('.json') || n === 'creds.json') continue;
    const p = path.join(dir, n);
    if (isJson(p)) continue;
    try { fs.mkdirSync(bad, { recursive: true }); fs.renameSync(p, path.join(bad, `${n}.${Date.now()}`)); report.quarantined.push(n); } catch {}
  }
  const creds = path.join(dir, 'creds.json');
  if (!fs.existsSync(creds)) {
    report.credsState = 'missing';
    if (isJson(creds + '.bak')) { try { writeFileAtomicSync(creds, fs.readFileSync(creds + '.bak', 'utf8')); report.credsRestored = true; report.credsState = 'restored'; } catch {} }
  } else if (!isJson(creds)) {
    report.credsState = 'corrupt';
    if (isJson(creds + '.bak')) {
      try { fs.renameSync(creds, path.join(dir, `creds.json.corrupt.${Date.now()}`)); writeFileAtomicSync(creds, fs.readFileSync(creds + '.bak', 'utf8')); report.credsRestored = true; report.credsState = 'restored'; } catch {}
    }
  }
  return report;
}

// Copie de secours de creds.json (au plus une fois par minute, seulement s'il est valide)
const backupState = {};
export function backupCreds(dir, { force = false } = {}) {
  return backupJson(path.join(dir, 'creds.json'), { minIntervalMs: force ? 0 : 60000, state: backupState });
}

// ---- Verrou : une session = un seul processus ----
const alive = (pid) => { try { process.kill(pid, 0); return true; } catch (e) { return e.code === 'EPERM'; } };
function looksLikeBot(pid) {
  try {
    const cmd = fs.readFileSync(`/proc/${pid}/cmdline`, 'utf8');
    return /node|index\.js|spider/i.test(cmd);
  } catch { return true; } // illisible → on suppose que oui (prudence)
}
export function lockInfo(dir) {
  try {
    const cur = JSON.parse(fs.readFileSync(path.join(dir, '.lock'), 'utf8'));
    if (cur.pid && cur.pid !== process.pid && cur.host === os.hostname() && alive(cur.pid) && looksLikeBot(cur.pid)) return cur;
  } catch {}
  return null;
}
export function acquireLock(dir) {
  fs.mkdirSync(dir, { recursive: true });
  const other = process.env.IGNORE_LOCK ? null : lockInfo(dir);
  if (other) return { ok: false, pid: other.pid, since: other.since };
  try { writeFileAtomicSync(path.join(dir, '.lock'), JSON.stringify({ pid: process.pid, host: os.hostname(), since: Date.now() })); } catch {}
  return { ok: true };
}
export function releaseLock(dir) {
  try {
    const f = path.join(dir, '.lock');
    const cur = JSON.parse(fs.readFileSync(f, 'utf8'));
    if (cur.pid === process.pid) fs.unlinkSync(f);
  } catch {}
}

// Identifiants présents sur le disque pour un type de clé : « session », « sender-key-memory »…
export function listKeyIds(dir, type) {
  try {
    return fs.readdirSync(dir).filter((n) => n.startsWith(type + '-') && n.endsWith('.json')).map((n) => n.slice(type.length + 1, -5));
  } catch { return []; }
}

// Numéro (chiffres) contenu dans un identifiant de session Signal : « 22872882664.0 », « 1234_1.0 », « 1234:5@lid »…
export const idUser = (id) => String(id).split(/[.:@_]/)[0].replace(/\D/g, '');
