// Tout ce qui touche à WhatsApp / ffmpeg / yt-dlp. Import différé de Baileys : on peut charger
// et tester les commandes sans la dépendance installée.
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { pipeline } from 'node:stream/promises';
import config from '../config.js';
import { tmpDir, rm, assertMediaSize } from './media.js';
export { fetchJson, fetchText, fetchBuffer } from './net.js';

let B;
const lib = async () => (B ||= await import('@whiskeysockets/baileys'));

// ---- Processus enfants (ffmpeg, yt-dlp…) : suivis pour pouvoir les arrêter proprement ----
const children = new Set();
function track(p) {
  children.add(p);
  const done = () => children.delete(p);
  p.on('close', done); p.on('error', done);
  return p;
}
export function killChildren() { for (const p of children) { try { p.kill('SIGKILL'); } catch {} } children.clear(); }
export const activeChildren = () => children.size;

// ---- Téléchargement d'un média WhatsApp ----
const EXT = { 'audio/ogg': 'ogg', 'audio/mpeg': 'mp3', 'audio/mp4': 'm4a', 'audio/aac': 'aac', 'audio/wav': 'wav', 'video/mp4': 'mp4', 'video/3gpp': '3gp', 'video/webm': 'webm', 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp', 'image/gif': 'gif', 'application/pdf': 'pdf' };
const extOf = (node, kind) => EXT[String(node?.mimetype || '').split(';')[0].trim().toLowerCase()] || (kind === 'audio' ? 'ogg' : kind === 'video' || kind === 'ptv' ? 'mp4' : kind === 'sticker' ? 'webp' : kind === 'image' ? 'jpg' : 'bin');

const isExpired = (e) => /\b(404|410)\b|gone|not found|expired|media_conn|no longer/i.test(String(e?.message || e)) || [404, 410].includes(e?.output?.statusCode) || [404, 410].includes(e?.response?.status);

export function friendlyDownloadError(e) {
  const m = String(e?.message || e);
  if (e?.name === 'MediaTooBig') return e;
  if (isExpired(e)) return new Error('Ce média a expiré sur les serveurs WhatsApp (trop ancien). Renvoie-le, ou réponds à un message plus récent.');
  if (/aborted|ECONNRESET|socket hang up|ETIMEDOUT|ENOTFOUND|EAI_AGAIN|fetch failed|timeout/i.test(m)) return new Error('Téléchargement interrompu (réseau instable ou trop lent). Réessaie dans un instant.');
  if (/mac|decrypt|unexpected end|invalid|corrupt/i.test(m)) return new Error('Média illisible (clé de déchiffrement incorrecte ou fichier tronqué). Renvoie-le puis réessaie.');
  return e instanceof Error ? e : new Error(m);
}

// Si le média a expiré, demande au téléphone de le renvoyer (updateMediaMessage), puis réessaie une fois.
async function refreshAndRetry(e, ctx, retry) {
  if (!isExpired(e) || !ctx?.sock?.updateMediaMessage || !ctx.key || !ctx.message) throw e;
  try {
    await ctx.sock.updateMediaMessage({ key: ctx.key, message: ctx.message });
  } catch { throw e; }
  return retry();
}

// → Buffer (pour les petits médias : images, stickers…)
export async function download(node, kind, ctx) {
  const { downloadContentFromMessage } = await lib();
  const type = kind === 'ptv' ? 'video' : kind;
  const once = async () => {
    const stream = await downloadContentFromMessage(node, type);
    const chunks = [];
    for await (const ch of stream) chunks.push(ch);
    return Buffer.concat(chunks);
  };
  try {
    try { return await once(); } catch (e) { return await refreshAndRetry(e, ctx, once); }
  } catch (e) { throw friendlyDownloadError(e); }
}

// → { path, size, cleanup } : le média va directement sur le disque, sans passer par la mémoire
export async function downloadToFile(node, kind, { maxMB, ctx } = {}) {
  if (maxMB) assertMediaSize(node, maxMB);
  const { downloadContentFromMessage } = await lib();
  const type = kind === 'ptv' ? 'video' : kind;
  const dir = tmpDir('spider-in-');
  const file = path.join(dir, 'in.' + extOf(node, kind));
  const once = async () => {
    const stream = await downloadContentFromMessage(node, type);
    await pipeline(stream, fs.createWriteStream(file));
  };
  try {
    try { await once(); } catch (e) { await refreshAndRetry(e, ctx, once); }
    const size = fs.statSync(file).size;
    if (maxMB && size > maxMB * 1048576) throw Object.assign(new Error(`Fichier trop lourd (${(size / 1048576).toFixed(0)} Mo, limite ${maxMB} Mo).`), { name: 'MediaTooBig' });
    return { path: file, size, cleanup: () => rm(dir) };
  } catch (e) { rm(dir); throw friendlyDownloadError(e); }
}

// ---- ffmpeg ----
function ffError(code, signal, log) {
  if (signal) {
    const killed = signal === 'SIGKILL' || signal === 'SIGTERM';
    return new Error(`ffmpeg a été interrompu (${signal})${killed ? ' : le système a coupé le processus — presque toujours un manque de mémoire, ou Android (Termux) qui tue les processus enfants. Voir README › Dépannage › Termux.' : '.'}`);
  }
  const tail = log.split('\n').filter(Boolean).slice(-3).join(' ').slice(0, 300);
  return new Error('ffmpeg a échoué : ' + (tail || `code ${code}`));
}

// Fichier → fichier (aucun gros buffer en mémoire). Renvoie { path, size, cleanup }.
export function ffmpegFile(inFile, args, outExt = 'mp3', { timeout = 180000 } = {}) {
  return new Promise((resolve, reject) => {
    const dir = tmpDir('spider-out-');
    const outFile = path.join(dir, 'out.' + outExt);
    const full = ['-nostdin', '-y', '-hide_banner', '-loglevel', 'error', '-i', inFile, ...args, '-threads', String(config.media.ffThreads), outFile];
    let p, log = '', settled = false;
    const fail = (e) => { if (settled) return; settled = true; rm(dir); reject(e); };
    try { p = track(spawn('ffmpeg', full, { stdio: ['ignore', 'ignore', 'pipe'] })); } catch (e) { return fail(new Error('ffmpeg introuvable : installe-le (voir README). ' + e.message)); }
    const killer = setTimeout(() => { try { p.kill('SIGKILL'); } catch {} fail(new Error('ffmpeg a pris trop de temps : abandonné (vidéo trop longue pour cette machine ?).')); }, timeout);
    killer.unref?.();
    p.stderr.on('data', (d) => { if (log.length < 8000) log += d; });
    p.on('error', (e) => { clearTimeout(killer); fail(new Error(e.code === 'ENOENT' ? 'ffmpeg introuvable : installe-le (voir README). ' : 'ffmpeg : ' + e.message)); });
    p.on('close', (code, signal) => {
      clearTimeout(killer);
      if (settled) return;
      if (code !== 0 || signal) return fail(ffError(code, signal, log));
      try {
        const size = fs.statSync(outFile).size;
        if (!size) return fail(new Error('ffmpeg n’a rien produit (fichier d’entrée illisible ?).'));
        settled = true;
        resolve({ path: outFile, size, cleanup: () => rm(dir) });
      } catch (e) { fail(e); }
    });
  });
}

// Compatibilité : buffer → buffer (petits fichiers uniquement)
export async function ffmpeg(input, args, outExt = 'mp3', opts = {}) {
  const dir = tmpDir('spider-in-');
  const inFile = path.join(dir, 'in');
  try {
    fs.writeFileSync(inFile, input);
    const out = await ffmpegFile(inFile, args, outExt, opts);
    try { return fs.readFileSync(out.path); } finally { out.cleanup(); }
  } finally { rm(dir); }
}

export function ffprobeFile(file) {
  return new Promise((resolve, reject) => {
    let p, out = '';
    try { p = track(spawn('ffprobe', ['-v', 'quiet', '-print_format', 'json', '-show_format', '-show_streams', file], { stdio: ['ignore', 'pipe', 'ignore'] })); } catch (e) { return reject(e); }
    const killer = setTimeout(() => { try { p.kill('SIGKILL'); } catch {} reject(new Error('ffprobe a pris trop de temps')); }, 30000);
    killer.unref?.();
    p.stdout.on('data', (d) => (out += d));
    p.on('error', (e) => { clearTimeout(killer); reject(e); });
    p.on('close', () => { clearTimeout(killer); try { resolve(JSON.parse(out)); } catch (e) { reject(new Error('ffprobe : fichier illisible')); } });
  });
}
export async function ffprobe(input) {
  const dir = tmpDir('spider-in-');
  try { const f = path.join(dir, 'in'); fs.writeFileSync(f, input); return await ffprobeFile(f); } finally { rm(dir); }
}

// Lance une commande et renvoie sa sortie (pour les diagnostics)
export function run(bin, args, { timeout = 8000 } = {}) {
  return new Promise((resolve) => {
    let out = '';
    let p;
    try { p = track(spawn(bin, args, { stdio: ['ignore', 'pipe', 'pipe'] })); } catch (e) { return resolve({ ok: false, out: e.message }); }
    const killer = setTimeout(() => { try { p.kill('SIGKILL'); } catch {} }, timeout);
    killer.unref?.();
    p.stdout.on('data', (d) => (out += d));
    p.stderr.on('data', (d) => (out += d));
    p.on('error', (e) => { clearTimeout(killer); resolve({ ok: false, out: e.code === 'ENOENT' ? 'introuvable' : e.message }); });
    p.on('close', (code) => { clearTimeout(killer); resolve({ ok: code === 0, out: out.trim() }); });
  });
}

// Pour dl.js : même suivi des processus
export { track as trackChild };
