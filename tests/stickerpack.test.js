import test from 'node:test';
import assert from 'node:assert/strict';
process.env.DATA_FILE = '/tmp/skpk-db.json';
const { packOuvrir, packCollect, packFinish, sendPackNatif } = await import('../lib/stickerpack.js');

const mkC = (sendImpl) => {
  const out = [];
  const c = { jid: 'g@g.us', num: '1', m: { message: { imageMessage: {} } }, out,
    media: async () => ({ kind: 'image', buffer: Buffer.from('img'), node: {} }), react: async () => {},
    send: async (content) => { out.push(content); if (sendImpl) return sendImpl(content); } };
  return c;
};
const fill = async (c, n) => { packOuvrir(c, 'MonPack', 'Moi'); for (let i = 0; i < n; i++) await packCollect(c, async () => Buffer.from('webp' + i)); };

test('pack de stickers : envoyé en UN seul message natif (pas de stickers un par un)', async () => {
  const c = mkC(); await fill(c, 4);
  const r = await packFinish(c); assert.equal(r.items.length, 4); assert.equal(r.auteur, 'Moi');
  await sendPackNatif(c, r, { webpInfo: () => ({ animated: false }) });
  assert.equal(c.out.length, 1, 'un seul envoi');
  const p = c.out[0].stickerPack; assert.ok(p); assert.equal(p.name, 'MonPack'); assert.equal(p.publisher, 'Moi'); assert.equal(p.stickers.length, 4);
  assert.ok(Buffer.isBuffer(p.stickers[0].data) && p.cover && p.packId);
});
test('pack de stickers : l’envoi natif refusé par Baileys lève une erreur (le secours prend le relais)', async () => {
  const c = mkC(() => { throw new Error('Invalid media type'); }); await fill(c, 3);
  const r = await packFinish(c);
  await assert.rejects(() => sendPackNatif(c, r, {}), /Invalid media type/);
});
