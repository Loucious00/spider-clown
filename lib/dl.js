// ============================================================
//  Le Grappin — téléchargements via yt-dlp (+ ffmpeg)
//  Fonctionne pour les sites que yt-dlp sait lire. Aucun contournement de DRM.
// ============================================================
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import { pipeline } from 'node:stream/promises';
import { Readable } from 'node:stream';
import os from 'node:os';
import path from 'node:path';
import config from '../config.js';
import { assertPublicUrl } from './net.js';
import { trackChild } from './wa.js';
import { tmpDir, rm } from './media.js';

export const maxBytes = () => config.maxDownloadMB * 1048576;

function ytdlpExtra() {
  const a = [];
  if (process.env.YTDLP_PROXY) a.push('--proxy', process.env.YTDLP_PROXY);
  a.push('--js-runtimes', 'node');
  return a;
}

function exec(args, { timeout = config.downloadTimeoutSec * 1000, cwd } = {}) {
  return new Promise((resolve, reject) => {
    let out = '', err = '';
    let p;
    try { p = trackChild(spawn(config.ytdlpPath, [...ytdlpExtra(), ...args], { cwd, stdio: ['ignore', 'pipe', 'pipe'] })); } catch (e) { return reject(e); }
    const killer = setTimeout(() => { p.kill('SIGKILL'); reject(new Error('Délai dépassé (téléchargement trop long)')); }, timeout);
    // on borne ce qu'on garde en mémoire (yt-dlp peut être très bavard)
    p.stdout.on('data', (d) => { if (out.length < 200000) out += d; });
    p.stderr.on('data', (d) => { err = (err + d).slice(-20000); });
    p.on('error', (e) => { clearTimeout(killer); reject(new Error(e.code === 'ENOENT' ? 'yt-dlp est introuvable. Installe-le (voir README, section Téléchargeurs).' : e.message)); });
    p.on('close', (code) => {
      clearTimeout(killer);
      if (code === 0) return resolve(out);
      const line = err.split('\n').filter((l) => /ERROR/.test(l)).pop() || err.split('\n').filter(Boolean).pop() || 'échec';
      reject(new Error(line.replace(/^ERROR:\s*/, '').slice(0, 200)));
    });
  });
}

// Informations sur un lien (sans télécharger)
export async function info(url) {
  await assertPublicUrl(url);
  const out = await exec(['-J', '--no-playlist', '--no-warnings', url], { timeout: 45000 });
  return JSON.parse(out);
}

// Titre, durée, vues, auteur et pochette d’un lien ou d’un titre, sans rien télécharger
export async function apercu(target) {
  const isUrl = /^https?:\/\//i.test(target);
  if (isUrl) await assertPublicUrl(target);
  const base = ['--no-playlist', '--no-warnings', '--socket-timeout', '20'];
  const args = isUrl
    ? [...base, '--print', '%(.{id,title,duration,view_count,uploader,channel,thumbnail,extractor_key})j', target]
    : [...base, '--flat-playlist', '-j', `ytsearch1:${target}`]; // recherche rapide
  const out = await exec(args, { timeout: 45000 });
  const ligne = out.split('\n').find((l) => l.trim().startsWith('{'));
  if (!ligne) throw new Error('Aucun résultat');
  const j = JSON.parse(ligne);
  const youtube = /youtube/i.test(j.extractor_key || j.ie_key || '');
  return {
    title: j.title || 'Sans titre', duration: j.duration, views: j.view_count, author: j.uploader || j.channel,
    url: isUrl ? target : (j.url || `https://www.youtube.com/watch?v=${j.id}`), // on télécharge exactement ce qu’on annonce
    thumbnails: [youtube && j.id && `https://i.ytimg.com/vi/${j.id}/hqdefault.jpg`, j.thumbnail, j.thumbnails?.at(-1)?.url].filter(Boolean),
  };
}

// Recherche YouTube : renvoie [{ id, title, url, duration, channel }]
export async function search(query, n = 5) {
  const out = await exec([`ytsearch${n}:${query}`, '--flat-playlist', '--no-warnings', '-j'], { timeout: 45000 });
  return out.split('\n').filter(Boolean).map((l) => { try { return JSON.parse(l); } catch { return null; } }).filter(Boolean)
    .map((j) => ({ id: j.id, title: j.title, url: j.url || `https://www.youtube.com/watch?v=${j.id}`, duration: j.duration, channel: j.channel || j.uploader }));
}

// Télécharge sur le DISQUE et renvoie { path, ext, title, size, cleanup }. kind : 'video' | 'audio'
// (aucun gros fichier en mémoire : l'envoi se fait ensuite directement depuis le disque)
const YT_CLIENTS = ['youtube:player_client=tv,web_safari', 'youtube:player_client=mweb', 'youtube:player_client=android_vr'];
async function execAvecSecours(args, opts) {
  try { return await exec(args, opts); }
  catch (e) {
    if (!/youtube|player response|sign in|not a bot|403/i.test(e.message)) throw e;
    let last = e;
    for (const c of YT_CLIENTS) {
      try { return await exec(['--extractor-args', c, ...args], opts); } catch (e2) { last = e2; }
    }
    throw last;
  }
}

