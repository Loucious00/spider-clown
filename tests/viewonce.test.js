process.env.DATA_FILE = '/tmp/spider-test-vv-' + process.pid + '.json';
import test from 'node:test';
import assert from 'node:assert/strict';
await import('../commands/index.js');
const { onMessage, state, wrapSocket } = await import('../lib/engine.js');
const { db } = await import('../lib/db.js');
const { findQuotedViewOnce, rememberViewOnce, clearViewOnceStore } = await import('../lib/viewonce.js');

const OWNER = '22872882664', SELF = OWNER + '@s.whatsapp.net', GROUP = '120363000000@g.us', FRIEND = '33611110001@s.whatsapp.net';
function fakeSock() {
  const log = []; let id = 0;
  return Object.assign(wrapSocket({
    sendMessage: async (jid, content, opts) => { log.push({ jid, content, opts }); return { key: { id: 'B' + ++id, remoteJid: jid, fromMe: true } }; },
    readMessages: async () => {}, sendPresenceUpdate: async () => {},
    groupMetadata: async () => ({ id: GROUP, subject: 'Les Clowns', participants: [{ id: SELF, admin: 'superadmin' }, { id: FRIEND }] }),
  }), { log });
}
const reset = () => { clearViewOnceStore(); state.selfJid = SELF; Object.assign(db.data.global, { mode: 'discret', reponses: 'auto', masquer: false, antivvAll: false, antivvTarget: 'owner', antivvMe: false, vvReply: false }); };
let n = 0;
const vvText = (t) => ({ viewOnceMessageV2: { message: { extendedTextMessage: { text: t } } } });
const vvImage = (keys) => ({ viewOnceMessageV2: { message: { imageMessage: { mimetype: 'image/jpeg', viewOnce: true, ...(keys ? { mediaKey: Buffer.from('k'), directPath: '/v/x' } : {}) } } } });
const ownerCmd = (text, quoted, stanza = 'Q1') => ({ key: { remoteJid: GROUP, fromMe: true, id: 'O' + ++n }, message: { extendedTextMessage: { text, contextInfo: { quotedMessage: quoted, stanzaId: stanza, participant: FRIEND } } } });
const texts = (s, to) => s.log.filter((l) => (!to || l.jid === to) && (l.content.text || l.content.caption)).map((l) => l.content.text || l.content.caption);

test('anti vue unique : contenu absent → le proprio est prévenu, avec la parade, sans tentative de téléchargement', async () => {
  reset(); db.data.global.antivvAll = true; const s = fakeSock();
  await onMessage(s, { key: { remoteJid: GROUP, fromMe: false, id: 'V' + ++n, participant: FRIEND }, message: vvImage(false) });
  const t = texts(s, SELF).join('\n');
  assert.match(t, /Vue unique reçue/); assert.match(t, /\.vv/);
  assert.ok(!/capture ratée/i.test(t), 'pas de faux « capture ratée »');
  assert.ok(!s.log.some((l) => l.jid === GROUP));
});

test('anti vue unique : vue unique TEXTE lisible → copiée chez le proprio', async () => {
  reset(); db.data.global.antivvAll = true; const s = fakeSock();
  await onMessage(s, { key: { remoteJid: GROUP, fromMe: false, id: 'V' + ++n, participant: FRIEND }, message: vvText('rendez-vous à 20h') });
  assert.match(texts(s, SELF).join('\n'), /rendez-vous à 20h/);
  assert.equal(db.data.vvLog.at(-1).kind, 'extendedText');
});

test('.vv : révèle la vue unique citée (copie complète dans la réponse du proprio)', async () => {
  reset(); const s = fakeSock();
  await onMessage(s, ownerCmd('.vv', vvText('code 4521')));
  assert.match(texts(s).join('\n'), /code 4521/);
});

test('.vvmoi : envoie dans le privé du proprio', async () => {
  reset(); const s = fakeSock();
  await onMessage(s, ownerCmd('.vvmoi', vvText('secret perso')));
  assert.match(texts(s, SELF).join('\n'), /secret perso/);
});

test('.vv : copie citée sans clés mais message d’origine en mémoire → retrouvé via le magasin', () => {
  reset();
  rememberViewOnce({ remoteJid: GROUP, id: 'STORE1', participant: FRIEND }, vvImage(true));
  const c = { jid: GROUP, ownerJid: SELF };
  const r = findQuotedViewOnce(c, { quoted: vvImage(false), quotedStanza: 'STORE1', quotedParticipant: FRIEND });
  assert.ok(r.found && r.found.keys, 'doit utiliser l’original du magasin');
  const none = findQuotedViewOnce(c, { quoted: vvImage(false), quotedStanza: 'INCONNU', quotedParticipant: FRIEND });
  assert.equal(none.found, null); assert.equal(none.reason, 'nokeys');
});

test('.vv : explications claires (pas de réponse / pas une vue unique / illisible)', async () => {
  reset(); let s = fakeSock();
  await onMessage(s, { key: { remoteJid: GROUP, fromMe: true, id: 'O' + ++n }, message: { conversation: '.vv' } });
  assert.match(texts(s).join('\n'), /Réponds à une vue unique/);
  s = fakeSock();
  await onMessage(s, ownerCmd('.vv', { conversation: 'salut' }));
  assert.match(texts(s).join('\n'), /ni une vue unique, ni un média/);
  s = fakeSock();
  await onMessage(s, ownerCmd('.vv', vvImage(false), 'ABSENT'));
  assert.match(texts(s).join('\n'), /pas lisible par le bot/);
});

test('.vvreponse on : une réponse quelconque à une vue unique la copie dans le privé', async () => {
  reset(); const s = fakeSock();
  await onMessage(s, ownerCmd('.vvreponse on', undefined));
  assert.equal(db.data.global.vvReply, true);
  const s2 = fakeSock();
  await onMessage(s2, ownerCmd('haha ok', vvText('blague privée')));
  assert.match(texts(s2, SELF).join('\n'), /blague privée/);
  db.data.global.vvReply = false;
  const s3 = fakeSock();
  await onMessage(s3, ownerCmd('haha ok', vvText('autre')));
  assert.equal(texts(s3, SELF).filter((t) => /autre/.test(t)).length, 0, 'désactivé : rien copié');
});
