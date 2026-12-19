// .play (annonce puis son), WCG et Mot Chrono : parties jouées avec de faux messages, sans WhatsApp ni YouTube
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import assert from 'node:assert/strict';

// Faux yt-dlp : répond comme le vrai à la recherche puis au téléchargement, et note ce qu’on lui demande
const bac = fs.mkdtempSync(path.join(os.tmpdir(), 'spider-nouv-'));
const journal = path.join(bac, 'appels.txt');
fs.writeFileSync(path.join(bac, 'yt-dlp'), `#!/usr/bin/env node
const fs = require('fs');
const a = process.argv.slice(2);
fs.appendFileSync(process.env.YTDLP_LOG, JSON.stringify(a) + '\\n');
if (a.includes('--flat-playlist')) {
  if (a.at(-1).includes('panne')) { console.error('ERROR: recherche impossible'); process.exit(1); }
  console.log(JSON.stringify({ id: 'abc', title: 'Sommet du chaos', duration: 90, view_count: 237172, channel: 'keraconstantine', url: 'https://8.8.8.8/watch?v=abc', thumbnails: [{ url: 'https://8.8.8.8/pochette.jpg' }] }));
} else {
  fs.writeFileSync(a[a.indexOf('-o') + 1].replace('%(ext)s', 'mp3'), 'son');
  console.log('Sommet du chaos');
}
`, { mode: 0o755 });
process.env.YTDLP_PATH = path.join(bac, 'yt-dlp');
process.env.YTDLP_LOG = journal;
process.env.DATA_FILE = path.join(bac, 'db.json');
globalThis.fetch = async (u) => {
  if (String(u) === 'https://8.8.8.8/pochette.jpg') return new Response(Buffer.from('image'), { headers: { 'content-type': 'image/jpeg' } });
  throw new Error('pas de réseau dans les tests');
};

await import('../commands/index.js');
const { onMessage, state, wrapSocket } = await import('../lib/engine.js');
const { sessions, createSession, ioFor, endSession } = await import('../lib/games/engine.js');
const { wcg, motchrono } = await import('../lib/games/mots.js');
const { db } = await import('../lib/db.js');
const { caps } = await import('../lib/theme.js');

const OWNER = '22872882664', SELF = OWNER + '@s.whatsapp.net', GROUP = '120363000000@g.us';
const P = (n) => `336111100${n}@s.whatsapp.net`;
state.selfJid = SELF;
Object.assign(db.data.global, { mode: 'discret', reponses: 'chat', masquer: false, police: 'off' });

function fauxSock() {
  const log = []; let id = 0;
  return wrapSocket({
    log,
    sendMessage: async (jid, content) => { log.push({ jid, content }); return { key: { id: 'B' + ++id, remoteJid: jid, fromMe: true } }; },
    readMessages: async () => {}, sendPresenceUpdate: async () => {},
    groupMetadata: async () => ({ id: GROUP, subject: 'Test', desc: '', owner: SELF, participants: [{ id: SELF, admin: 'superadmin' }, { id: P(1) }, { id: P(2) }] }),
  });
}
let n = 0;
const msg = (texte, de) => ({ key: { remoteJid: GROUP, fromMe: !de, id: 'M' + ++n, participant: de }, message: { conversation: texte }, pushName: 'Test' });
const pause = (ms) => new Promise((r) => setTimeout(r, ms));
async function attendre(condition, ms = 8000) { const t = Date.now(); while (!condition()) { if (Date.now() - t > ms) throw new Error('délai dépassé'); await pause(5); } }
const textes = (sock) => sock.log.map((l) => l.content.text || l.content.caption || '').join('\n');
const envois = (sock) => sock.log.filter((l) => l.content.text || l.content.image || l.content.audio);

test('.play : une seule annonce (pochette, informations, attente), puis le son', async () => {
  const sock = fauxSock();
  await onMessage(sock, msg('.play je règne au sommet du chaos'));
  await attendre(() => sock.log.some((l) => l.content.audio));
  const [annonce, son, ...reste] = envois(sock);
  assert.ok(annonce.content.image, 'la pochette arrive en premier');
  for (const morceau of ['Sommet du chaos', '1:30', '237 172', 'keraconstantine', caps('Statut'), '⏳']) assert.ok(annonce.content.caption.includes(morceau), morceau);
  assert.ok(son.content.audio, 'puis le son');
  assert.equal(reste.length, 0, 'rien d’autre');
  const appels = fs.readFileSync(journal, 'utf8').trim().split('\n').map(JSON.parse);
  assert.equal(appels.at(-1).at(-1), 'https://8.8.8.8/watch?v=abc', 'on télécharge le morceau annoncé');
});

