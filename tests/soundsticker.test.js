process.env.DATA_FILE = '/tmp/spider-test-ss-' + process.pid + '.json';
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { spawnSync } from 'node:child_process';
await import('../commands/index.js');
const ss = await import('../lib/soundsticker.js');
const { webpInfo } = await import('../lib/sticker.js');
const { find } = await import('../lib/core.js');
const { onMessage, state, wrapSocket } = await import('../lib/engine.js');
const { db } = await import('../lib/db.js');

// ---------- Options de la commande ----------
test('parseSoundArgs : durée, plage, forme, séparé, signature', () => {
  assert.deepEqual(ss.parseSoundArgs(''), { secs: 5, start: 0, type: 'full', separate: false, pack: '', author: '' });
  assert.equal(ss.parseSoundArgs('8').secs, 8);
  assert.equal(ss.parseSoundArgs('99').secs, 10, 'plafonné à 10 s');
  assert.equal(ss.parseSoundArgs('0').secs, 1, 'au moins 1 s');
  const r = ss.parseSoundArgs('2-7 rond separe Mon Pack|Moi');
  assert.equal(r.start, 2); assert.equal(r.secs, 5); assert.equal(r.type, 'circle'); assert.equal(r.separate, true);
  assert.equal(r.pack, 'Mon Pack'); assert.equal(r.author, 'Moi');
  assert.equal(ss.parseSoundArgs('2,5s').secs, 2.5);
  assert.equal(ss.parseSoundArgs('son carre').type, 'crop', 'le mot « son » de .sticker son est ignoré');
  assert.equal(ss.parseSoundArgs('son').pack, '');
});

// ---------- Format sur le fil, avec un faux protobuf (sans Baileys) ----------
class W { constructor() { this.c = []; } uint32(v) { this.c.push(ss.varint(v)); return this; } bytes(b) { this.c.push(ss.varint(b.length), Buffer.from(b)); return this; } finish() { return Buffer.concat(this.c); } }
const fakeProto = () => {
  const proto = { Message: {
    create: (o) => ({ ...o }),
    encode(m, w = new W()) { if (m.stickerMessage != null) w.uint32(210).bytes(proto.Message.StickerMessage.encode(m.stickerMessage).finish()); if (m.conversation) w.uint32(10).bytes(Buffer.from(m.conversation)); return w; },
    StickerMessage: { create: (o) => ({ ...o }), encode(s, w = new W()) { w.uint32(42).bytes(Buffer.from(s.mimetype || '')); w.uint32(18).bytes(s.fileSha256); return w; } },
    AudioMessage: { encode: (a) => new W().uint32(10).bytes(Buffer.from(a.url)) },
  } };
  return proto;
};

test('crochet d’encodage : le sticker armé part dans l’enveloppe 134 avec son son, les autres messages sont intacts', () => {
  const proto = fakeProto();
  assert.equal(ss.installSoundEncoder(proto), true);
  assert.equal(ss.installSoundEncoder(proto), false, 'idempotent');
  assert.equal(ss.selfTestSoundEncoder(proto), true, 'auto-test OK');
  const webp = crypto.randomBytes(64), sha = crypto.createHash('sha256').update(webp).digest(), audio = Buffer.from('AUDIO-BYTES');
  const entry = ss.registerSound(sha, audio);
  const sm = { mimetype: 'image/webp', fileSha256: sha };
  const msg = { stickerMessage: sm };
  const top = ss.readFields(proto.Message.encode(msg).finish());
  assert.deepEqual(top.map((f) => f.num), [134], 'plus de stickerMessage nu : seulement l’enveloppe');
  const inner = ss.readFields(ss.readFields(top[0].data).find((f) => f.num === 1).data);
  const st = ss.readFields(inner.find((f) => f.num === 26).data);
  assert.ok(st.find((f) => f.num === 26).data.equals(audio), 'le son est dans stickerMessage.26');
  assert.ok(st.find((f) => f.num === 2).data.equals(sha), 'les champs du sticker sont conservés');
  assert.equal(msg.stickerMessage, sm, 'objet d’origine restauré (retries possibles)');
  assert.equal(entry.uses, 1);
  // Sticker ordinaire (non armé) et texte : inchangés
  const plain = ss.readFields(proto.Message.encode({ stickerMessage: { mimetype: 'image/webp', fileSha256: crypto.randomBytes(32) } }).finish());
  assert.deepEqual(plain.map((f) => f.num), [26]);
  assert.deepEqual(ss.readFields(proto.Message.encode({ conversation: 'salut' }).finish()).map((f) => f.num), [1]);
});

