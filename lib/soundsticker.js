// ============================================================
//  Stickers SONORES : vidéo → sticker animé qui joue le son de la vidéo
// ============================================================
//  WhatsApp a lancé les « sound stickers » en déc. 2026 : un sticker animé avec une piste audio
//  (le destinataire touche l'icône 🔊, le son joue 3 fois). Le format n'est pas publié : il a été
//  reconstitué par la communauté (voir Baileys, issue #2932) et la bibliothèque Baileys 7.0.0-rc14
//  ne le connaît pas encore. Sur le fil, un sticker sonore est :
//
//      Message.134 (audioStickerMessage, enveloppe « FutureProof »)
//        └─ 1  : Message
//             └─ 26 : StickerMessage  (… champs habituels …)
//                  └─ 26 : AudioMessage (Ogg/Opus mono 48 kHz, envoyé comme un média normal)
//
//  Comment on l'envoie sans toucher à node_modules :
//   1. le son est téléversé comme un audio normal (prepareWAMessageMedia) → on garde ses octets protobuf ;
//   2. on les « arme » pour CE sticker, repéré par l'empreinte SHA-256 de son fichier WebP ;
//   3. on envoie le sticker avec sock.sendMessage (Baileys fait tout le reste : upload, chiffrement…) ;
//   4. un petit crochet sur proto.Message.encode remplace, à l'encodage, le stickerMessage ordinaire par
//      l'enveloppe 134 contenant le sticker + son son.
//  Un auto-test vérifie le format à la première utilisation ; s'il échoue (ou si WhatsApp change), le bot
//  retombe sur « sticker + note vocale » : rien n'est perdu.
// ============================================================
import fs from 'node:fs';
import crypto from 'node:crypto';
import { ffmpegFile, ffprobeFile } from './wa.js';
import { makeStickerFixedDuration } from './sticker.js';

export const SOUND = { defaultSecs: 5, minSecs: 1, maxSecs: 10 };

export class NoAudioError extends Error {
  constructor() { super('Cette vidéo n’a pas de son (un GIF WhatsApp n’en a pas) : rien à mettre dans un sticker sonore.'); this.name = 'NoAudioError'; }
}

// ---------- Options de la commande ----------
// .stickeraudio [durée | début-fin] [carre|rond|arrondi] [separe] [Pack|Auteur]
export function parseSoundArgs(text = '') {
  const out = { secs: SOUND.defaultSecs, start: 0, type: 'full', separate: false, pack: '', author: '' };
  const [head, ...tail] = String(text).split('|');
  const num = (x) => Number(String(x).replace(',', '.'));
  const words = [];
  for (const tok of head.split(/\s+/).filter(Boolean)) {
    const t = tok.toLowerCase();
    let m;
    if ((m = /^(\d+(?:[.,]\d+)?)-(\d+(?:[.,]\d+)?)s?$/.exec(t))) { const a = num(m[1]), b = num(m[2]); if (b > a) { out.start = a; out.secs = b - a; } }
    else if ((m = /^(\d+(?:[.,]\d+)?)s?$/.exec(t))) out.secs = num(m[1]);
    else if (/^(carre|carré|square|crop)$/.test(t)) out.type = 'crop';
    else if (/^(rond|cercle|circle)$/.test(t)) out.type = 'circle';
    else if (/^(arrondi|round)$/.test(t)) out.type = 'round';
    else if (/^-{0,2}(separe|séparé|separer|split)$/.test(t)) out.separate = true;
    else if (/^(son|sonore|audio|sound)$/.test(t)) continue; // mot-clé de .sticker son
    else words.push(tok);
  }
  out.secs = Math.min(SOUND.maxSecs, Math.max(SOUND.minSecs, Number.isFinite(out.secs) ? out.secs : SOUND.defaultSecs));
  out.pack = words.join(' ').trim();
  out.author = tail.join('|').trim();
  return out;
}

