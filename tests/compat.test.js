// lib/compat.js doit : (1) ne rien casser quand Node a déjà fetch/AbortSignal.timeout (ce bac à
// sable), (2) réparer correctement quand ils sont absents (simulé ici), pour que le bot reste
// fonctionnel sur un hébergeur avec un Node plus ancien (16/17) au lieu de planter en silence.
import test from 'node:test';
import assert from 'node:assert/strict';

test('compat : sur CE Node (récent), rien n’est modifié et aucun avertissement n’est levé', async () => {
  const realFetch = globalThis.fetch, realTimeout = AbortSignal.timeout;
  const mod = await import('../lib/compat.js');
  assert.equal(globalThis.fetch, realFetch, 'fetch natif ne doit pas être remplacé s’il existe déjà');
  assert.equal(AbortSignal.timeout, realTimeout, 'AbortSignal.timeout natif ne doit pas être remplacé s’il existe déjà');
  assert.deepEqual(mod.warnings, [], 'aucun avertissement attendu sur un Node qui a déjà tout');
  assert.equal(mod.nodeMajor, Number(process.versions.node.split('.')[0]));
});
test('compat : répare AbortSignal.timeout quand il est absent (simulation d’un Node 16 ancien)', async () => {
  const real = AbortSignal.timeout;
  try {
    delete AbortSignal.timeout;
    assert.equal(typeof AbortSignal.timeout, 'undefined');
    await import('../lib/compat.js?case=missing-abortsignal');
    assert.equal(typeof AbortSignal.timeout, 'function', 'la rustine doit recréer AbortSignal.timeout');
    const sig = AbortSignal.timeout(15);
    assert.equal(sig.aborted, false);
    await new Promise((r) => setTimeout(r, 50));
    assert.equal(sig.aborted, true, 'le signal réparé doit s’auto-interrompre après le délai donné');
  } finally { AbortSignal.timeout = real; }
});
test('compat : si fetch natif est absent et node-fetch indisponible, avertit clairement au lieu d’échouer en silence', async () => {
  const real = globalThis.fetch;
  try {
    delete globalThis.fetch;
    const mod = await import('../lib/compat.js?case=missing-fetch');
    // node-fetch n'est pas installé dans ce bac à sable : on doit obtenir un avertissement explicite,
    // jamais un plantage silencieux au prochain appel réseau.
    assert.ok(mod.warnings.some((w) => /fetch/i.test(w)), 'doit avertir que fetch est manquant');
  } finally { globalThis.fetch = real; }
});
test('index.js et telegram.js importent bien lib/compat.js en tout premier (avant toute dépendance réseau)', async () => {
  const fs = await import('node:fs');
  for (const f of ['../index.js', '../telegram.js']) {
    const src = fs.readFileSync(new URL(f, import.meta.url), 'utf8');
    const lines = src.split('\n').filter((l) => l.trim().startsWith('import '));
    assert.ok(lines[0].includes('./lib/compat.js'), `${f} doit importer lib/compat.js en tout premier`);
  }
});
test('package.json : Node 20+ (exigé par Baileys 7), Baileys épinglé en 7.x, node-fetch présent en secours optionnel', async () => {
  const pkg = JSON.parse((await import('node:fs')).readFileSync(new URL('../package.json', import.meta.url), 'utf8'));
  assert.match(pkg.engines.node, /20\.0/);
  assert.match(pkg.dependencies['@whiskeysockets/baileys'], /^7\./, 'Baileys 7 : corrige les « messages en attente » des chats LID');
  assert.ok(pkg.optionalDependencies?.sharp && pkg.optionalDependencies?.['wa-sticker-formatter'], 'sharp et wa-sticker-formatter sont facultatifs (absents sur Termux)');
  assert.ok(pkg.optionalDependencies?.['node-fetch'], 'node-fetch doit être listé en dépendance optionnelle de secours');
});
test('.diagnostic signale la version de Node et les rustines actives', async () => {
  process.env.DATA_FILE = process.env.DATA_FILE || '/tmp/spider-test-compat.json';
  await import('../commands/index.js');
  const { find } = await import('../lib/core.js');
  const { db } = await import('../lib/db.js');
  const out = [];
  const c = { prefix: '.', num: '1', sender: '1@s.whatsapp.net', db, args: [], text: '', isOwner: true, sock: {}, reply: async (t) => out.push(t) };
  await find('diagnostic').run(c);
  assert.match(out[0], new RegExp(process.versions.node.split('.')[0]));
});
