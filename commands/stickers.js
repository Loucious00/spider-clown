import { cmd } from '../lib/core.js';
import config from '../config.js';
import { MSG, ok, err } from '../lib/theme.js';
import { card, kv } from '../lib/ui.js';
import { sharp, textSvg, wrap } from '../lib/img.js';
import { fetchBuffer, findUrl, assertPublicUrl } from '../lib/net.js';
import { makeSticker, webpInfo } from '../lib/sticker.js';
import path from 'node:path';
import { run } from '../lib/wa.js';
import { tmpDir, rm } from '../lib/media.js';
import { parseSoundArgs, makeSoundSticker, armSoundSticker, disarmSoundSticker, soundStickerStatus, NoAudioError } from '../lib/soundsticker.js';

const S = (name, o) => cmd({ cat: 'sticker', ...o, name });
const safe = (fn) => async (c) => { try { await fn(c); } catch (e) { await c.reply(`${err()}\n_${String(e.message).slice(0, 200)}_`); } };

// Signature des stickers : défini par .stickerowner, sinon config.js
export const owner = (db) => ({ pack: db.data.global.stickerPack || config.sticker.pack, author: db.data.global.stickerAuthor || config.sticker.author });

// Moteur : ffmpeg (aucune dépendance native, marche sur Termux) ; repli sur wa-sticker-formatter si besoin.
// Voir lib/sticker.js — réglable avec STICKER_ENGINE=auto|ffmpeg|wa
const make = (buffer, o) => makeSticker(buffer, o);
const parsePack = (c, db) => { const o = owner(db); const [p, a] = (c.text || '').split('|').map((x) => x.trim()); return { pack: p || o.pack, author: p ? a ?? '' : o.author }; };

// ---------- Sticker SONORE : vidéo → sticker animé qui joue le son de la vidéo ----------
// Voir lib/soundsticker.js pour le format. Si WhatsApp/Baileys refuse l'envoi natif, le sticker part avec
// son son en note vocale : on ne perd jamais le résultat.
const SOUND_HELP = '🔊 Envoie une vidéo avec la légende *.stickeraudio*, ou réponds à une vidéo avec cette commande.\nOptions : *.stickeraudio 6* (durée, 1 à 10 s) · *2-7* (de la 2e à la 7e seconde) · *rond* · *carre* · *Pack|Auteur*';
const SOUND_FLAG = /(^|\s)(son|sonore|audio)(\s|$)/i;
// Fabrique et envoie. Retourne { native, reason, separate, secs, webpKB, oggKB }.
// Quoi qu'il arrive, l'utilisateur reçoit au moins le sticker et son son (jamais un envoi muet sans explication).
async function sendSound(c, file, o, sig) {
  const made = await makeSoundSticker(file, { secs: o.secs, start: o.start, type: o.type, ...sig });
  let arm = o.separate ? { native: false, reason: '' } : await armSoundSticker(c.sock, made.webp, made.ogg, made.secs).catch((e) => ({ native: false, reason: String(e.message).slice(0, 100) }));
  try { await c.send({ sticker: made.webp, isAnimated: true }); }
  catch (e) {
    if (!arm.native) throw e;
    disarmSoundSticker(arm.entry); // l'envoi natif a échoué : on retente en sticker ordinaire
    arm = { native: false, reason: 'envoi refusé (' + String(e.message).slice(0, 80) + ')' };
    await c.send({ sticker: made.webp, isAnimated: true });
  }
  const native = !!(arm.native && arm.entry.uses > 0);
  if (!native) await c.send({ audio: made.ogg, mimetype: 'audio/ogg; codecs=opus', ptt: true });
  return { native, separate: !!o.separate, reason: native ? '' : arm.native ? 'le sticker n’a pas pris le son' : arm.reason, secs: made.secs, webpKB: Math.round(made.webp.length / 1024), oggKB: Math.round(made.ogg.length / 1024) };
}

async function soundStickerFlow(c, v, defaultType = 'full') {
  const o = parseSoundArgs(c.text);
  if (o.type === 'full') o.type = defaultType;
  const sig = o.pack ? { pack: o.pack, author: o.author } : owner(c.db);
  c.react?.('⏳'); // la fabrication prend de 10 s à 1 min sur un téléphone
  let r;
  try { r = await sendSound(c, v.path, o, sig); }
  catch (e) { if (e instanceof NoAudioError) return c.reply(`🔇 ${e.message}\nPour un sticker muet : *.sticker*.`); throw e; }
  if (!r.native && !r.separate) await c.reply(`🔊 Le format « sticker sonore » n’a pas pu partir (${r.reason || 'indisponible'}) : je t’envoie le sticker et son son séparément.\nTest complet : *.stickeraudiotest*`);
}