// ---------- Fabrication : vidéo (sur disque) → { webp animé, ogg opus } de même durée ----------
export async function makeSoundSticker(inFile, { secs = SOUND.defaultSecs, start = 0, type = 'full', pack = '', author = '' } = {}) {
  let probe;
  try { probe = await ffprobeFile(inFile); } catch { throw new Error('Vidéo illisible.'); }
  if (!(probe.streams || []).some((s) => s.codec_type === 'audio')) throw new NoAudioError();
  const total = Number(probe.format?.duration) || 0;
  const from = Math.max(0, Number(start) || 0);
  let len = Math.min(SOUND.maxSecs, Math.max(SOUND.minSecs, Number(secs) || SOUND.defaultSecs));
  if (total) {
    if (from >= total - 0.3) throw new Error(`Le début demandé (${from} s) dépasse la durée de la vidéo (${total.toFixed(1)} s).`);
    len = Math.min(len, total - from);
  }
  len = Math.round(len * 10) / 10;
  const webp = await makeStickerFixedDuration(inFile, { secs: len, start: from, type, pack, author });
  const out = await ffmpegFile(inFile, ['-vn', ...(from > 0 ? ['-ss', String(from)] : []), '-t', String(len), '-ac', '1', '-ar', '48000', '-c:a', 'libopus', '-b:a', '32k'], 'ogg', { timeout: 90000 });
  let ogg;
  try { ogg = fs.readFileSync(out.path); } finally { out.cleanup(); }
  return { webp, ogg, secs: len, start: from };
}

// ---------- Protobuf à la main (juste ce qu'il faut) ----------
export const varint = (n) => {
  const out = [];
  let v = Number(n);
  while (v >= 128) { out.push((v % 128) | 0x80); v = Math.floor(v / 128); }
  out.push(v);
  return Buffer.from(out);
};
export const field = (num, data) => Buffer.concat([varint(num * 8 + 2), varint(data.length), data]); // type « longueur + données »

export function readFields(buf) {
  const out = [];
  let i = 0;
  const rv = () => {
    let r = 0, mul = 1, b;
    do { b = buf[i++]; if (b === undefined) throw new Error('protobuf tronqué'); r += (b & 0x7f) * mul; mul *= 128; } while (b & 0x80);
    return r;
  };
  while (i < buf.length) {
    const tag = rv(), num = Math.floor(tag / 8), wt = tag % 8;
    if (wt === 0) out.push({ num, wt, value: rv() });
    else if (wt === 2) { const n = rv(); out.push({ num, wt, data: buf.subarray(i, i + n) }); i += n; }
    else if (wt === 1) { out.push({ num, wt, data: buf.subarray(i, i + 8) }); i += 8; }
    else if (wt === 5) { out.push({ num, wt, data: buf.subarray(i, i + 4) }); i += 4; }
    else throw new Error('type protobuf inconnu : ' + wt);
  }
  return out;
}

// ---------- Sons « armés » : empreinte du sticker → octets de l'AudioMessage ----------
const pending = new Map();
const TTL = 2 * 3600 * 1000, MAX_PENDING = 100;
const hex = (b) => Buffer.from(b).toString('hex');

export function registerSound(sha256, audioBytes) {
  const now = Date.now();
  for (const [k, e] of pending) if (now - e.t > TTL) pending.delete(k);
  while (pending.size >= MAX_PENDING) pending.delete(pending.keys().next().value);
  const entry = { audio: Buffer.from(audioBytes), t: now, uses: 0 };
  pending.set(hex(sha256), entry);
  return entry;
}
export const pendingCount = () => pending.size;
// Retire un son armé (envoi natif raté : on retente en sticker ordinaire)
export function disarmSoundSticker(entry) { for (const [k, e] of pending) if (e === entry) pending.delete(k); }

