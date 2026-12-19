// ============================================================
//  Configuration du site (tout se règle par variables d'environnement)
// ============================================================
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { CREATOR } from '../lib/integrity.js';

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

const int = (v, d, min = 0) => { const n = Number.parseInt(v, 10); return Number.isFinite(n) && n >= min ? n : d; };
const flag = (v, d) => (v === undefined || String(v).trim() === '' ? d : /^(1|true|oui|yes|on)$/i.test(String(v).trim()));
const list = (s) => String(s || '').split(',').map((x) => x.trim()).filter(Boolean);

// Hors hébergement (essai en local) : un secret aléatoire est gardé dans web-data/.secret
function localSecret(dataDir) {
  const file = path.join(dataDir, '.secret');
  try { const s = fs.readFileSync(file, 'utf8').trim(); if (s.length >= 32) return s; } catch {}
  const s = crypto.randomBytes(32).toString('hex');
  try { fs.mkdirSync(dataDir, { recursive: true }); fs.writeFileSync(file, s, { mode: 0o600 }); } catch {}
  return s;
}

export function loadConfig(env = process.env, over = {}) {
  let version = '0.0.0';
  try { version = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8')).version || version; } catch {}
  const dataDir = path.resolve(env.WEB_DATA_DIR || path.join(ROOT, 'web-data'));
  const publicUrl = String(env.PUBLIC_URL || env.RENDER_EXTERNAL_URL || '').replace(/\/+$/, '');
  const mongoUri = String(env.MONGODB_URI || '').trim();
  let secret = String(env.SESSION_SECRET || '').trim();
  if (secret && secret.length < 16) throw new Error('SESSION_SECRET est trop court (16 caractères minimum).');
  if (!secret) {
    if (mongoUri) throw new Error('SESSION_SECRET manquant : sans lui, les sessions sauvegardées ne pourraient plus être relues après un redémarrage.');
    secret = localSecret(dataDir);
  }
  const maxSessions = int(env.MAX_SESSIONS, 2, 1);
  const cfg = {
    root: ROOT,
    version,
    botName: env.BOT_NAME || 'Spider le Clown',
    port: int(env.PORT, 3000, 0),
    host: env.HOST || '0.0.0.0',
    publicDir: path.join(ROOT, 'web', 'public'),
    dataDir,
    botScript: path.join(ROOT, 'index.js'),
    ownerName: env.OWNER_NAME || 'YOANN',
    ownerNumber: String(env.OWNER_NUMBER || CREATOR.number).replace(/\D/g, ''),
    adminPassword: String(env.ADMIN_PASSWORD || ''),
    accessCode: String(env.ACCESS_CODE || '').trim(),
    secret,
    publicUrl,
    mongoUri,
    mongoDb: env.MONGODB_DB || 'spider',
    maxSessions,
    keepAlive: flag(env.KEEP_ALIVE, !!publicUrl),
    keepAliveEveryMs: 10 * 60 * 1000,
    // Robots enfants (un par numéro lié) : réglages « petite machine » (Render gratuit = 512 Mo pour tout)
    childMaxRssMB: int(env.CHILD_MAX_RSS_MB, 190, 64),
    childHeapMB: int(env.CHILD_HEAP_MB, 160, 64),
    childEnvPass: list(env.CHILD_ENV_PASS),
    pendingTtlMs: 4 * 60 * 1000,
    syncIntervalMs: int(env.SYNC_INTERVAL_MS, 10000, 50),
    restoreStaggerMs: 6000,
    restartBaseMs: 2000,
    maxCrashes: 8,
    stopGraceMs: 8000,
    logoutWaitMs: 4000,
    logChild: flag(env.LOG_CHILD, true),
    limits: { api: 300, connectPerIp: 5, connectGlobal: 20, perNumber: 3, loginPerIp: 6, loginGlobal: 40 },
  };
  return Object.assign(cfg, over, { limits: { ...cfg.limits, ...(over.limits || {}) } });
}

export const adminEnabled = (cfg) => cfg.adminPassword.length >= 8;