const maker = (name, type, desc, aliases = []) => S(name, { sub: 'Créer', aliases, desc, usage: 'image/vidéo/gif (ou réponse) [pack|auteur] · vidéo + « son » → sticker sonore', run: safe(async (c) => {
  if (SOUND_FLAG.test(c.text || '')) { // « .sticker son » : même chose que .stickeraudio
    const v = await c.mediaFile(['video']);
    if (v) { try { return await soundStickerFlow(c, v, type); } finally { v.cleanup(); } }
  }
  const m = await c.media(['image', 'video', 'sticker']); if (!m) return c.reply(MSG.media);
  if (m.kind === 'video' && (m.node?.seconds || 0) > 12) return c.reply('🎞️ Vidéo trop longue pour un sticker (12 s max).');
  const fit = /(^|\s)(entier|fit)(?=\s|$)/i; // « .sticker entier » garde toute l'image (bords transparents)
  const whole = fit.test(c.text || ''); if (whole) c.text = c.text.replace(fit, '').trim();
  await c.send({ sticker: await make(m.buffer, { ...parsePack(c, c.db), type: whole ? 'fit' : type }) });
}) });
maker('sticker', 'full', 'Image, vidéo courte ou GIF → sticker (signé avec ta marque owner)', ['s', 'stiker']);
maker('stickercarre', 'crop', 'Sticker recadré en carré');
maker('stickerrond', 'circle', 'Sticker rond');
maker('stickerarrondi', 'round', 'Sticker aux coins arrondis');
S('stickeraudiotest', { sub: 'Créer', owner: true, aliases: ['satest', 'testsa'], desc: 'Teste le sticker sonore sur ta machine (ffmpeg, format, envoi) avec une vidéo de test', run: safe(async (c) => {
  const lines = [];
  const enc = await run('ffmpeg', ['-hide_banner', '-encoders'], { timeout: 15000 });
  for (const e of ['libopus', 'libwebp']) lines.push(enc.out.includes(e) ? `✅ ffmpeg : ${e}` : `❌ ffmpeg sans ${e}${enc.ok ? '' : ' (' + enc.out.slice(0, 60) + ')'}`);
  lines.push((await run('ffprobe', ['-version'])).ok ? '✅ ffprobe' : '❌ ffprobe introuvable');
  const st = await soundStickerStatus();
  lines.push(st.ok ? '✅ Format natif : auto-test réussi' : `❌ Format natif : ${st.reason}`);
  lines.push(typeof c.sock.waUploadToServer === 'function' ? '✅ Envoi de médias disponible' : '❌ Envoi de médias indisponible');
  const dir = tmpDir('spider-satest-');
  try {
    const file = path.join(dir, 'test.mp4');
    const gen = await run('ffmpeg', ['-nostdin', '-y', '-hide_banner', '-loglevel', 'error', '-f', 'lavfi', '-i', 'testsrc2=size=320x240:rate=15', '-f', 'lavfi', '-i', 'sine=frequency=660:sample_rate=44100', '-t', '3', '-c:v', 'mpeg4', '-c:a', 'aac', '-shortest', file], { timeout: 60000 });
    if (!gen.ok) lines.push('❌ Vidéo de test impossible : ' + gen.out.slice(0, 100));
    else {
      const t0 = Date.now();
      try {
        const r = await sendSound(c, file, { secs: 3, start: 0, type: 'full', separate: false }, owner(c.db));
        lines.push(`✅ Fabrication : ${r.secs} s · sticker ${r.webpKB} Ko · son ${r.oggKB} Ko · ${Math.round((Date.now() - t0) / 1000)} s`);
        lines.push(r.native ? '✅ Envoi natif : sticker sonore envoyé (touche 🔊 pour l’entendre)' : `⚠️ Envoi natif impossible : ${r.reason} → sticker + son séparés`);
      } catch (e) { lines.push(`❌ Fabrication/envoi : ${String(e.message).slice(0, 140)}`); }
    }
  } finally { rm(dir); }
  await c.reply(card('🔊', 'Test sticker sonore', lines, 'Si ça ne marche pas, envoie-moi ce rapport'));
}) });
S('stickeraudio', { sub: 'Créer', aliases: ['sa', 'stickersonore', 'soundsticker', 'stickerson', 'sonsticker'], desc: 'Vidéo → sticker animé AVEC le son de la vidéo (sticker sonore WhatsApp)', usage: 'vidéo (ou réponse) [durée | début-fin] [carre|rond|arrondi] [separe] [Pack|Auteur]', run: safe(async (c) => {
  const v = await c.mediaFile(['video']); if (!v) return c.reply(SOUND_HELP);
  try { await soundStickerFlow(c, v); } finally { v.cleanup(); }
}) });

