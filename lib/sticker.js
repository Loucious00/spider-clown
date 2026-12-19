// ============================================================
//  Stickers WhatsApp sans sharp : ffmpeg (libwebp) + métadonnées (pack/auteur) écrites à la main
// ============================================================
//  Pourquoi : sur Termux (Android), « sharp » et « wa-sticker-formatter » ne se
//  chargent pas (binaires natifs absents pour Android) et plantent tout ce qui touche
//  aux médias. Ici il ne faut que ffmpeg, déjà nécessaire pour l'audio/vidéo.
//  • image / GIF / vidéo → WebP 512×512 (statique ou animé) via ffmpeg ;
//  • un sticker WebP déjà prêt n'est PAS ré-encodé : on ne fait que réécrire sa signature (EXIF).
// ============================================================
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import config from '../config.js';
import { ffmpegFile, run } from './wa.js';
import { tmpDir, rm } from './media.js';

// ---------- Signature WhatsApp (EXIF) ----------
export function stickerExif({ pack = '', author = '', emojis = [], id } = {}) {
  const json = {
    'sticker-pack-id': id || crypto.randomBytes(16).toString('hex'),
    'sticker-pack-name': String(pack),
    'sticker-pack-publisher': String(author),
    emojis,
    'android-app-store-link': '',
    'ios-app-store-link': '',
  };
  const body = Buffer.from(JSON.stringify(json), 'utf8');
  const head = Buffer.from([0x49, 0x49, 0x2a, 0x00, 0x08, 0x00, 0x00, 0x00, 0x01, 0x00, 0x41, 0x57, 0x07, 0x00, 0x00, 0x00, 0x00, 0x00, 0x16, 0x00, 0x00, 0x00]);
  const exif = Buffer.concat([head, body]);
  exif.writeUInt32LE(body.length, 14);
  return exif;
}

// ---------- Lecture/écriture du conteneur WebP (RIFF) ----------
function chunksOf(webp) {
  const out = [];
  let off = 12;
  while (off + 8 <= webp.length) {
    const fourcc = webp.toString('ascii', off, off + 4);
    const size = webp.readUInt32LE(off + 4);
    out.push({ fourcc, data: webp.subarray(off + 8, Math.min(off + 8 + size, webp.length)) });
    off += 8 + size + (size & 1);
  }
  return out;
}
const isWebp = (b) => b.length > 20 && b.toString('ascii', 0, 4) === 'RIFF' && b.toString('ascii', 8, 12) === 'WEBP';

function dimsOf(chunk) {
  const d = chunk.data;
  if (chunk.fourcc === 'VP8 ' && d.length >= 10) return { width: d.readUInt16LE(6) & 0x3fff, height: d.readUInt16LE(8) & 0x3fff, alpha: false };
  if (chunk.fourcc === 'VP8L' && d.length >= 5) { const b = d.readUInt32LE(1); return { width: (b & 0x3fff) + 1, height: ((b >> 14) & 0x3fff) + 1, alpha: ((b >> 28) & 1) === 1 }; }
  throw new Error('WebP non reconnu');
}

export function webpInfo(webp) {
  if (!isWebp(webp)) return null;
  const list = chunksOf(webp);
  const vp8x = list.find((c) => c.fourcc === 'VP8X');
  const first = list.find((c) => c.fourcc === 'VP8 ' || c.fourcc === 'VP8L');
  let width = 0, height = 0;
  if (vp8x && vp8x.data.length >= 10) { width = vp8x.data.readUIntLE(4, 3) + 1; height = vp8x.data.readUIntLE(7, 3) + 1; }
  else if (first) { try { ({ width, height } = dimsOf(first)); } catch {} }
  return { width, height, animated: !!(vp8x && (vp8x.data[0] & 0x02)) || list.some((c) => c.fourcc === 'ANIM'), hasExif: list.some((c) => c.fourcc === 'EXIF'), exif: list.find((c) => c.fourcc === 'EXIF')?.data || null };
}