test('.play : si les informations sont indisponibles, le son arrive quand même', async () => {
  const sock = fauxSock();
  await onMessage(sock, msg('.play panne'));
  await attendre(() => sock.log.some((l) => l.content.audio));
  assert.match(envois(sock)[0].content.text, /⏳/);
});

test('WCG : « join », chaîne de lettres, refus, élimination au temps, victoire', async () => {
  const sock = fauxSock();
  await onMessage(sock, msg('.wcg'));
  const s = sessions.get(GROUP);
  assert.equal(s.phase, 'lobby');
  assert.match(textes(sock), /join/);
  await onMessage(sock, msg('join', P(1)));
  await onMessage(sock, msg('join', P(1)));
  assert.match(textes(sock), /déjà inscrit/);
  await onMessage(sock, msg('Join', P(2)));
  assert.equal(s.players.length, 3);
  s.speed = 0.02; // 40 s deviennent 0,8 s
  await onMessage(sock, msg('.lancerjeu'));
  const st = s.state;
  await onMessage(sock, msg(st.lettre + 'arole'));            // l’hôte
  assert.equal(st.lettre, 'e', 'la dernière lettre devient la suivante');
  await onMessage(sock, msg('bateau', P(1)));
  assert.match(textes(sock), /doit commencer par \*E\*/);
  await onMessage(sock, msg('ecole', P(1)));
  await onMessage(sock, msg('ecole', P(2)));
  assert.match(textes(sock), /déjà utilisé/);
  await attendre(() => !sessions.has(GROUP));                  // J2 puis l’hôte ne répondent pas
  const fin = textes(sock);
  assert.match(fin, /@3361111001 gagne la partie/);
  assert.match(fin, /Mots joués : 2/);
});

test('WCG : les mots s’allongent et le temps baisse, avec des limites', () => {
  const regle = (mots) => wcg.regle({ mots, vivants: [0, 1, 2] });
  assert.deepEqual(regle(0), { min: 3, ms: 40000 });
  assert.deepEqual(regle(3), { min: 4, ms: 35000 });
  assert.deepEqual(regle(60), { min: 8, ms: 20000 });
});

const partie = (jeu, nombre, speed) => {
  const sock = fauxSock();
  const joueurs = Array.from({ length: nombre }, (_, i) => ({ id: `3370000000${i}`, jid: `3370000000${i}@s.whatsapp.net`, ids: new Set([`3370000000${i}`]) }));
  const s = createSession({ sock, chat: `${Math.random()}@g.us`, def: jeu, host: joueurs[0] });
  s.players = joueurs; s.speed = speed;
  return { s, sock, io: ioFor(s) };
};

test('Mot Chrono : même lettre, chacun son tour, le temps diminue, le dernier gagne', async () => {
  const { s, sock, io } = partie(motchrono, 2, 0.02);
  s.phase = 'play';
  await motchrono.start(s, io);
  const lettre = s.state.lettre, dernier = () => sock.log.at(-1).content.text;
  assert.match(dernier(), /20 s/);
  assert.equal(await motchrono.text(s, { text: lettre + 'arole' }, io, 1), false, 'pas son tour');
  await motchrono.text(s, { text: lettre + 'arole' }, io, 0);
  assert.match(dernier(), /19 s/);
  await motchrono.text(s, { text: lettre + 'oro' }, io, 1);
  assert.match(dernier(), /18 s/);
  assert.equal(s.state.lettre, lettre);
  await attendre(() => !sessions.has(s.chat));
  assert.match(textes(sock), /@33700000001 gagne la partie/);
});

test('salle d’attente : départ automatique à 2, annulation si on est seul', async () => {
  const deux = partie(wcg, 2, 0.001);
  await wcg.onLobby(deux.s, deux.io);
  await attendre(() => deux.s.phase === 'play');
  endSession(deux.s);
  const seul = partie(motchrono, 1, 0.001);
  await motchrono.onLobby(seul.s, seul.io);
  await attendre(() => !sessions.has(seul.s.chat));
  assert.match(textes(seul.sock), /annulée/);
});

test.after(() => { for (const s of [...sessions.values()]) endSession(s); fs.rmSync(bac, { recursive: true, force: true }); });
