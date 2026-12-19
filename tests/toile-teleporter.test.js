process.env.DATA_FILE = '/tmp/spider-test-tp-' + process.pid + '.json';
import test from 'node:test';
import assert from 'node:assert/strict';
await import('../commands/index.js');
const { find } = await import('../lib/core.js');
const { numOf } = await import('../lib/helpers.js');

const BOT = '22899999999', M1 = '33611110001', M2 = '33611110002';
function ctx(text, { info = { subject: 'Nouvelle Toile' }, fail = false } = {}) {
  const out = [];
  return {
    out, text, prefix: '.', botNum: BOT,
    meta: { subject: 'Ancien groupe', participants: [{ id: BOT + '@s.whatsapp.net' }, { id: M1 + '@s.whatsapp.net' }, { id: M2 + '@s.whatsapp.net' }] },
    sock: { groupGetInviteInfo: async () => { if (fail) throw new Error('bad invite'); return info; } },
    reply: async (t, opts) => { out.push({ t, opts }); return { key: {} }; },
  };
}

test('.teleporter sans lien : demande le lien, ne tague personne', async () => {
  const c = ctx('');
  await find('teleporter').run(c);
  assert.match(c.out[0].t, /Donne le lien du groupe de destination/);
  assert.equal(c.out.length, 1);
});

test('.teleporter avec lien valide : invite (tague) tout le monde SAUF le bot, aucun ajout forcé', async () => {
  const c = ctx('https://chat.whatsapp.com/ABCDEFghij123 Venez voir !');
  await find('teleporter').run(c);
  assert.equal(c.out.length, 1);
  assert.match(c.out[0].t, /Téléportation vers « Nouvelle Toile »/);
  assert.match(c.out[0].t, /Venez voir !/);
  assert.match(c.out[0].t, /chat\.whatsapp\.com\/ABCDEFghij123/);
  const mentioned = c.out[0].opts.mentions.map(numOf);
  assert.deepEqual(mentioned.sort(), [M1, M2].sort(), 'le bot ne se mentionne pas lui-même');
  assert.ok(!('groupParticipantsUpdate' in c.sock), 'aucune tentative d’ajout direct : pas de bulk-add');
});

test('.teleporter : lien invalide/expiré → message clair, rien envoyé aux membres', async () => {
  const c = ctx('https://chat.whatsapp.com/XXXXXXXXXX00', { fail: true });
  await find('teleporter').run(c);
  assert.equal(c.out.length, 1);
  assert.match(c.out[0].t, /invalide, expiré/);
});

test('.teleporter : sans message perso, utilise la phrase par défaut', async () => {
  const c = ctx('https://chat.whatsapp.com/ABCDEFghij123');
  await find('teleporter').run(c);
  assert.match(c.out[0].t, /La toile s.*étend/);
});

test('registre : .teleporter ne propose jamais groupParticipantsUpdate dans son code (pas d’ajout de masse)', async () => {
  const fs = await import('node:fs');
  const src = fs.readFileSync(new URL('../commands/toile.js', import.meta.url), 'utf8');
  const block = src.slice(src.indexOf("A('teleporter'"), src.indexOf("G('chuchoter'"));
  assert.ok(!/groupParticipantsUpdate/.test(block), 'téléporter ne doit jamais ajouter de force');
});