// Remplace (ou ajoute) le bloc EXIF d'un WebP, sans toucher à l'image
export function setWebpExif(webp, exif) {
  if (!isWebp(webp)) throw new Error('Ce n’est pas un fichier WebP.');
  const list = chunksOf(webp).filter((c) => c.fourcc !== 'EXIF');
  let vp8x = list.find((c) => c.fourcc === 'VP8X');
  if (!vp8x) {
    const img = list.find((c) => c.fourcc === 'VP8 ' || c.fourcc === 'VP8L');
    if (!img) throw new Error('WebP sans image.');
    const { width, height, alpha } = dimsOf(img);
    const data = Buffer.alloc(10);
    data[0] = alpha ? 0x10 : 0;
    data.writeUIntLE(width - 1, 4, 3); data.writeUIntLE(height - 1, 7, 3);
    vp8x = { fourcc: 'VP8X', data }; list.unshift(vp8x);
  } else vp8x.data = Buffer.from(vp8x.data); // copie : on ne modifie pas le tampon d'origine
  vp8x.data[0] |= 0x08; // drapeau « EXIF présent »
  const exifChunk = { fourcc: 'EXIF', data: exif };
  const xmp = list.findIndex((c) => c.fourcc === 'XMP ');
  if (xmp >= 0) list.splice(xmp, 0, exifChunk); else list.push(exifChunk);
  const body = Buffer.concat(list.map((c) => {
    const h = Buffer.alloc(8); h.write(c.fourcc, 0, 'ascii'); h.writeUInt32LE(c.data.length, 4);
    return Buffer.concat([h, c.data, c.data.length & 1 ? Buffer.alloc(1) : Buffer.alloc(0)]);
  }));
  const riff = Buffer.alloc(12); riff.write('RIFF', 0, 'ascii'); riff.writeUInt32LE(4 + body.length, 4); riff.write('WEBP', 8, 'ascii');
  return Buffer.concat([riff, body]);
}

// ---------- Conversion image/GIF/vidéo → WebP via ffmpeg ----------
const sniff = (b) => {
  if (isWebp(b)) return 'webp';
  if (b.length > 6 && b.toString('ascii', 0, 3) === 'GIF') return 'gif';
  if (b.length > 12 && b.toString('ascii', 4, 8) === 'ftyp') return 'video';
  if (b.length > 4 && b[0] === 0x1a && b[1] === 0x45 && b[2] === 0xdf && b[3] === 0xa3) return 'video';
  return 'image';
};

const S = 512;
const FIT = `scale=${S}:${S}:force_original_aspect_ratio=decrease:flags=lanczos,format=rgba,pad=${S}:${S}:(ow-iw)/2:(oh-ih)/2:color=0x00000000`;
const SQUARE = `crop='min(iw,ih)':'min(iw,ih)',scale=${S}:${S}:flags=lanczos,format=rgba`;
const CIRCLE = `geq=r='r(X,Y)':g='g(X,Y)':b='b(X,Y)':a='if(lte(hypot(X-W/2,Y-H/2),W/2),255,0)'`;
const R = 72;
const ROUND = `geq=r='r(X,Y)':g='g(X,Y)':b='b(X,Y)':a='if(gt(abs(X-W/2),W/2-${R})*gt(abs(Y-H/2),H/2-${R})*gt(hypot(abs(X-W/2)-(W/2-${R}),abs(Y-H/2)-(H/2-${R})),${R}),0,255)'`;
export const graphFor = (type) => ({ full: SQUARE, fit: FIT, crop: SQUARE, circle: `${SQUARE},${CIRCLE}`, round: `${SQUARE},${ROUND}` }[type] || SQUARE);

const MAX_ANIM = 500 * 1024; // au-delà WhatsApp peine à afficher/envoyer les stickers animés
const HARD_ANIM = 1000 * 1024;

async function encode(inFile, type, { animated, q, fps, secs, start = 0, level = 6 }) {
  const vf = (animated ? `fps=${fps},` : '') + graphFor(type);
  const args = animated
    ? [...(start > 0 ? ['-ss', String(start)] : []), '-vf', vf, '-t', String(secs), '-loop', '0', '-an', '-q:v', String(q), '-compression_level', String(level)]
    : ['-vf', vf, '-frames:v', '1', '-an', '-c:v', 'libwebp', '-q:v', String(q), '-compression_level', '6'];
  return ffmpegFile(inFile, args, 'webp', { timeout: animated ? 120000 : 45000 });
}

