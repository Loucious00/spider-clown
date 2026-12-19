// Pipeline image robuste (sharp) + polices embarquées pour le texte dans les images.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const ASSETS = path.join(ROOT, 'assets');
export const FONT = "Poppins, 'DejaVu Sans', 'Liberation Sans', Arial, sans-serif";

// Sur beaucoup de serveurs (Docker, Termux…) aucune police n'est installée : le texte des SVG sort vide.
// On donne donc à fontconfig le dossier assets/fonts AVANT le premier chargement de sharp.
let fontsReady = false;
export function setupFonts() {
  if (fontsReady || process.env.FONTCONFIG_FILE) return;
  fontsReady = true;
  try {
    const dir = path.join(ASSETS, 'fonts');
    if (!fs.existsSync(dir)) return;
    const cache = fs.mkdtempSync(path.join(os.tmpdir(), 'spider-fc-'));
    const conf = path.join(cache, 'fonts.conf');
    const sys = ['/etc/fonts/fonts.conf'].filter((f) => fs.existsSync(f)).map((f) => `<include ignore_missing="yes">${f}</include>`).join('');
    fs.writeFileSync(conf, `<?xml version="1.0"?><!DOCTYPE fontconfig SYSTEM "fonts.dtd"><fontconfig>${sys}<dir>${dir}</dir><cachedir>${cache}</cachedir></fontconfig>`);
    process.env.FONTCONFIG_FILE = conf;
  } catch {}
}

let sharpLib;
export async function sharp() {
  if (!sharpLib) {
    setupFonts();
    try { sharpLib = (await import('sharp')).default; }
    catch (e) { throw new Error('Le module « sharp » n’est pas installé ou ne se charge pas sur cette machine (npm install sharp). ' + String(e.message).split('\n')[0]); }
  }
  return sharpLib;
}

// Ouvre n'importe quelle image (jpg, png, webp, gif, avif…) sans planter sur les fichiers un peu cassés
export async function open(buffer, { animated = false } = {}) {
  const s = await sharp();
  return s(buffer, { failOn: 'none', limitInputPixels: 80_000_000, animated }).rotate();
}

export async function meta(buffer) {
  const s = await sharp();
  return s(buffer, { failOn: 'none' }).metadata();
}

// Applique un effet : fn(img, s, ctx) → image sharp. Sortie : { buffer, mime, ext }
export async function apply(buffer, fn, { format = 'jpeg', quality = 88 } = {}) {
  const s = await sharp();
  let img = await open(buffer);
  img = (await fn(img, s)) || img;
  if (format === 'png') return { buffer: await img.png().toBuffer(), mime: 'image/png', ext: 'png' };
  if (format === 'webp') return { buffer: await img.webp({ quality }).toBuffer(), mime: 'image/webp', ext: 'webp' };
  // JPEG : on aplatit la transparence sur fond blanc pour éviter les fonds noirs
  return { buffer: await img.flatten({ background: '#ffffff' }).jpeg({ quality, mozjpeg: false }).toBuffer(), mime: 'image/jpeg', ext: 'jpg' };
}

// Texte rendu en SVG (centré, avec contour) — fonctionne grâce aux polices embarquées
export function textSvg({ width, height, lines, size, x, y, anchor = 'middle', fill = '#fff', stroke = '#000', strokeWidth, weight = 700, lineHeight = 1.15, family = FONT }) {
  const sw = strokeWidth ?? Math.max(2, Math.round(size / 9));
  const esc = (t) => String(t).replace(/[&<>]/g, (m) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' })[m]);
  const tspans = lines.map((l, i) => `<tspan x="${x}" dy="${i === 0 ? 0 : size * lineHeight}">${esc(l)}</tspan>`).join('');
  return Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}"><text x="${x}" y="${y}" font-family="${family}" font-size="${size}" font-weight="${weight}" fill="${fill}" stroke="${stroke}" stroke-width="${sw}" stroke-linejoin="round" paint-order="stroke" text-anchor="${anchor}">${tspans}</text></svg>`);
}

// Photo de profil WhatsApp : DOIT être un carré JPEG raisonnablement léger, sinon le serveur
// la rejette souvent en silence (la commande "réussit" mais la photo ne change jamais).
export async function profileJpeg(buffer, { size = 640, maxKB = 180 } = {}) {
  const s = await sharp();
  const img = s(buffer, { failOn: 'none' }).rotate().resize(size, size, { fit: 'cover', position: 'attention' }).flatten({ background: '#111111' });
  for (let q = 88; q >= 40; q -= 12) {
    const out = await img.clone().jpeg({ quality: q, mozjpeg: false }).toBuffer();
    if (out.length <= maxKB * 1024 || q <= 40) return out;
  }
}

// Découpe un texte en lignes de N caractères max
export function wrap(text, max) {
  const out = []; let cur = '';
  for (const w of String(text).split(/\s+/).filter(Boolean)) {
    if ((cur + ' ' + w).trim().length > max && cur) { out.push(cur); cur = w; } else cur = (cur + ' ' + w).trim();
  }
  if (cur) out.push(cur);
  return out;
}