function relayBase() { return (process.env.RELAY_URL || 'https://spider-clown.onrender.com').replace(/\/+$/, ''); }
function relayFetch(p, opts = {}) {
  return fetch(relayBase() + p, { ...opts, headers: { authorization: 'Bearer ' + process.env.RELAY_TOKEN, 'content-type': 'application/json', ...(opts.headers || {}) } });
}
async function fetchViaRelay(target, { kind, height }) {
  let r;
  try { r = await relayFetch('/relay/submit', { method: 'POST', body: JSON.stringify({ target, kind, height }), signal: AbortSignal.timeout(15000) }); }
  catch { throw new Error('Relais injoignable'); }
  if (!r.ok) throw new Error('Relais : ' + ((await r.json().catch(() => ({}))).error || r.status));
  const { id } = await r.json();
  const t0 = Date.now();
  while (Date.now() - t0 < config.downloadTimeoutSec * 1000) {
    await new Promise((ok) => setTimeout(ok, 1500));
    const sr = await relayFetch('/relay/status/' + id);
    if (!sr.ok) throw new Error('Relais : demande perdue');
    const s = await sr.json();
    if (s.state === 'error') throw new Error(s.error || 'échec');
    if (s.state === 'done') {
      if (process.env.RELAY_TOKEN) return await fetchViaRelay(target, { kind, height });
  const dir = tmpDir('spider-dl-');
      try {
        const f = await relayFetch('/relay/file/' + id);
        if (!f.ok) throw new Error('Récupération du fichier échouée');
        const file = path.join(dir, 'media.' + (s.ext || 'bin'));
        await pipeline(Readable.fromWeb(f.body), fs.createWriteStream(file));
        const size = fs.statSync(file).size;
        if (size > maxBytes()) throw new Error('Fichier trop lourd (' + (size / 1048576).toFixed(0) + ' Mo, limite ' + config.maxDownloadMB + ' Mo). Essaie .audio ou une vidéo plus courte.');
        return { path: file, ext: s.ext || 'bin', title: s.title || 'media', size, cleanup: () => rm(dir) };
      } catch (e) { rm(dir); throw e; }
    }
  }
  throw new Error('Délai dépassé (téléchargement trop long)');
}

export async function fetchMediaFile(target, { kind = 'video', height = 720 } = {}) {
  const isUrl = /^https?:\/\//i.test(target);
  if (isUrl) await assertPublicUrl(target);
  const dir = tmpDir('spider-dl-');
  try {
    const limit = config.maxDownloadMB;
    const base = ['--no-playlist', '--no-warnings', '--no-progress', '--no-cache-dir', '--socket-timeout', '30', '--retries', '3', '--restrict-filenames', '--max-filesize', `${limit * 2}M`, '-o', path.join(dir, 'media.%(ext)s'), '--print', 'title', '--no-simulate'];
    const args = kind === 'audio'
      ? [...base, '-f', 'bestaudio/best', '-x', '--audio-format', 'mp3', '--audio-quality', '4']
      : [...base, '-f', `bv*[height<=${height}][ext=mp4]+ba[ext=m4a]/b[height<=${height}][ext=mp4]/bv*[height<=${height}]+ba/b[height<=${height}]/b`, '--merge-output-format', 'mp4'];
    args.push(isUrl ? target : `ytsearch1:${target}`);
    const out = await execAvecSecours(args);
    const file = fs.readdirSync(dir).map((f) => path.join(dir, f)).sort((a, b) => fs.statSync(b).size - fs.statSync(a).size)[0];
    if (!file) throw new Error('Rien n’a été téléchargé');
    const size = fs.statSync(file).size;
    if (size > maxBytes()) throw new Error(`Fichier trop lourd (${(size / 1048576).toFixed(0)} Mo, limite ${limit} Mo). Essaie .audio ou une vidéo plus courte.`);
    return { path: file, ext: path.extname(file).slice(1) || (kind === 'audio' ? 'mp3' : 'mp4'), title: out.split('\n')[0].trim() || 'media', size, cleanup: () => rm(dir) };
  } catch (e) { rm(dir); throw e; }
}

// Compatibilité : renvoie { buffer, ext, title, size } (à éviter pour les gros fichiers)
export async function fetchMedia(target, opts) {
  const m = await fetchMediaFile(target, opts);
  try { return { buffer: fs.readFileSync(m.path), ext: m.ext, title: m.title, size: m.size }; } finally { m.cleanup(); }
}

export const fmtDur = (s) => { s = Math.round(Number(s) || 0); const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), x = s % 60; return (h ? h + ':' + String(m).padStart(2, '0') : m) + ':' + String(x).padStart(2, '0'); };
