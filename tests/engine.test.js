process.env.DATA_FILE = '/tmp/spider-test-db-' + process.pid + '.json';
import test from 'node:test';
import assert from 'node:assert/strict';
await import('../commands/index.js');
const { onMessage, state, wrapSocket } = await import('../lib/engine.js');
const { sessions } = await import('../lib/games/engine.js');
const { db } = await import('../lib/db.js');

const OWNER = '22872882664', SELF = OWNER + '@s.whatsapp.net', GROUP = '120363000000@g.us';
const P = (n) => `336111100${n}@s.whatsapp.net`;
function fakeSock() {
  const log = []; let id = 0;
  const sock = {
    log,
    sendMessage: async (jid, content, opts) => { const r = { key: { id: 'B' + ++id, remoteJid: jid, fromMe: true } }; log.push({ jid, content, opts }); return r; },
    readMessages: async () => {}, sendPresenceUpdate: async () => {},
    groupMetadata: async () => ({ id: GROUP, subject: 'Les Clowns', desc: '', owner: SELF, participants: [{ id: SELF, admin: 'superadmin' }, { id: P(1) }, { id: P(2) }, { id: P(3) }] }),
  };
  return wrapSocket(sock);
}
state.selfJid = SELF;
let n = 0;
const msg = (jid, text, { from, fromMe = false } = {}) => ({ key: { remoteJid: jid, fromMe, id: 'M' + ++n, participant: jid.endsWith('@g.us') ? (fromMe ? undefined : from) : undefined }, message: { conversation: text }, pushName: 'Test' });
const reset = () => { db.data.global.mode = 'discret'; db.data.global.reponses = 'auto'; db.data.global.masquer = true; db.data.global.farce = 2; db.data.global.theme = 'spider'; };
const texts = (sock, to) => sock.log.filter((l) => (!to || l.jid === to) && (l.content.text || l.content.caption)).map((l) => l.content.text || l.content.caption);