// Crochet sur proto.Message.encode : un stickerMessage « armé » devient l'enveloppe 134 (sticker + son).
// Retourne true si le crochet vient d'être posé, false s'il l'était déjà.
export function installSoundEncoder(proto) {
  const M = proto?.Message;
  if (!M?.encode || !M?.StickerMessage?.encode) throw new Error('proto.Message introuvable dans cette version de Baileys');
  if (M.encode.__soundSticker) return false;
  const orig = M.encode;
  const patched = function encode(m, w) {
    let entry = null;
    try { const sm = m && m.stickerMessage; entry = sm && sm.fileSha256 && pending.size ? pending.get(hex(sm.fileSha256)) : null; } catch { entry = null; }
    if (!entry) return orig.call(this, m, w);
    const sm = m.stickerMessage;
    let future;
    try {
      const stickerBytes = Buffer.from(M.StickerMessage.encode(sm).finish());
      future = field(1, field(26, Buffer.concat([stickerBytes, field(26, entry.audio)])));
    } catch { return orig.call(this, m, w); } // en cas de souci, le message part comme un sticker ordinaire
    m.stickerMessage = null; // le sticker ordinaire ne part pas : il voyage dans l'enveloppe
    let out;
    try { out = orig.call(this, m, w); } finally { m.stickerMessage = sm; }
    out.uint32(134 * 8 + 2).bytes(future);
    entry.uses++;
    return out;
  };
  patched.__soundSticker = true;
  M.encode = patched;
  return true;
}

// Vérifie, avec la vraie bibliothèque, que le message encodé a bien la forme attendue
export function selfTestSoundEncoder(proto) {
  const sha = crypto.randomBytes(32), audio = crypto.randomBytes(24);
  registerSound(sha, audio);
  try {
    const sticker = proto.Message.StickerMessage.create({ fileSha256: sha, mimetype: 'image/webp', isAnimated: true });
    const msg = proto.Message.create({ stickerMessage: sticker });
    const top = readFields(Buffer.from(proto.Message.encode(msg).finish()));
    if (msg.stickerMessage !== sticker) return false; // l'objet d'origine doit être intact
    if (top.some((f) => f.num === 26) || top.filter((f) => f.num === 134).length !== 1) return false;
    const inner = readFields(readFields(top.find((f) => f.num === 134).data).find((f) => f.num === 1).data);
    const st = readFields(inner.find((f) => f.num === 26).data);
    const a = st.find((f) => f.num === 26), s = st.find((f) => f.num === 2);
    return !!a && a.data.equals(audio) && !!s && s.data.equals(sha);
  } catch { return false; } finally { pending.delete(hex(sha)); }
}

// ---------- Baileys (import différé : le bot se teste sans la dépendance) ----------
let loader = () => import('@whiskeysockets/baileys');
let state = null; // promesse { ok, reason, lib }
export function setBaileysLoader(fn) { loader = fn; state = null; }

async function ready() {
  return (state ||= (async () => {
    try {
      const mod = await loader();
      const lib = mod?.proto ? mod : mod?.default;
      if (!lib?.proto || typeof lib.prepareWAMessageMedia !== 'function') return { ok: false, reason: 'Baileys incomplet' };
      installSoundEncoder(lib.proto);
      if (!selfTestSoundEncoder(lib.proto)) return { ok: false, reason: 'auto-test du format échoué' };
      return { ok: true, lib };
    } catch (e) { return { ok: false, reason: String(e.message || e).slice(0, 120) }; }
  })());
}

// État pour les diagnostics : { ok, reason }
export async function soundStickerStatus() { const { ok, reason } = await ready(); return { ok, reason: reason || '' }; }

// Téléverse le son et l'arme pour ce sticker. À appeler JUSTE AVANT d'envoyer { sticker: webp, isAnimated: true }.
// → { native, reason, entry }. Après l'envoi, entry.uses > 0 prouve que le crochet a bien servi.
export async function armSoundSticker(sock, webp, ogg, secs) {
  const st = await ready();
  if (!st.ok) return { native: false, reason: st.reason };
  if (typeof sock?.waUploadToServer !== 'function') return { native: false, reason: 'envoi de médias indisponible' };
  const { lib } = st;
  const prepared = await lib.prepareWAMessageMedia({ audio: ogg, mimetype: 'audio/ogg; codecs=opus', ptt: false, seconds: Math.max(1, Math.ceil(secs)) }, { upload: sock.waUploadToServer });
  if (!prepared?.audioMessage) return { native: false, reason: 'son non préparé' };
  const audio = Buffer.from(lib.proto.Message.AudioMessage.encode(prepared.audioMessage).finish());
  const entry = registerSound(crypto.createHash('sha256').update(webp).digest(), audio);
  return { native: true, reason: '', entry };
}
