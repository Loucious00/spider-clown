// ============================================================
//  Médias : tailles maximales, limiteur de tâches lourdes, fichiers temporaires,
//  envoi « depuis le disque » pour ne jamais garder de gros fichiers en mémoire
// ============================================================
//  Sur un téléphone (Termux) ou un petit serveur, charger une vidéo de 60 Mo en
//  mémoire, la recopier pour ffmpeg, la relire, puis la re-copier pour l'envoi
//  fait vite dépasser la RAM : Android/Linux tue alors le processus en pleine
//  écriture de session, d'où plantages ET messages « en attente » juste après.
//  Règles appliquées ici :
//   • un média trop gros est refusé AVANT d'être téléchargé (message clair) ;
//   • les médias lourds restent sur le disque (téléchargement → ffmpeg → envoi) ;
//   • pas plus de N tâches lourdes en même temps (les autres font la queue).
// ============================================================
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import config from '../config.js';
import { rmrf, pruneOld } from './fsx.js';

export const MB = 1048576;
export const tmpDir = (prefix = 'spider-') => fs.mkdtempSync(path.join(os.tmpdir(), prefix));
export const rm = rmrf;

export class MediaTooBig extends Error {
  constructor(msg) { super(msg); this.name = 'MediaTooBig'; }
}

// fileLength peut être un nombre, une chaîne ou un objet Long
export function sizeOfNode(node) {
  const v = node?.fileLength;
  if (v == null) return 0;
  const n = Number(typeof v === 'object' && typeof v.toString === 'function' ? v.toString() : v);
  return Number.isFinite(n) ? n : 0;
}

export function assertMediaSize(node, maxMB, what = 'Ce fichier') {
  const n = sizeOfNode(node);
  if (maxMB && n > maxMB * MB) {
    throw new MediaTooBig(`${what} est trop lourd pour cette machine (${(n / MB).toFixed(0)} Mo, limite ${maxMB} Mo). Envoie-en un plus léger, ou augmente MAX_MEDIA_MB si ta machine le permet.`);
  }
  return n;
}

export function withTimeout(promise, ms, message = 'Délai dépassé') {
  let t;
  const timeout = new Promise((_, rej) => { t = setTimeout(() => rej(new Error(message)), ms); t.unref?.(); });
  return Promise.race([promise, timeout]).finally(() => clearTimeout(t));
}

// ---- Limiteur : au plus `max` tâches en même temps, les autres attendent ----
export function createLimiter(max = 1) {
  let active = 0;
  const queue = [];
  const pump = () => {
    while (active < max && queue.length) {
      const job = queue.shift();
      active++;
      job();
    }
  };
  return {
    get active() { return active; },
    get queued() { return queue.length; },
    get max() { return max; },
    setMax(n) { max = Math.max(1, n | 0); pump(); },
    run(fn, { timeoutMs = 0, timeoutMessage = 'Tâche trop longue : abandonnée pour libérer la machine.', onQueued } = {}) {
      return new Promise((resolve, reject) => {
        const start = () => {
          let p = Promise.resolve().then(fn);
          if (timeoutMs) p = withTimeout(p, timeoutMs, timeoutMessage);
          p.then(resolve, reject).finally(() => { active--; pump(); });
        };
        if (active < max) { active++; start(); } else { queue.push(start); onQueued?.(queue.length); }
      });
    },
  };
}

// Deux files : médias (ffmpeg / sharp / stickers) et téléchargements (yt-dlp)
export const heavy = { media: createLimiter(config.media.heavyJobs), net: createLimiter(Math.max(1, config.media.heavyJobs)) };
export const heavyBusy = () => heavy.media.active + heavy.media.queued + heavy.net.active + heavy.net.queued;

// ---- Envoi d'un fichier produit : petit → mémoire, gros → flux depuis le disque ----
export async function sendFileAs(c, kind, file, extra = {}) {
  const size = fs.statSync(file).size;
  const media = size <= config.media.outBufferMB * MB ? fs.readFileSync(file) : { url: file };
  return c.send({ [kind]: media, ...extra });
}

// ---- Entrée d'une commande audio/vidéo : fichier sur disque (même si le contexte ne fournit qu'un buffer) ----
export async function inputFile(c, kinds, opts) {
  if (typeof c.mediaFile === 'function') return c.mediaFile(kinds, opts);
  const m = await c.media(kinds);
  if (!m) return null;
  const dir = tmpDir('spider-in-');
  const file = path.join(dir, 'in');
  fs.writeFileSync(file, m.buffer);
  return { ...m, path: file, size: m.buffer.length, cleanup: () => rm(dir) };
}

// Nettoie les restes d'un plantage précédent (dossiers spider-* oubliés dans /tmp)
export function cleanTmp(maxAgeMs = 30 * 60 * 1000) {
  return pruneOld(os.tmpdir(), (n) => /^spider-/.test(n), maxAgeMs);
}
