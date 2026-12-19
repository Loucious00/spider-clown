// ============================================================
//  Environnement : lecture de .env + détection de la plateforme
//  À importer EN PREMIER (avant config.js) : voir index.js
// ============================================================
//  • .env (facultatif) : KEY=VALUE, # commentaires, guillemets simples ou doubles.
//    Ne remplace jamais une variable déjà définie dans l'environnement.
//  • Détecte Termux (Android), Docker, serveur classique, et en déduit des
//    réglages « prudents » quand la machine a peu de mémoire (téléphone, petit VPS).
// ============================================================
import fs from 'node:fs';
import os from 'node:os';

export function parseEnv(text) {
  const out = {};
  for (const raw of String(text).split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line.startsWith('#')) continue;
    const m = /^(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)$/.exec(line);
    if (!m) continue;
    let v = m[2].trim();
    if ((v.startsWith('"') && v.endsWith('"') && v.length >= 2) || (v.startsWith("'") && v.endsWith("'") && v.length >= 2)) v = v.slice(1, -1);
    else v = v.replace(/\s+#.*$/, '');
    out[m[1]] = v;
  }
  return out;
}

const envFile = process.env.ENV_FILE || '.env';
try {
  if (fs.existsSync(envFile)) {
    for (const [k, v] of Object.entries(parseEnv(fs.readFileSync(envFile, 'utf8')))) if (process.env[k] === undefined) process.env[k] = v;
  }
} catch {}

const exists = (p) => { try { return fs.existsSync(p); } catch { return false; } };

export const isTermux = !!process.env.TERMUX_VERSION || /com\.termux/.test(process.env.PREFIX || '') || exists('/data/data/com.termux/files/usr');
export const isDocker = !isTermux && (exists('/.dockerenv') || !!process.env.container);
export const platformName = isTermux ? 'Termux (Android)' : isDocker ? 'Docker' : process.platform === 'win32' ? 'Windows' : process.platform === 'darwin' ? 'macOS' : 'Linux / serveur';
export const totalMemMB = Math.round(os.totalmem() / 1048576);
// « Petite machine » : téléphone, ou moins de ~1,5 Go de RAM → on bride les tâches lourdes.
export const lowMemory = process.env.LOW_MEMORY ? /^(1|true|oui|yes|on)$/i.test(process.env.LOW_MEMORY) : isTermux || totalMemMB < 1500;

const num = (v, d) => { const n = Number(v); return Number.isFinite(n) && n > 0 ? n : d; };

export const tune = {
  // Tâches lourdes (ffmpeg, sharp, yt-dlp) lancées en même temps
  heavyJobs: Math.floor(num(process.env.HEAVY_JOBS, lowMemory ? 1 : 2)),
  // Média reçu : taille max traitée (sur disque) / chargée en mémoire (Mo)
  maxInMB: num(process.env.MAX_MEDIA_MB, lowMemory ? 48 : 120),
  maxBufferMB: num(process.env.MAX_BUFFER_MB, lowMemory ? 12 : 40),
  // Média produit : jusqu'à cette taille il est envoyé depuis la RAM, au-delà il est envoyé depuis le disque
  outBufferMB: num(process.env.OUT_BUFFER_MB, lowMemory ? 4 : 12),
  // Threads ffmpeg
  ffThreads: Math.floor(num(process.env.FFMPEG_THREADS, lowMemory ? 2 : 4)),
  // Redémarrage propre si le bot dépasse cette mémoire (Mo) — évite de se faire tuer en pleine écriture
  rssLimitMB: num(process.env.MAX_RSS_MB, lowMemory ? 480 : Math.min(1500, Math.max(600, Math.floor(totalMemMB * 0.6)))),
};
