// Pack de stickers : l'utilisateur envoie ses médias, le bot renvoie les stickers + un fichier .wastickers
import path from 'node:path';
import crypto from 'node:crypto';
import fs from 'node:fs';
import { makeSticker } from './sticker.js';
import { ffmpegFile } from './wa.js';
import { tmpDir, rm } from './media.js';

const MAX = 30, MIN = 3, DELAI = 15 * 60 * 1000;
const sessions = new Map();
const cle = (c) => `${c.jid}|${c.num}`;

const TABLE = Array.from({ length: 256 }, (_, n) => { let x = n; for (let k = 0; k < 8; k++) x = x & 1 ? 0xedb88320 ^ (x >>> 1) : x >>> 1; return x >>> 0; });
const crc = (b) => { let x = 0xffffffff; for (const v of b) x = TABLE[(x ^ v) & 255] ^ (x >>> 8); return (x ^ 0xffffffff) >>> 0; };
export function zip(files) { // zip sans compression (les webp sont déjà compressés), noms à plat
  const parts = [], cen = []; let off = 0;
  for (const { name, data } of files) {
    const n = Buffer.from(name), k = crc(data), h = Buffer.alloc(30), e = Buffer.alloc(46);
    h.writeUInt32LE(0x04034b50, 0); h.writeUInt16LE(20, 4); h.writeUInt16LE(0x0800, 6); h.writeUInt16LE(0x21, 12); h.writeUInt32LE(k, 14); h.writeUInt32LE(data.length, 18); h.writeUInt32LE(data.length, 22); h.writeUInt16LE(n.length, 26);
    e.writeUInt32LE(0x02014b50, 0); e.writeUInt16LE(20, 4); e.writeUInt16LE(20, 6); e.writeUInt16LE(0x0800, 8); e.writeUInt16LE(0x21, 14); e.writeUInt32LE(k, 16); e.writeUInt32LE(data.length, 20); e.writeUInt32LE(data.length, 24); e.writeUInt16LE(n.length, 28); e.writeUInt32LE(off, 42);
    parts.push(h, n, data); cen.push(e, n); off += 30 + n.length + data.length;
  }
  const cd = Buffer.concat(cen), end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(files.length, 8); end.writeUInt16LE(files.length, 10); end.writeUInt32LE(cd.length, 12); end.writeUInt32LE(off, 16);
  return Buffer.concat([...parts, cd, end]);
}

export const packOuvrir = (c, nom, auteur) => sessions.set(cle(c), { nom, auteur, items: [], tray: null, chaine: Promise.resolve(), at: Date.now() });
export const packAnnuler = (c) => sessions.delete(cle(c));
export function packSession(c) {
  const s = sessions.get(cle(c));
  if (s && Date.now() - s.at > DELAI) { sessions.delete(cle(c)); return null; }
  return s || null;
}

async function icone(buffer) { // vignette 96×96 PNG, tirée du premier média
  const dir = tmpDir('spider-pk-'), f = path.join(dir, 'in');
  try {
    fs.writeFileSync(f, buffer);
    const o = await ffmpegFile(f, ['-vf', "crop='min(iw,ih)':'min(iw,ih)',scale=96:96:flags=lanczos", '-frames:v', '1'], 'png', { timeout: 30000 });
    try { return fs.readFileSync(o.path); } finally { o.cleanup(); }
  } catch { return null; } finally { rm(dir); }
}

// Appelé pour chaque message sans commande : renvoie true si le média a été pris pour le pack
export async function packCollect(c, make = makeSticker) {
  const s = packSession(c); if (!s) return false;
  const msg = c.m?.message?.ephemeralMessage?.message || c.m?.message || {};
  if (!(msg.imageMessage || msg.videoMessage || msg.stickerMessage)) return false;
  const m = await c.media(['image', 'video', 'sticker']).catch(() => null);
  if (!m) return false;
  s.at = Date.now();
  s.chaine = s.chaine.then(async () => {
    if (s.items.length >= MAX) return;
    try {
      if (m.kind === 'video' && (m.node?.seconds || 0) > 12) throw new Error('vidéo trop longue');
      const webp = await make(m.buffer, { pack: s.nom, author: s.auteur, type: 'full', quality: 40 });
      if (!s.items.length) s.tray = await icone(m.buffer);
      s.items.push(webp);
      await c.react(s.items.length >= MAX ? '🏁' : '✅');
    } catch { await c.react('❌').catch(() => {}); }
  });
  return true;
}

export async function packFinish(c) {
  const s = packSession(c); if (!s) return null;
  await s.chaine;
  if (s.items.length < MIN) return { n: s.items.length, manque: MIN - s.items.length };
  sessions.delete(cle(c));
  const ts = Math.floor(Date.now() / 1000);
  const files = [{ name: 'author.txt', data: Buffer.from(s.auteur || '') }, { name: 'title.txt', data: Buffer.from(s.nom) },
    ...(s.tray ? [{ name: `${ts}.png`, data: s.tray }] : []), ...s.items.map((data, i) => ({ name: `${ts + 1 + i}.webp`, data }))];
  return { nom: s.nom, auteur: s.auteur || '', tray: s.tray, items: s.items, wastickers: zip(files) };
}

// Envoie le pack COMPLET en un seul message WhatsApp (carte « pack de stickers » avec bouton d'ajout),
// au lieu de stickers envoyés un par un. Nécessite une version de Baileys qui gère le contenu `stickerPack` ;
// sinon l'envoi lève une erreur et l'appelant retombe sur le fichier .wastickers + stickers séparés.
export async function sendPackNatif(c, r, { webpInfo } = {}) {
  const stickers = r.items.map((data) => ({ data, emojis: ['🕷️'], accessibilityLabel: r.nom, isAnimated: !!webpInfo?.(data)?.animated }));
  return c.send({ stickerPack: { name: r.nom, publisher: r.auteur || 'Spider', description: `Pack ${r.nom}`, packId: crypto.randomUUID(), cover: r.tray || r.items[0], stickers } });
}
