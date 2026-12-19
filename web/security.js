// ============================================================
//  Sécurité du site : jetons signés, cookies, limiteur de débit, masquage des numéros
// ============================================================
import crypto from 'node:crypto';

export class HttpError extends Error {
  constructor(status, error, message, extra = {}) {
    super(message);
    this.status = status;
    this.error = error;
    this.extra = extra;
  }
}

// Clé dérivée du secret (une par usage : cookies, chiffrement des sessions, bannissements…)
const keyCache = new Map();
export function deriveKey(secret, label) {
  const id = `${label}\u0000${secret}`;
  let k = keyCache.get(id);
  if (!k) {
    k = Buffer.from(crypto.hkdfSync('sha256', String(secret), 'spider-web-salt-v1', String(label), 32));
    if (keyCache.size > 50) keyCache.clear();
    keyCache.set(id, k);
  }
  return k;
}

// ---------- Jetons signés (cookies) ----------
export function makeToken(secret, ctx, data, ttlMs) {
  const body = Buffer.from(JSON.stringify({ d: data, e: Date.now() + ttlMs })).toString('base64url');
  const sig = crypto.createHmac('sha256', deriveKey(secret, `token:${ctx}`)).update(body).digest('base64url');
  return `${body}.${sig}`;
}

export function readToken(secret, ctx, token) {
  if (typeof token !== 'string' || token.length > 600) return null;
  const i = token.indexOf('.');
  if (i < 1) return null;
  const body = token.slice(0, i);
  const good = crypto.createHmac('sha256', deriveKey(secret, `token:${ctx}`)).update(body).digest();
  let given;
  try { given = Buffer.from(token.slice(i + 1), 'base64url'); } catch { return null; }
  if (given.length !== good.length || !crypto.timingSafeEqual(given, good)) return null;
  try {
    const p = JSON.parse(Buffer.from(body, 'base64url').toString('utf8'));
    return p && p.e > Date.now() ? p.d : null;
  } catch { return null; }
}

export function parseCookies(header) {
  const out = {};
  for (const part of String(header || '').split(';')) {
    const i = part.indexOf('=');
    if (i < 1) continue;
    const k = part.slice(0, i).trim();
    if (k in out) continue;
    const raw = part.slice(i + 1).trim();
    try { out[k] = decodeURIComponent(raw); } catch { out[k] = raw; }
  }
  return out;
}

export function cookie(name, value, { maxAgeSec, secure } = {}) {
  let s = `${name}=${encodeURIComponent(value)}; Path=/; HttpOnly; SameSite=Strict`;
  if (maxAgeSec !== undefined) s += `; Max-Age=${maxAgeSec}`;
  if (secure) s += '; Secure';
  return s;
}
export const clearCookie = (name, secure) => cookie(name, '', { maxAgeSec: 0, secure });

// Comparaison en temps constant (mots de passe, codes d'accès)
export function safeEqual(a, b) {
  const ha = crypto.createHash('sha256').update(String(a)).digest();
  const hb = crypto.createHash('sha256').update(String(b)).digest();
  return crypto.timingSafeEqual(ha, hb);
}

// ---------- Limiteur de débit (fenêtre glissante, en mémoire) ----------
export class RateLimiter {
  constructor() {
    this.hits = new Map();
    this.timer = setInterval(() => this.sweep(), 60000);
    this.timer.unref?.();
  }
  take(key, limit, windowMs, now = Date.now()) {
    const arr = (this.hits.get(key) || []).filter((t) => now - t < windowMs);
    if (arr.length >= limit) {
      this.hits.set(key, arr);
      return { ok: false, retryAfterSec: Math.max(1, Math.ceil((windowMs - (now - arr[0])) / 1000)) };
    }
    arr.push(now);
    this.hits.set(key, arr);
    return { ok: true, retryAfterSec: 0 };
  }
  sweep(now = Date.now(), maxAge = 25 * 3600 * 1000) {
    for (const [k, arr] of this.hits) if (!arr.length || now - arr[arr.length - 1] > maxAge) this.hits.delete(k);
  }
  stop() { clearInterval(this.timer); }
}

// ---------- Numéros ----------
export const normalizeNumber = (v) => String(v ?? '').replace(/\D/g, '');
export const validNumber = (n) => /^[1-9]\d{7,14}$/.test(n);

const TWO = new Set(['20', '27', '30', '31', '32', '33', '34', '36', '39', '40', '41', '43', '44', '45', '46', '47', '48', '49', '51', '52', '53', '54', '55', '56', '57', '58', '60', '61', '62', '63', '64', '65', '66', '81', '82', '84', '86', '90', '91', '92', '93', '94', '95', '98']);
// « +228 •• •• •• 56 » : indicatif + 2 derniers chiffres (jamais le numéro entier côté site)
export function maskNumber(n) {
  const s = normalizeNumber(n);
  if (!s) return '—';
  const cc = s[0] === '1' || s[0] === '7' ? 1 : TWO.has(s.slice(0, 2)) ? 2 : 3;
  return `+${s.slice(0, cc)} •• •• •• ${s.slice(cc).slice(-2)}`;
}

// ---------- Client ----------
export function clientIp(req) {
  const h = req.headers;
  const ip = h['cf-connecting-ip'] || h['true-client-ip'] || String(h['x-forwarded-for'] || '').split(',')[0].trim() || req.socket?.remoteAddress || '0.0.0.0';
  return String(ip).replace(/^::ffff:/, '').slice(0, 64);
}

// ---------- Journaux : jamais de numéro, de code de jumelage ni de secret en clair ----------
export function redact(text, secrets = []) {
  let s = String(text ?? '');
  for (const x of secrets) if (x && String(x).length >= 6) s = s.split(String(x)).join('•••');
  s = s.replace(/mongodb(\+srv)?:\/\/[^\s"']+/gi, 'mongodb://•••');
  s = s.replace(/Code de jumelage\s*:\s*\S+/gi, 'Code de jumelage : ••••');
  s = s.replace(/\d{7,15}/g, (m) => `•••${m.slice(-2)}`);
  return s;
}
