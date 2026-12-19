process.env.DATA_FILE = '/tmp/spider-test-purge-' + process.pid + '.json';
import test from 'node:test';
import assert from 'node:assert/strict';
await import('../commands/index.js');
const { find } = await import('../lib/core.js');
const { numOf } = await import('../lib/helpers.js');

const OWNER = '22872882664', MEMBER1 = '33611110001', MEMBER2 = '33611110002', ADMIN2 = '33611110003', BOT = '22899999999';
function ctx({ confirmTous = '' } = {}) {
  const parts = [
    { id: BOT + '@s.whatsapp.net', admin: 'superadmin' },
    { id: OWNER + '@s.whatsapp.net', admin: 'admin' },
    { id: ADMIN2 + '@s.whatsapp.net', admin: 'admin' },
    { id: MEMBER1 + '@s.whatsapp.net' },
    { id: MEMBER2 + '@s.whatsapp.net' },
  ];
  const out = [];
  let removed = [];
  return {
    out, get removedJids() { return removed; },
    text: confirmTous, prefix: '.', botNum: BOT, num: OWNER,
    meta: { subject: 'Les Clowns', owner: OWNER + '@s.whatsapp.net', participants: parts },
    adminNums: new Set([OWNER, ADMIN2]),
    sock: { groupParticipantsUpdate: async (jid, jids, action) => { removed = removed.concat(jids.map((j) => [j, action])); return jids.map((j) => ({ jid: j, status: '200' })); } },
    reply: async (t) => { out.push(t); return { key: {} }; },
  };
}

test('.purger sans confirmer : avertit, compte juste, ne touche à rien', async () => {
  const c = ctx();
  await find('purger').run(c);
  assert.match(c.out[0], /⚠️.*Purge totale/s);
  assert.match(c.out[0], /2 membre\(s\) seraient éjectés sur 5/);
  assert.match(c.out[0], /purger confirmer/);
  assert.equal(c.removedJids.length, 0, 'rien n’est supprimé avant confirmation');
});

test('.purger confirmer : éjecte les non-admins, épargne bot/créateur/admins/toi', async () => {
  const c = ctx({ confirmTous: 'confirmer' });
  await find('purger').run(c);
  const jids = c.removedJids.map(([j]) => numOf(j));
  assert.deepEqual(jids.sort(), [MEMBER1, MEMBER2].sort());
  assert.match(c.out.at(-1), /2 membre\(s\) éjecté\(s\)/);
});

test('.purger confirmer tous : inclut aussi les admins (mais jamais le bot ni le créateur)', async () => {
  const c = ctx({ confirmTous: 'confirmer tous' });
  await find('purger').run(c);
  const jids = c.removedJids.map(([j]) => numOf(j));
  assert.ok(jids.includes(ADMIN2), 'admin2 inclus avec « tous »');
  assert.ok(!jids.includes(BOT) && !jids.includes(OWNER), 'bot et créateur jamais touchés');
});

test('.purger : rien à faire si seuls bot/créateur/admins/toi restent', async () => {
  const c = ctx({ confirmTous: 'confirmer' });
  c.meta.participants = c.meta.participants.filter((p) => numOf(p.id) !== MEMBER1 && numOf(p.id) !== MEMBER2);
  await find('purger').run(c);
  assert.match(c.out[0], /Personne à purger/);
});

test('registre : .purger est group+admin+botAdmin (comme .balancer)', () => {
  const d = find('purger');
  assert.equal(d.group, true); assert.equal(d.admin, true); assert.equal(d.botAdmin, true);
});