test('crochet : un auto-test raté désactive l’envoi natif (jamais de faux sticker sonore)', async () => {
  const bad = fakeProto(); bad.Message.StickerMessage.encode = () => new W(); // le sticker perd ses champs
  ss.setBaileysLoader(async () => ({ proto: bad, prepareWAMessageMedia: async () => ({}) }));
  const r = await ss.armSoundSticker({ waUploadToServer() {} }, Buffer.from('x'), Buffer.from('y'), 3);
  assert.equal(r.native, false); assert.match(r.reason, /auto-test/);
  ss.setBaileysLoader(async () => { throw new Error('Cannot find package'); });
  const r2 = await ss.armSoundSticker({}, Buffer.from('x'), Buffer.from('y'), 3);
  assert.equal(r2.native, false);
});

test('envoi natif armé : le son est téléversé puis lié à l’empreinte du sticker', async () => {
  const proto = fakeProto(); let uploaded;
  ss.setBaileysLoader(async () => ({ proto, prepareWAMessageMedia: async (c, o) => { uploaded = { c, o }; return { audioMessage: { url: 'https://mmg/x' } }; } }));
  const webp = crypto.randomBytes(100);
  const r = await ss.armSoundSticker({ waUploadToServer: () => {} }, webp, Buffer.from('ogg'), 4.2);
  assert.equal(r.native, true);
  assert.equal(uploaded.c.mimetype, 'audio/ogg; codecs=opus'); assert.equal(uploaded.c.seconds, 5); assert.equal(typeof uploaded.o.upload, 'function');
  const top = ss.readFields(proto.Message.encode({ stickerMessage: { mimetype: 'image/webp', fileSha256: crypto.createHash('sha256').update(webp).digest() } }).finish());
  assert.deepEqual(top.map((f) => f.num), [134]); assert.equal(r.entry.uses, 1);
});

