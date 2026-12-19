process.env.DATA_FILE = '/tmp/spider-brain-test-' + process.pid + '.json';
import test from 'node:test';
import assert from 'node:assert/strict';
await import('../commands/index.js');
const { registry, find } = await import('../lib/core.js');
const { db } = await import('../lib/db.js');
const { detect, spiderTalk, cfg } = await import('../lib/spider-brain.js');

const ctx = (args = []) => { const out = []; const push = async (x) => out.push(x);
  return { out, args, text: args.join(' '), jid: 'g@g.us', num: '1', botNum: '9', isGroup: true, isAdmin: true, db, user: db.user('1'), chat: db.chat('g@g.us'), meta: { participants: [{ id: '1@s.whatsapp.net' }] }, info: { mentions: [] }, m: {}, targets: () => [], reply: push, send: push, react: push, sock: { sendMessage: async (j, x) => out.push(x) } }; };

test('toutes les commandes demandées existent', () => {
  for (const n of 'menu help ping info owner runtime blague roast insulte citation fact 8ball drip flirt meme humeur ego nouchi clown personality resetmood profile rank level xp top rep welcome goodbye tagall groupinfo linkgroup ban unban kick promote demote mute unmute warn warnings prefix autoreact antilink antispam autoreply setname setbio'.split(' ')) assert.ok(find(n), n);
});
test('les nouvelles commandes répondent', async () => {
  for (const d of [...registry.values()].filter((x) => x.cat === 'spider')) { const c = ctx(); await d.run(c); assert.ok(c.out.length, d.name); }
});
test('compréhension', () => {
  assert.equal(detect('Salut'), 'salut'); assert.equal(detect('je suis mort de rire'), 'blague');
  assert.equal(detect('mon père est malade'), 'serieux'); assert.equal(detect('tu es con'), 'insulte');
});
test('silencieux par défaut, répond quand on l’active et qu’on lui parle', async () => {
  const c = ctx(); delete c.chat.spider;
  assert.equal(await spiderTalk(c, 'salut spider'), false);
  cfg(c.chat).mode = 'mention';
  assert.equal(await spiderTalk(c, 'salut tout le monde'), false);
  assert.equal(await spiderTalk(c, 'salut spider'), true);
  assert.ok(c.out.at(-1).text);
});
