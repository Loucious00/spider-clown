// ============================================================
//  Journaux : logs/bot.log (console du bot) et logs/baileys.log (avertissements/erreurs de Baileys)
//  + compteurs d'incidents de chiffrement, visibles avec .diagnostic et .logs
// ============================================================
//  Avant, le logger de Baileys était coupé (« silent ») : quand un message restait
//  « en attente », rien n'indiquait pourquoi. Maintenant tout avertissement utile
//  (Bad MAC, session introuvable, déchiffrement raté, limites WhatsApp…) est
//  enregistré, compté, et lisible depuis WhatsApp avec la commande .logs.
// ============================================================
import fs from 'node:fs';
import path from 'node:path';
import util from 'node:util';
import { Writable } from 'node:stream';

export const counters = { badMac: 0, noSession: 0, decryptFail: 0, preKey: 0, rateLimit: 0, restricted: 0, undecryptable: 0, sendFail: 0, since: Date.now() };
const PATTERNS = [
  [/bad mac/i, 'badMac'],
  [/no (matching )?sessions?( found)?|no session record/i, 'noSession'],
  [/failed to decrypt|decrypt(ion)? (failed|error)|could not decrypt/i, 'decryptFail'],
  [/invalid prekey|prekey (id )?(not found|error)|pre-key/i, 'preKey'],
  [/rate[- ]?(over)?limit|too many requests|\b429\b/i, 'rateLimit'],
  [/\b463\b|reachout|timelock|account (is )?restricted/i, 'restricted'],
];
const recent = [];
const MAX_BYTES = 2 * 1024 * 1024;
const LEVELS = { 10: 'TRACE', 20: 'DEBUG', 30: 'INFO', 40: 'WARN', 50: 'ERROR', 60: 'FATAL' };

let dir = null;
let queue = [];
let timer = null;
let hooked = false;

const ts = () => new Date().toISOString().replace('T', ' ').slice(0, 19);

function rotate(file) {
  try {
    const p = path.join(dir, file);
    if (fs.statSync(p).size < MAX_BYTES) return;
    for (let i = 2; i >= 1; i--) { try { fs.renameSync(`${p}.${i - 1 || ''}`.replace(/\.$/, ''), `${p}.${i}`); } catch {} }
  } catch {}
}

export function flushLogs() {
  timer = null;
  if (!dir || !queue.length) return;
  const batch = queue; queue = [];
  const by = {};
  for (const [f, l] of batch) (by[f] ||= []).push(l);
  for (const [f, lines] of Object.entries(by)) {
    try { rotate(f); fs.appendFileSync(path.join(dir, f), lines.join('')); } catch {}
  }
}

function write(file, line) {
  if (!dir) return;
  queue.push([file, line]);
  if (!timer) { timer = setTimeout(flushLogs, 400); timer.unref?.(); }
}

export function initLog(logDir, { hookConsole = true } = {}) {
  dir = logDir;
  try { fs.mkdirSync(dir, { recursive: true }); } catch { dir = null; return; }
  if (hookConsole && !hooked) {
    hooked = true;
    for (const lvl of ['log', 'warn', 'error']) {
      const orig = console[lvl].bind(console);
      console[lvl] = (...a) => {
        orig(...a);
        try { write('bot.log', `${ts()} ${lvl.toUpperCase().padEnd(5)} ${util.format(...a).replace(/\n/g, '\n      ')}\n`); } catch {}
      };
    }
  }
}

export function note(text) {
  write('bot.log', `${ts()} NOTE  ${text}\n`);
  push(text);
}

function push(text) { recent.push({ t: Date.now(), text: String(text).slice(0, 220) }); if (recent.length > 30) recent.shift(); }

function classify(text) {
  for (const [re, key] of PATTERNS) if (re.test(text)) { counters[key]++; return key; }
  return null;
}
export const count = (key, n = 1) => { counters[key] = (counters[key] || 0) + n; };

function handleLine(raw) {
  let o;
  try { o = JSON.parse(raw); } catch { return; }
  const level = Number(o.level) || 30;
  if (level < 40) return;
  const err = o.err || o.error;
  const text = [o.msg, err?.message, typeof err === 'string' ? err : '', err?.stack?.split('\n')[0]].filter(Boolean).join(' | ');
  const kind = classify(text);
  const short = `${LEVELS[level] || level} ${text}`.slice(0, 600);
  write('baileys.log', `${ts()} ${short}\n`);
  if (kind || level >= 50) push(short);
}

// Flux à donner à pino : pino({ level: 'warn' }, baileysLogStream())
export function baileysLogStream() {
  return new Writable({ write(chunk, _e, cb) { try { for (const l of chunk.toString().split('\n')) if (l.trim()) handleLine(l); } catch {} cb(); } });
}

export const recentAlerts = () => recent.slice();

export function tail(file = 'bot.log', n = 30, maxBytes = 65536) {
  try {
    const p = path.join(dir || '.', file);
    const size = fs.statSync(p).size;
    const fd = fs.openSync(p, 'r');
    try {
      const len = Math.min(size, maxBytes), b = Buffer.alloc(len);
      fs.readSync(fd, b, 0, len, size - len);
      return b.toString('utf8').split('\n').filter(Boolean).slice(-n);
    } finally { fs.closeSync(fd); }
  } catch { return []; }
}

export const logDir = () => dir;