test('discret : un inconnu qui tape une commande n’obtient AUCUNE réponse', async () => {
  reset(); const s = fakeSock();
  for (const cmdText of ['.menu', '.ping', '.ia salut', '.rejoindre', '.jeux', '.commandeinconnue']) await onMessage(s, msg(GROUP, cmdText, { from: P(1) }));
  assert.equal(s.log.length, 0, 'le bot doit rester muet : ' + JSON.stringify(s.log.map((l) => l.content.text)));
});
test('discret : le proprio tape .ping dans un groupe → réponse chez lui (privé), commande supprimée', async () => {
  reset(); const s = fakeSock();
  await onMessage(s, msg(GROUP, '.ping', { fromMe: true }));
  const sent = s.log.filter((l) => l.content.text && /Pong|🏓/.test(l.content.text));
  assert.ok(sent.length >= 1);
  assert.ok(sent.every((l) => l.jid === SELF), 'réponses envoyées à soi-même, pas au groupe');
  assert.ok(s.log.some((l) => l.jid === GROUP && l.content.delete), 'la commande doit être supprimée du groupe');
  assert.ok(!s.log.some((l) => l.jid === GROUP && l.content.text), 'rien de visible dans le groupe');
});
test('flag -ici : le résultat reste dans le groupe', async () => {
  reset(); const s = fakeSock();
  await onMessage(s, msg(GROUP, '.uptime -ici', { fromMe: true }));
  assert.ok(s.log.some((l) => l.jid === GROUP && /Debout/.test(l.content.text || '')));
});
test('.reponses chat puis .masquer off : tout dans le chat, commande conservée', async () => {
  reset(); const s = fakeSock();
  await onMessage(s, msg(GROUP, '.reponses chat', { fromMe: true }));
  await onMessage(s, msg(GROUP, '.masquer off', { fromMe: true }));
  s.log.length = 0;
  await onMessage(s, msg(GROUP, '.uptime', { fromMe: true }));
  assert.ok(s.log.some((l) => l.jid === GROUP && /Debout/.test(l.content.text || '')));
  assert.ok(!s.log.some((l) => l.content.delete));
  reset();
});
test('menu : liste toutes les catégories et chaque page de catégorie reste lisible', async () => {
  reset(); db.data.global.reponses = 'chat'; const s = fakeSock();
  await onMessage(s, msg(GROUP, '.menu', { fromMe: true }));
  const main = texts(s).join('\n'); const { caps } = await import('../lib/theme.js'); for (const n of ['La Toile', 'Chapiteau des Jeux', 'Dojo Otaku']) assert.ok(main.includes(caps(n)), n);
  const { CATS } = await import('../lib/core.js');
  for (const k of Object.keys(CATS)) {
    s.log.length = 0; await onMessage(s, msg(GROUP, `.menu ${k}`, { fromMe: true }));
    const t = texts(s)[0]; assert.ok(t && t.length > 40, 'menu ' + k); assert.ok(t.length < 4000, `menu ${k} trop long : ${t.length}`);
    const pages = Number(/page \d+\/(\d+)/.exec(t)?.[1] || 1);
    for (let p = 2; p <= pages; p++) { s.log.length = 0; await onMessage(s, msg(GROUP, `.menu ${k} ${p}`, { fromMe: true })); assert.ok(texts(s)[0].length < 4000); }
  }
  reset();
});
test('thème : .theme venom change le rendu, .farce 0 rend sérieux', async () => {
  reset(); db.data.global.reponses = 'chat'; const s = fakeSock();
  await onMessage(s, msg(GROUP, '.theme venom', { fromMe: true }));
  assert.equal(db.data.global.theme, 'venom'); assert.match(texts(s).join('\n'), /appliqué/);
  await onMessage(s, msg(GROUP, '.farce 0', { fromMe: true }));
  assert.equal(db.data.global.farce, 0);
  s.log.length = 0; await onMessage(s, msg(GROUP, '.theme nimportequoi', { fromMe: true })); assert.match(texts(s)[0], /inconnu/);
  reset();
});
test('mode public : un inconnu peut utiliser les commandes libres, pas les commandes proprio', async () => {
  reset(); db.data.global.mode = 'public'; const s = fakeSock();
  await onMessage(s, msg(GROUP, '.uptime', { from: P(11) })); assert.ok(texts(s).some((t) => /Debout/.test(t)));
  s.log.length = 0; await onMessage(s, msg(GROUP, '.mode discret', { from: P(12) })); assert.match(texts(s)[0], /proprio|Réservé|Zone/i); assert.equal(db.data.global.mode, 'public');
  reset();
});
test('premium : un utilisateur premium est servi en mode discret, pas les autres', async () => {
  reset(); const s = fakeSock();
  db.data.premium['33611110013'] = 0;
  await onMessage(s, msg(GROUP, '.uptime', { from: P(13) }));
  assert.ok(texts(s).some((t) => /Debout/.test(t)), 'le premium obtient une réponse');
  s.log.length = 0; await onMessage(s, msg(GROUP, '.uptime', { from: P(14) })); assert.equal(s.log.length, 0);
  delete db.data.premium['33611110013'];
});
test('premium : commande premium refusée à un non-premium en mode public', async () => {
  reset(); db.data.global.mode = 'public'; const s = fakeSock();
  await onMessage(s, msg(GROUP, '.imaginelogo un chat', { from: P(2) })); assert.match(texts(s)[0], /premium/i);
  reset();
});
test('jeu : parcours complet de morpion lancé par le proprio, joué par des inconnus', async () => {
  sessions.clear(); reset(); db.data.global.reponses = 'chat'; const s = fakeSock();
  await onMessage(s, msg(GROUP, '.jouer morpion', { fromMe: true }));
  assert.ok(sessions.has(GROUP));
  s.log.length = 0;
  await onMessage(s, msg(GROUP, '.rejoindre', { from: P(20) })); // 2 joueurs → démarre
  assert.equal(sessions.get(GROUP).phase, 'play');
  const moves = [[SELF, 5, true], [P(20), 1], [SELF, 3, true], [P(20), 7], [SELF, 4, true]];
  // l'hôte (proprio) est joueur 0 ; P(1) joueur 1
  for (const [who, k, me] of moves) await onMessage(s, me ? msg(GROUP, String(k), { fromMe: true }) : msg(GROUP, String(k), { from: who }));
  const t = texts(s).join('\n');
  assert.match(t, /MORPION/); assert.ok(/gagne|Égalité|à toi/.test(t));
  sessions.get(GROUP) && sessions.delete(GROUP);
  reset();
});
test('jeu : un inconnu ne peut PAS lancer de partie (mode discret) ; .jeuxouverts on l’autorise', async () => {
  sessions.clear(); reset(); const s = fakeSock();
  await onMessage(s, msg(GROUP, '.jouer uno', { from: P(21) })); assert.equal(sessions.has(GROUP), false); assert.equal(s.log.length, 0);
  db.data.global.jeuxOuverts = true; db.data.global.mode = 'public';
  await onMessage(s, msg(GROUP, '.jouer uno', { from: P(22) })); assert.equal(sessions.has(GROUP), true);
  sessions.delete(GROUP); db.data.global.jeuxOuverts = false; reset();
});
test('le bot ne réagit jamais à ses propres messages (pas de boucle)', async () => {
  reset(); db.data.global.reponses = 'chat'; db.data.global.masquer = false; const s = fakeSock();
  await onMessage(s, msg(GROUP, '.uptime', { fromMe: true }));
  const before = s.log.length;
  // On rejoue les messages envoyés par le bot comme s'ils arrivaient dans la boîte de réception
  for (const l of [...s.log]) if (l.content.text) await onMessage(s, { key: { remoteJid: l.jid, fromMe: true, id: 'B1' }, message: { conversation: l.content.text } });
  assert.equal(s.log.length, before);
  reset();
});
test('anti vue unique : copie vers le proprio quand antivvAll est actif', async () => {
  reset(); db.data.global.antivvAll = true; const s = fakeSock();
  const { download } = await import('../lib/wa.js');
  // Sans Baileys installé, le téléchargement échoue : on vérifie seulement l'absence de plantage et de fuite dans le groupe
  await onMessage(s, { key: { remoteJid: GROUP, fromMe: false, id: 'VV1', participant: P(1) }, message: { viewOnceMessageV2: { message: { imageMessage: { mimetype: 'image/jpeg', viewOnce: true } } } } });
  assert.ok(!s.log.some((l) => l.jid === GROUP && l.content.image));
  db.data.global.antivvAll = false;
});
test('résolution du proprio via numéro (hors fromMe)', async () => {
  reset(); db.data.global.reponses = 'chat'; const s = fakeSock();
  await onMessage(s, msg(GROUP, '.uptime', { from: SELF })); // participant = numéro proprio
  assert.ok(texts(s).some((t) => /Debout/.test(t)));
});