export async function makeStickerFfmpeg(buffer, { pack = '', author = '', type = 'full', quality = 60 } = {}) {
  const exif = stickerExif({ pack, author });
  const kind = sniff(buffer);
  if (kind === 'webp') {
    const info = webpInfo(buffer);
    // Sticker déjà au format : on ne le ré-encode pas (pas de perte), on réécrit seulement la signature.
    if (info.animated || (type === 'full' && info.width === S && info.height === S)) return setWebpExif(buffer, exif);
  }
  const dir = tmpDir('spider-st-');
  const inFile = path.join(dir, 'in');
  try {
    fs.writeFileSync(inFile, buffer);
    const animated = kind === 'gif' || kind === 'video';
    if (!animated) {
      const out = await encode(inFile, type, { animated: false, q: Math.min(90, Math.max(40, quality + 15)) });
      try { return setWebpExif(fs.readFileSync(out.path), exif); } finally { out.cleanup(); }
    }
    // Animé : on essaie de plus en plus léger jusqu'à passer sous ~500 Ko
    const ladder = [{ q: 45, fps: 15, secs: 8 }, { q: 32, fps: 12, secs: 8 }, { q: 25, fps: 10, secs: 6 }, { q: 18, fps: 8, secs: 5 }];
    let best = null;
    for (const step of ladder) {
      const out = await encode(inFile, type, { animated: true, ...step });
      const data = fs.readFileSync(out.path); out.cleanup();
      if (!best || data.length < best.length) best = data;
      if (data.length <= MAX_ANIM) break;
    }
    if (best.length > HARD_ANIM) throw new Error('Ce sticker animé est trop lourd même compressé : essaie une vidéo plus courte ou plus simple.');
    return setWebpExif(best, exif);
  } finally { rm(dir); }
}

// Sticker animé de durée FIXE, pour les stickers sonores : le son doit durer exactement autant que l'animation.
// On allège la qualité / le nombre d'images par seconde, jamais la durée. `inFile` = vidéo sur disque.
export async function makeStickerFixedDuration(inFile, { secs = 5, start = 0, type = 'full', pack = '', author = '' } = {}) {
  const exif = stickerExif({ pack, author });
  const ladder = [{ q: 45, fps: 15 }, { q: 36, fps: 12 }, { q: 28, fps: 10 }, { q: 20, fps: 8 }, { q: 14, fps: 8 }];
  let best = null;
  for (const step of ladder) {
    const out = await encode(inFile, type, { animated: true, ...step, secs, start, level: 4 }); // niveau 4 : ~2× plus rapide qu'au niveau 6, utile sur téléphone
    const data = fs.readFileSync(out.path); out.cleanup();
    if (!best || data.length < best.length) best = data;
    if (data.length <= MAX_ANIM) break;
  }
  if (best.length > HARD_ANIM) throw new Error('Ce sticker animé est trop lourd même très compressé : choisis une durée plus courte (ex. .stickeraudio 3) ou une vidéo plus simple.');
  return setWebpExif(best, exif);
}

// ---------- Ancien moteur (wa-sticker-formatter, nécessite sharp) ----------
export async function makeStickerWa(buffer, { pack, author, type = 'full', quality = 60 } = {}) {
  const { Sticker, StickerTypes } = await import('wa-sticker-formatter');
  const T = { full: StickerTypes.CROPPED, fit: StickerTypes.FULL, crop: StickerTypes.CROPPED, circle: StickerTypes.CIRCLE, round: StickerTypes.ROUNDED }[type] || StickerTypes.FULL;
  return new Sticker(buffer, { pack, author, type: T, quality, background: 'transparent' }).toBuffer();
}

let ffOk;
export async function ffmpegAvailable() { return (ffOk ??= (await run('ffmpeg', ['-version'])).ok); }
export const resetStickerEngineCache = () => { ffOk = undefined; };

export async function makeSticker(buffer, opts = {}) {
  const engine = opts.engine || config.stickerEngine;
  if (engine === 'wa') return makeStickerWa(buffer, opts);
  if (engine === 'ffmpeg') return makeStickerFfmpeg(buffer, opts);
  // auto : ffmpeg d'abord (aucune dépendance native), sinon wa-sticker-formatter
  if (await ffmpegAvailable()) {
    try { return await makeStickerFfmpeg(buffer, opts); }
    catch (e) { try { return await makeStickerWa(buffer, opts); } catch { throw e; } }
  }
  return makeStickerWa(buffer, opts);
}