S('stickertexte', { sub: 'Créer', aliases: ['st', 'attp'], desc: 'Crée un sticker à partir d’un texte', usage: 'texte', run: safe(async (c) => {
  const t = (c.text || c.quotedText || '').slice(0, 90); if (!t) return c.reply(MSG.args);
  const s = await sharp(), lines = wrap(t, 12), size = lines.length > 3 ? 64 : 84, y = 256 - ((lines.length - 1) * size * 1.15) / 2 + size * 0.35;
  const png = await s({ create: { width: 512, height: 512, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } } }).composite([{ input: textSvg({ width: 512, height: 512, lines, size, x: 256, y, fill: '#ffffff', stroke: '#111111', strokeWidth: 9 }) }]).png().toBuffer();
  await c.send({ sticker: await make(png, { ...owner(c.db), type: 'full' }) });
}) });
S('stickerlien', { sub: 'Créer', desc: 'Lien d’image ou de GIF → sticker', usage: 'lien', run: safe(async (c) => {
  const u = findUrl(c.text); if (!u) return c.reply(MSG.args); await assertPublicUrl(u);
  const { buffer } = await fetchBuffer(u, { maxMB: 10 }); await c.send({ sticker: await make(buffer, { ...owner(c.db), type: 'full' }) });
}) });

// ---------- Signature « owner » ----------
S('stickerowner', { sub: 'Signature', owner: true, aliases: ['stickermarque', 'setpack'], desc: 'Définit TA signature (pack + auteur) sur tous tes stickers', usage: 'Pack | Auteur  (reset pour effacer)', run: (c) => {
  const g = c.db.data.global;
  if (!c.text) { const o = owner(c.db); return c.reply(card('🎭', 'Signature des stickers', [kv('Pack', o.pack), kv('Auteur', o.author), '', 'Change : *.stickerowner Mon Pack | Mon Nom*', 'Efface : *.stickerowner reset*'])); }
  if (/^reset$/i.test(c.text)) { g.stickerPack = ''; g.stickerAuthor = ''; c.db.save(); return c.reply(ok()); }
  const [p, a] = c.text.split('|').map((x) => x.trim()); g.stickerPack = p.slice(0, 40); g.stickerAuthor = (a || '').slice(0, 40); c.db.save();
  c.reply(`${ok()}\n🎭 Pack : *${g.stickerPack}* · Auteur : *${g.stickerAuthor || '—'}*`);
} });
S('voler', { sub: 'Signature', aliases: ['take', 'prendre', 'steal'], desc: 'Réponds à un sticker : je le renvoie signé à ton nom (ou « pack|auteur »)', usage: 'sticker [pack|auteur]', run: safe(async (c) => {
  const m = await c.media(['sticker']); if (!m) return c.reply('🎭 Réponds à un sticker.');
  await c.send({ sticker: await make(m.buffer, { ...parsePack(c, c.db), type: 'full', quality: 75 }) });
}) });
S('stickerinfo', { sub: 'Signature', aliases: ['stickerauteur'], desc: 'Affiche le pack et l’auteur d’un sticker', usage: 'sticker', run: safe(async (c) => {
  const m = await c.media(['sticker']); if (!m) return c.reply('🎭 Réponds à un sticker.');
  const wi = webpInfo(m.buffer); let meta = {};
  try { if (wi?.exif) meta = JSON.parse(wi.exif.subarray(22).toString('utf8')); } catch {}
  const txt = m.buffer.toString('latin1'), g = (k) => meta[k] || (new RegExp(`"${k}"\\s*:\\s*"([^"]*)"`).exec(txt) || [])[1];
  c.reply(card('🎭', 'Sticker', [kv('Pack', g('sticker-pack-name') || '—'), kv('Auteur', g('sticker-pack-publisher') || '—'), kv('Animé', m.node?.isAnimated ? 'oui' : 'non'), kv('Poids', (m.buffer.length / 1024).toFixed(0) + ' Ko')]));
}) });

// ---------- Conversions ----------
S('versimage', { sub: 'Convertir', aliases: ['toimg', 'stickerimage'], desc: 'Sticker → image PNG (la 1re image si animé)', run: safe(async (c) => {
  const m = await c.media(['sticker']); if (!m) return c.reply('🎭 Réponds à un sticker.');
  let png;
  try { const s = await sharp(); png = await s(m.buffer, { failOn: 'none' }).png().toBuffer(); }
  catch { const { ffmpeg } = await import('../lib/wa.js'); png = await ffmpeg(m.buffer, ['-frames:v', '1'], 'png'); } // sans sharp (Termux) : 1re image via ffmpeg
  await c.send({ image: png, caption: ok() });
}) });
S('versgif', { sub: 'Convertir', aliases: ['togif', 'stickervideo'], desc: 'Sticker animé → vidéo/GIF', run: safe(async (c) => {
  const m = await c.media(['sticker']); if (!m) return c.reply('🎭 Réponds à un sticker.');
  if (!m.node?.isAnimated) return c.reply('🎭 Ce sticker n’est pas animé : utilise *.versimage*.');
  const s = await sharp(), frames = await s(m.buffer, { animated: true, failOn: 'none' }).gif().toBuffer();
  const { ffmpeg } = await import('../lib/wa.js');
  const mp4 = await ffmpeg(frames, ['-movflags', '+faststart', '-pix_fmt', 'yuv420p', '-vf', 'scale=trunc(iw/2)*2:trunc(ih/2)*2'], 'mp4');
  await c.send({ video: mp4, gifPlayback: true, caption: ok() });
}) });
