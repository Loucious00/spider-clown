import test from 'node:test';
import assert from 'node:assert/strict';
const { nouvellePhoto } = await import('../lib/photos.js');

const esc = (o) => JSON.stringify(o).replace(/"/g, '&quot;');
const bingHtml = (liste) => liste.map(([url, t]) => `<a m="${esc({ murl: url, t })}"></a>`).join('');
const photo = (u) => new Response(Buffer.from(u), { headers: { 'content-type': 'image/jpeg' } });
const db = () => ({ data: { global: {} }, save() {} });
const avec = async (impl, fn) => { const vrai = globalThis.fetch; globalThis.fetch = async (u) => impl(String(u)); try { await fn(); } finally { globalThis.fetch = vrai; } };
const pin = ['https://i.pinimg.com/a.jpg', 'Pin on Beauty'];
const autres = Array.from({ length: 9 }, (_, i) => [`https://autre.example/${i}.jpg`, `plage du soir ${i}`]);
const bloque = (liste, refus = () => false) => (u) => {
  if (u.includes('pinterest.com')) return new Response('refus', { status: 403 });
  if (u.includes('bing.com')) return new Response(bingHtml(liste));
  return refus(u) ? new Response('', { status: 403 }) : photo(u);
};

test('Pinterest refuse : les images Pinterest trouvées par Bing passent en premier', async () => {
  await avec(bloque([autres[0], pin]), async () => assert.match(String(await nouvellePhoto('plage du soir', db())), /pinimg/));
});
test('les autres sites refusent le téléchargement : on trouve quand même', async () => {
  await avec(bloque([...autres, pin], (u) => u.includes('autre.example')), async () => assert.match(String(await nouvellePhoto('plage de nuit', db())), /pinimg/));
});
test('jamais deux fois la même image', async () => {
  const memoire = db();
  await avec(bloque([pin, ['https://i.pinimg.com/b.jpg', 'x']]), async () => {
    const a = String(await nouvellePhoto('coucher de soleil', memoire)), b = String(await nouvellePhoto('coucher de soleil', memoire));
    assert.notEqual(a, b);
  });
});