// ---------- Fabrication réelle avec ffmpeg ----------
const hasFf = spawnSync('ffmpeg', ['-encoders']).stdout?.toString().match(/libopus/) && spawnSync('ffmpeg', ['-encoders']).stdout?.toString().match(/libwebp/);
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'ss-'));
const withSound = path.join(tmp, 'son.mp4'), silent = path.join(tmp, 'muet.mp4');
if (hasFf) {
  spawnSync('ffmpeg', ['-y', '-loglevel', 'error', '-f', 'lavfi', '-i', 'testsrc=size=320x240:rate=15', '-f', 'lavfi', '-i', 'sine=frequency=440:sample_rate=44100', '-t', '8', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-shortest', withSound]);
  spawnSync('ffmpeg', ['-y', '-loglevel', 'error', '-f', 'lavfi', '-i', 'testsrc=size=320x240:rate=15', '-t', '3', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', silent]);
}
const probe = (buf, ext) => { const f = path.join(tmp, 'p.' + ext); fs.writeFileSync(f, buf); return JSON.parse(spawnSync('ffprobe', ['-v', 'quiet', '-print_format', 'json', '-show_format', '-show_streams', f]).stdout.toString()); };

test('makeSoundSticker : webp animé 512×512 + ogg opus mono 48 kHz de même durée', { skip: !hasFf }, async () => {
  const r = await ss.makeSoundSticker(withSound, { secs: 4, pack: 'Pack', author: 'Moi' });
  const w = webpInfo(r.webp);
  assert.ok(w.animated, 'sticker animé'); assert.equal(w.width, 512); assert.equal(w.height, 512);
  assert.ok(r.webp.length < 1000 * 1024, 'taille raisonnable : ' + r.webp.length);
  const a = probe(r.ogg, 'ogg').streams[0];
  assert.equal(a.codec_name, 'opus'); assert.equal(Number(a.channels), 1); assert.equal(Number(a.sample_rate), 48000);
  const d = Number(probe(r.ogg, 'ogg').format.duration);
  assert.ok(Math.abs(d - 4) < 0.3, 'son ≈ 4 s, obtenu ' + d);
  assert.equal(r.secs, 4);
});

test('makeSoundSticker : plage début-fin et durée plafonnée par la vidéo', { skip: !hasFf }, async () => {
  const r = await ss.makeSoundSticker(withSound, { start: 2, secs: 5 });
  assert.ok(Math.abs(Number(probe(r.ogg, 'ogg').format.duration) - 5) < 0.3);
  const short = await ss.makeSoundSticker(withSound, { start: 6, secs: 10 });
  assert.ok(short.secs <= 2.1, 'plafonné à ce qui reste : ' + short.secs);
  await assert.rejects(ss.makeSoundSticker(withSound, { start: 20 }), /dépasse la durée/);
});

test('makeSoundSticker : vidéo sans son → message clair', { skip: !hasFf }, async () => {
  await assert.rejects(ss.makeSoundSticker(silent, {}), ss.NoAudioError);
});

// ---------- Commandes ----------
test('registre : .stickeraudio et ses alias existent, dans l’Atelier des Masques', () => {
  for (const n of ['stickeraudio', 'sa', 'stickersonore', 'soundsticker', 'stickerson', 'sonsticker']) assert.equal(find(n)?.name, 'stickeraudio', n);
  assert.equal(find('stickeraudio').cat, 'sticker');
});

const OWNER = '22872882664', SELF = OWNER + '@s.whatsapp.net', GROUP = '120363000000@g.us';
function fakeSock() {
  const log = []; let id = 0;
  return Object.assign(wrapSocket({
    sendMessage: async (jid, content, opts) => { log.push({ jid, content, opts }); return { key: { id: 'B' + ++id, remoteJid: jid, fromMe: true } }; },
    readMessages: async () => {}, sendPresenceUpdate: async () => {},
    groupMetadata: async () => ({ id: GROUP, subject: 'Les Clowns', participants: [{ id: SELF, admin: 'superadmin' }] }),
  }), { log });
}
let n = 0;
const ownerMsg = (text) => ({ key: { remoteJid: GROUP, fromMe: true, id: 'S' + ++n }, message: { conversation: text } });
const texts = (s) => s.log.filter((l) => l.content.text).map((l) => l.content.text);
const setup = () => { state.selfJid = SELF; Object.assign(db.data.global, { mode: 'discret', reponses: 'auto', masquer: false }); };

test('.stickeraudio sans vidéo : explique comment faire (et .sticker son retombe sur le sticker normal)', async () => {
  setup(); const s = fakeSock();
  await onMessage(s, ownerMsg('.stickeraudio'));
  assert.match(texts(s).join('\n'), /Envoie une vidéo avec la légende/);
  const s2 = fakeSock();
  await onMessage(s2, ownerMsg('.sticker son'));
  assert.match(texts(s2).join('\n'), /./, 'une réponse d’aide est donnée');
});

// ---------- Flux complet de la commande (contexte simulé, vraie vidéo) ----------
const mkCtx = (text, file) => {
  const out = []; let cleaned = 0;
  return { out, get cleaned() { return cleaned; }, text, args: text.split(/\s+/).filter(Boolean), db, sock: { waUploadToServer() {} }, isGroup: false,
    mediaFile: async () => (file ? { path: file, cleanup: () => { cleaned++; }, kind: 'video' } : null),
    media: async () => null, react: async () => {},
    send: async (content) => { out.push(content); if (content.sticker && ctxHook) ctxHook(content); },
    reply: async (t) => { out.push({ text: t }); } };
};
let ctxHook = null;

test('.stickeraudio : envoi natif réussi → UN seul message (le sticker sonore), pas de repli', { skip: !hasFf }, async () => {
  const proto = fakeProto();
  ss.setBaileysLoader(async () => ({ proto, prepareWAMessageMedia: async () => ({ audioMessage: { url: 'https://mmg/a' } }) }));
  // Simule ce que fait Baileys : encoder le message du sticker envoyé
  ctxHook = (content) => proto.Message.encode({ stickerMessage: { mimetype: 'image/webp', fileSha256: crypto.createHash('sha256').update(content.sticker).digest() } });
  const c = mkCtx('3', withSound);
  await find('stickeraudio').run(c);
  ctxHook = null;
  assert.equal(c.out.length, 1, JSON.stringify(c.out.map((o) => Object.keys(o))));
  assert.ok(Buffer.isBuffer(c.out[0].sticker)); assert.equal(c.out[0].isAnimated, true);
  assert.equal(c.cleaned, 1, 'fichier temporaire nettoyé');
});

test('.stickeraudio : envoi natif impossible → sticker + son séparé + explication (rien n’est perdu)', { skip: !hasFf }, async () => {
  ss.setBaileysLoader(async () => { throw new Error('Cannot find package'); });
  const c = mkCtx('3', withSound);
  await find('stickeraudio').run(c);
  assert.ok(c.out[0].sticker, 'le sticker part');
  assert.ok(c.out[1].audio && c.out[1].ptt === true && /opus/.test(c.out[1].mimetype), 'le son part à part');
  assert.match(c.out[2].text, /séparément/);
  assert.equal(c.cleaned, 1);
});

test('.stickeraudio separe : demande explicite → sticker + son, sans message d’excuse', { skip: !hasFf }, async () => {
  const c = mkCtx('separe 3', withSound);
  await find('stickeraudio').run(c);
  assert.equal(c.out.length, 2); assert.ok(c.out[0].sticker); assert.ok(c.out[1].audio);
});

test('.stickeraudio : vidéo sans son → 🔇 explication, rien n’est envoyé', { skip: !hasFf }, async () => {
  const c = mkCtx('', silent);
  await find('stickeraudio').run(c);
  assert.equal(c.out.length, 1); assert.match(c.out[0].text, /🔇.*pas de son/s); assert.equal(c.cleaned, 1);
});

test('.sticker son : même résultat que .stickeraudio (et .stickerrond son garde la forme ronde)', { skip: !hasFf }, async () => {
  ss.setBaileysLoader(async () => { throw new Error('Cannot find package'); });
  const c = mkCtx('son', withSound);
  await find('sticker').run(c);
  assert.ok(c.out[0].sticker && c.out[1].audio, '.sticker son → sticker + son');
  const r = mkCtx('son', withSound);
  await find('stickerrond').run(r);
  assert.ok(r.out[0].sticker);
});

test('crochet : si l’encodage du sticker échoue, le message part comme un sticker ordinaire (jamais d’envoi cassé)', () => {
  const proto = fakeProto(); ss.installSoundEncoder(proto);
  const sha = crypto.randomBytes(32); ss.registerSound(sha, Buffer.from('A'));
  const realEnc = proto.Message.StickerMessage.encode; let calls = 0;
  proto.Message.StickerMessage.encode = (...a) => { if (calls++ === 0) throw new Error('boom'); return realEnc(...a); };
  const top = ss.readFields(proto.Message.encode({ stickerMessage: { mimetype: 'image/webp', fileSha256: sha } }).finish());
  assert.deepEqual(top.map((f) => f.num), [26], 'sticker ordinaire');
});

test('.stickeraudio : l’envoi natif plante → on retente en sticker ordinaire + son séparé + explication', { skip: !hasFf }, async () => {
  const proto = fakeProto();
  ss.setBaileysLoader(async () => ({ proto, prepareWAMessageMedia: async () => ({ audioMessage: { url: 'https://mmg/a' } }) }));
  const c = mkCtx('3', withSound); let n = 0; const real = c.send;
  c.send = async (content) => { if (content.sticker && n++ === 0) throw new Error('Connection Closed'); return real(content); };
  await find('stickeraudio').run(c);
  assert.ok(c.out[0].sticker, 'sticker renvoyé après l’échec');
  assert.ok(c.out[1].audio, 'son à part');
  assert.match(c.out[2].text, /envoi refusé.*Connection Closed/s);
  assert.equal(ss.pendingCount() >= 0, true);
});

test('.stickeraudiotest : rapport complet (repli quand Baileys est absent)', { skip: !hasFf }, async () => {
  ss.setBaileysLoader(async () => { throw new Error('Cannot find package'); });
  const c = mkCtx('', null);
  await find('stickeraudiotest').run(c);
  const rep = c.out.at(-1).text;
  assert.match(rep, /✅ ffmpeg : libopus/); assert.match(rep, /✅ ffmpeg : libwebp/); assert.match(rep, /❌ Format natif/);
  assert.match(rep, /✅ Fabrication : 3 s/); assert.match(rep, /⚠️ Envoi natif impossible/);
  assert.ok(c.out[0].sticker && c.out[1].audio, 'sticker + son de test envoyés');
});

test('.stickeraudiotest : tout va bien → « Envoi natif : sticker sonore envoyé »', { skip: !hasFf }, async () => {
  const proto = fakeProto();
  ss.setBaileysLoader(async () => ({ proto, prepareWAMessageMedia: async () => ({ audioMessage: { url: 'https://mmg/a' } }) }));
  ctxHook = (content) => proto.Message.encode({ stickerMessage: { mimetype: 'image/webp', fileSha256: crypto.createHash('sha256').update(content.sticker).digest() } });
  const c = mkCtx('', null);
  await find('stickeraudiotest').run(c);
  ctxHook = null;
  const rep = c.out.at(-1).text;
  assert.match(rep, /✅ Format natif/); assert.match(rep, /✅ Envoi natif : sticker sonore envoyé/);
  assert.equal(c.out.filter((o) => o.sticker).length, 1); assert.equal(c.out.filter((o) => o.audio).length, 0);
});

test('registre : .stickeraudiotest est réservé au propriétaire', () => {
  assert.equal(find('stickeraudiotest').owner, true);
  assert.equal(find('satest').name, 'stickeraudiotest');
});
