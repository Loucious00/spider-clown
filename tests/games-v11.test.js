import test from 'node:test';
import assert from 'node:assert/strict';
import { sessions, createSession, ioFor, endSession, mkAI } from '../lib/games/engine.js';
import { GAMES, byId } from '../lib/games/index.js';
import {
  parseCoord, ranking, placeFleet, fire, navAiPick, navAiAfter, NAV, FLEET, navale,
  QUESTIONS, buildQuiz, quiz, memory, newMemory, slideRow, move2048, canMove2048, spawn2048, parseDir, jeu2048,
  neighbors, layMines, floodReveal, MINE_N, MINE_COUNT, demineur, ANA_WORDS, scramble, anagramme, plusoumoins,
} from '../lib/games/extra.js';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function until(fn, ms = 4000) { const t = Date.now(); while (!fn()) { if (Date.now() - t > ms) throw new Error('délai dépassé'); await sleep(2); } }
function fakeSock() { const log = []; return { log, sendMessage: async (jid, content) => { log.push({ jid, ...content }); return { key: { id: String(log.length) } }; } }; }
function setup(def, n, { speed = 0.0005, ai = false } = {}) {
  const sock = fakeSock(), chat = 'g' + Math.random() + '@g.us';
  const players = Array.from({ length: n }, (_, i) => ({ id: String(33600000000 + i), jid: `${33600000000 + i}@s.whatsapp.net`, dm: `${33600000000 + i}@s.whatsapp.net`, name: 'J' + i, ids: new Set([String(33600000000 + i)]) }));
  if (ai) players.push(mkAI());
  const s = createSession({ sock, chat, def, host: players[0] });
  s.players = players; s.speed = speed; s.phase = 'play';
  return { s, sock, io: ioFor(s), players };
}
const last = (sock) => sock.log.at(-1).text;

test('catalogue : ids uniques, noms de commandes de jeu sans doublon entre jeux différents', () => {
  assert.ok(GAMES.length >= 16);
  assert.equal(new Set(GAMES.map((g) => g.id)).size, GAMES.length);
  for (const id of ['navale', 'quiz', 'memory', '2048', 'demineur', 'anagramme', 'plusoumoins']) assert.ok(byId(id), id);
  for (const a of ['bn', 'culture', 'paires', 'mines', 'justeprix']) assert.ok(byId(a), 'alias ' + a);
  for (const g of GAMES) assert.ok(g.blurb && g.rules && g.emoji && typeof g.start === 'function', g.id);
  for (const id of ['navale', 'quiz', 'memory', '2048', 'demineur', 'anagramme', 'plusoumoins']) assert.ok(byId(id).blurb.length <= 80, 'blurb court : ' + id);
});

test('parseCoord : formats acceptés et bornes', () => {
  assert.deepEqual(parseCoord('34', 8), [2, 3]);
  assert.deepEqual(parseCoord('3 4', 8), [2, 3]);
  assert.deepEqual(parseCoord('3,4', 8), [2, 3]);
  assert.deepEqual(parseCoord('3-4', 8), [2, 3]);
  assert.equal(parseCoord('95', 8), null);
  assert.equal(parseCoord('55', 4), null);
  assert.equal(parseCoord('hello', 8), null);
  assert.equal(parseCoord('12345', 8), null);
});

// ---------- Bataille navale ----------
test('navale : flotte valide (5 navires, 14 cases, sans chevauchement) sur 300 tirages', () => {
  for (let k = 0; k < 300; k++) {
    const b = placeFleet();
    assert.equal(b.ships.length, FLEET.length);
    const all = b.ships.flatMap((x) => x.cells);
    assert.equal(all.length, FLEET.reduce((a, x) => a + x, 0));
    assert.equal(new Set(all).size, all.length);
    for (const sh of b.ships) { // cases alignées et contiguës
      const rows = new Set(sh.cells.map((i) => Math.floor(i / NAV))), cols = new Set(sh.cells.map((i) => i % NAV));
      assert.ok(rows.size === 1 || cols.size === 1);
    }
  }
});
test('navale : tirs touché / raté / coulé / flotte coulée', () => {
  const b = placeFleet();
  const water = b.cells.findIndex((x) => x < 0);
  assert.deepEqual(fire(b, water), { hit: false });
  assert.equal(fire(b, water).again, true);
  let res;
  for (const sh of b.ships) for (const i of sh.cells) res = fire(b, i);
  assert.equal(res.allSunk, true);
});
test('navale : l’IA coule une flotte en moins de 64 tirs, sans jamais retirer deux fois', () => {
  let total = 0;
  for (let k = 0; k < 200; k++) {
    const b = placeFleet(), st = { queue: [] }; let n = 0, done = false;
    while (!done) {
      const i = navAiPick(b, st);
      assert.equal(b.shots[i], 0, 'case déjà tirée');
      const res = fire(b, i); navAiAfter(b, st, i, res); n++; done = !!res.allSunk;
      assert.ok(n <= 64);
    }
    total += n;
  }
  assert.ok(total / 200 < 50, `moyenne ${total / 200} tirs : l’IA doit être meilleure que le hasard pur`);
});
test('navale : partie complète joueur contre IA (le joueur tire partout, l’IA répond)', async () => {
  const { s, io, sock } = setup(navale, 1, { ai: true });
  await navale.start(s, io);
  const cells = Array.from({ length: 64 }, (_, i) => i);
  for (const i of cells) {
    if (!sessions.has(s.chat)) break;
    await until(() => s.state.turn === 0 || !sessions.has(s.chat));
    if (!sessions.has(s.chat)) break;
    await navale.play(s, io, 0, Math.floor(i / 8), i % 8);
  }
  await until(() => !sessions.has(s.chat));
  assert.match(sock.log.map((m) => m.text).join('\n'), /a coulé toute la flotte/);
});
test('navale : refuse hors tour, case répétée, et via texte / commande', async () => {
  const { s, io, sock, players } = setup(navale, 2);
  await navale.start(s, io);
  await navale.play(s, io, 1, 0, 0); assert.match(last(sock), /pas ton tour/);
  assert.equal(await navale.text(s, { text: '34' }, io, 0), true);
  assert.equal(s.state.turn, 1);
  assert.equal(await navale.text(s, { text: 'salut' }, io, 1), false);
  await navale.play(s, io, 1, 4, 4);                       // J1 tire en 55
  await navale.play(s, io, 0, 2, 3); assert.match(last(sock), /déjà tiré/); // J0 rejoue la case 34 : refusé
  assert.equal(s.state.turn, 0, 'un tir refusé ne fait pas perdre le tour');
  const c = { num: players[1].id, sender: players[1].jid };
  await navale.cmds.tir(s, c, io, ['9', '9']); assert.match(last(sock), /Exemple/);
  endSession(s);
});

// ---------- Quiz ----------
test('quiz : banque valide (4 choix distincts, bonne réponse présente, pas de doublon)', () => {
  assert.ok(QUESTIONS.length >= 90);
  const seen = new Set();
  for (const [cat, q, good, ...bad] of QUESTIONS) {
    assert.ok(cat && q && good && bad.length === 3, q);
    assert.equal(new Set([good, ...bad]).size, 4, 'choix distincts : ' + q);
    assert.ok(!seen.has(q), 'doublon : ' + q); seen.add(q);
  }
  for (const q of buildQuiz(10)) assert.equal(q.opts.length, 4), assert.ok(q.a >= 0 && q.a < 4);
});
test('quiz : solo, 10 bonnes réponses = 10/10', async () => {
  const { s, io, sock } = setup(quiz, 1, { speed: 0.02 });
  await quiz.start(s, io);
  for (let n = 0; n < 10; n++) {
    await until(() => s.state.open && s.state.i === n);
    assert.equal(await quiz.text(s, { text: 'abcd'[s.state.qs[n].a] }, io, 0), true);
  }
  await until(() => !sessions.has(s.chat));
  assert.match(last(sock), /10\/10/);
});
test('quiz : à deux, le plus rapide gagne le bonus, une seule réponse par question', async () => {
  const { s, io, sock } = setup(quiz, 2, { speed: 0.02 });
  await quiz.start(s, io);
  await until(() => s.state.open);
  const good = 'abcd'[s.state.qs[0].a], bad = 'abcd'[(s.state.qs[0].a + 1) % 4];
  await quiz.text(s, { text: good }, io, 1);       // J1 répond juste en premier
  await quiz.text(s, { text: bad }, io, 1);        // 2e réponse ignorée
  await quiz.text(s, { text: good }, io, 0);       // J0 juste en second
  await until(() => !s.state.open);
  assert.equal(s.state.scores.get(s.players[1].id), 2);
  assert.equal(s.state.scores.get(s.players[0].id), 1);
  assert.match(sock.log.map((m) => m.text).join('\n'), /⚡\+2/);
  endSession(s);
});
test('quiz : sans réponse, la question se clôt au bout du temps et la partie avance', async () => {
  const { s, io } = setup(quiz, 1, { speed: 0.0005 });
  await quiz.start(s, io);
  await until(() => s.state.i >= 2);
  endSession(s);
});

// ---------- Memory ----------
test('memory : 16 cartes, 8 paires', () => {
  const c = newMemory(); assert.equal(c.length, 16);
  const count = {}; c.forEach((x) => { count[x] = (count[x] || 0) + 1; });
  assert.ok(Object.values(count).every((n) => n === 2) && Object.keys(count).length === 8);
});
test('memory : paire trouvée (rejoue), raté (passe la main), fin de partie', async () => {
  const { s, io, sock } = setup(memory, 2);
  await memory.start(s, io);
  const st = s.state;
  st.cards = ['🐶', '🐶', '🐱', '🐱', '🦊', '🦊', '🐼', '🐼', '🦁', '🦁', '🐸', '🐸', '🐙', '🐙', '🦄', '🦄'];
  await memory.flip(s, io, 0, 0, 0); await memory.flip(s, io, 0, 0, 1);   // paire
  assert.equal(st.turn, 0); assert.match(last(sock), /Paire/);
  await memory.flip(s, io, 0, 0, 2); await memory.flip(s, io, 0, 0, 0);   // carte déjà trouvée
  assert.match(last(sock), /déjà retournée/);
  await memory.flip(s, io, 0, 1, 0);                                       // 🦁 ≠ 🐱
  assert.equal(st.turn, 1); assert.match(last(sock), /Raté/);
  await memory.flip(s, io, 0, 0, 0); assert.match(last(sock), /pas ton tour/);
  // J1 termine toutes les paires restantes
  for (let i = 2; i < 16; i += 2) { await memory.flip(s, io, st.turn, Math.floor(i / 4), i % 4); await memory.flip(s, io, st.turn, Math.floor((i + 1) / 4), (i + 1) % 4); if (!sessions.has(s.chat)) break; }
  assert.equal(sessions.has(s.chat), false);
  assert.match(last(sock), /Fin de partie/);
});

// ---------- 2048 ----------
test('2048 : fusions correctes', () => {
  assert.deepEqual(slideRow([2, 2, 2, 2]), { row: [4, 4, 0, 0], gained: 8 });
  assert.deepEqual(slideRow([2, 2, 4, 0]), { row: [4, 4, 0, 0], gained: 4 });
  assert.deepEqual(slideRow([0, 2, 0, 2]), { row: [4, 0, 0, 0], gained: 4 });
  assert.deepEqual(slideRow([4, 2, 2, 8]), { row: [4, 4, 8, 0], gained: 4 });
  assert.deepEqual(slideRow([2, 4, 8, 16]), { row: [2, 4, 8, 16], gained: 0 });
});
test('2048 : directions et détection de fin', () => {
  const g = [[2, 0, 0, 2], [0, 0, 0, 0], [0, 4, 0, 0], [0, 4, 0, 0]];
  assert.deepEqual(move2048(g, 'g').grid[0], [4, 0, 0, 0]);
  assert.deepEqual(move2048(g, 'd').grid[0], [0, 0, 0, 4]);
  assert.deepEqual(move2048(g, 'h').grid.map((r) => r[1]), [8, 0, 0, 0]);
  assert.deepEqual(move2048(g, 'b').grid.map((r) => r[1]), [0, 0, 0, 8]);
  assert.equal(move2048([[2, 4], [8, 16]], 'g').moved, false);
  assert.equal(canMove2048([[2, 4, 2, 4], [4, 2, 4, 2], [2, 4, 2, 4], [4, 2, 4, 2]]), false);
  assert.equal(canMove2048([[2, 4, 2, 4], [4, 2, 4, 2], [2, 4, 2, 4], [4, 2, 4, 4]]), true);
  const full = Array.from({ length: 4 }, () => Array(4).fill(2)); assert.equal(spawn2048(full), false);
});
test('2048 : commandes texte, flèches emoji, partie jusqu’au blocage', async () => {
  for (const [t, d] of [['h', 'h'], ['⬆️', 'h'], ['⬇️', 'b'], ['⬅️', 'g'], ['➡️', 'd'], ['Gauche', 'g'], ['z', 'h']]) assert.equal(parseDir(t), d, t);
  assert.equal(parseDir('bonjour'), null);
  const { s, io, sock } = setup(jeu2048, 1);
  await jeu2048.start(s, io);
  assert.equal(s.state.grid.flat().filter(Boolean).length, 2);
  let guard = 0;
  while (sessions.has(s.chat) && guard++ < 5000) for (const d of ['g', 'h', 'd', 'b']) { await jeu2048.text(s, { text: d }, io, 0); if (!sessions.has(s.chat)) break; }
  assert.equal(sessions.has(s.chat), false, 'la partie doit finir par un blocage');
  assert.match(last(sock), /Plus de coups/);
});

// ---------- Démineur ----------
test('démineur : le premier clic est sûr, 10 mines, chiffres cohérents', () => {
  for (let k = 0; k < 200; k++) {
    const first = Math.floor(Math.random() * 64), { mines, num } = layMines(first);
    assert.equal(mines.size, MINE_COUNT);
    assert.ok(!mines.has(first) && neighbors(first).every((j) => !mines.has(j)));
    assert.equal(num[first], 0);
    for (let i = 0; i < 64; i++) if (!mines.has(i)) assert.equal(num[i], neighbors(i).filter((j) => mines.has(j)).length);
  }
});
test('démineur : une grille se gagne en découvrant toutes les cases sûres', async () => {
  const { s, io, sock } = setup(demineur, 2);
  await demineur.start(s, io);
  await demineur.dig(s, io, s.players[0], 3, 3);
  const st = s.state;
  for (let i = 0; i < 64 && sessions.has(s.chat); i++) if (!st.mines.has(i) && !st.revealed[i]) await demineur.dig(s, io, s.players[1], Math.floor(i / 8), i % 8);
  assert.equal(sessions.has(s.chat), false);
  assert.match(last(sock), /Terrain déminé/);
});
test('démineur : une mine fait perdre, un drapeau protège la case', async () => {
  const { s, io, sock } = setup(demineur, 1);
  await demineur.start(s, io);
  await demineur.dig(s, io, s.players[0], 0, 0);
  const st = s.state, m = [...st.mines][0];
  await demineur.flag(s, io, Math.floor(m / 8), m % 8);
  await demineur.dig(s, io, s.players[0], Math.floor(m / 8), m % 8);
  assert.match(last(sock), /retire d’abord le drapeau/); assert.ok(sessions.has(s.chat));
  await demineur.flag(s, io, Math.floor(m / 8), m % 8);
  await demineur.dig(s, io, s.players[0], Math.floor(m / 8), m % 8);
  assert.match(last(sock), /BOUM/); assert.equal(sessions.has(s.chat), false);
});

// ---------- Anagramme ----------
test('anagramme : mots exploitables, mélange toujours différent', () => {
  assert.ok(ANA_WORDS.length >= 60);
  assert.ok(ANA_WORDS.every((w) => /^[a-z]{5,11}$/.test(w)));
  for (const w of ANA_WORDS) { const m = scramble(w); assert.notEqual(m, w); assert.equal([...m].sort().join(''), [...w].sort().join('')); }
});
test('anagramme : trouver le mot (accents ignorés), indice, temps écoulé', async () => {
  const { s, io, sock } = setup(anagramme, 2, { speed: 0.02 });
  await anagramme.start(s, io);
  await until(() => s.state.open);
  assert.equal(await anagramme.text(s, { text: 'zzzzzz' }, io, 0), false);
  const w = s.state.cur.norm;
  assert.equal(await anagramme.text(s, { text: w.toUpperCase() }, io, 1), true);
  assert.equal(s.state.scores.get(s.players[1].id), 2);
  await until(() => s.state.open && s.state.i === 1);
  await until(() => s.state.cur.hint, 2000);     // l'indice arrive
  await until(() => !s.state.open || s.state.i === 2, 3000); // puis le temps écoulé
  assert.match(sock.log.map((m) => m.text).join('\n'), /Indice/);
  endSession(s);
});

// ---------- Plus ou moins ----------
test('plus ou moins : dichotomie = victoire en 7 essais maximum', async () => {
  for (let k = 0; k < 30; k++) {
    const { s, io } = setup(plusoumoins, 1);
    await plusoumoins.start(s, io);
    let lo = 1, hi = 100, n = 0;
    while (sessions.has(s.chat)) { const g = Math.floor((lo + hi) / 2); n++; await plusoumoins.text(s, { text: String(g) }, io, 0); if (g < s.state.secret) lo = g + 1; else if (g > s.state.secret) hi = g - 1; }
    assert.ok(n <= 7);
  }
});
test('plus ou moins : bornes, perte après le dernier essai, texte non numérique ignoré', async () => {
  const { s, io, sock } = setup(plusoumoins, 1);
  await plusoumoins.start(s, io);
  s.state.secret = 50;
  assert.equal(await plusoumoins.text(s, { text: 'bonjour' }, io, 0), false);
  await plusoumoins.text(s, { text: '500' }, io, 0); assert.match(last(sock), /entre 1 et 100/);
  await plusoumoins.text(s, { text: '10' }, io, 0); assert.match(last(sock), /Plus grand/);
  await plusoumoins.text(s, { text: '5' }, io, 0); assert.match(last(sock), /Tu sais déjà/);
  for (const n of [11, 12, 13, 14, 15, 16, 17, 18, 19]) await plusoumoins.text(s, { text: String(n) }, io, 0);
  assert.match(last(sock), /Perdu/); assert.equal(sessions.has(s.chat), false);
});

test('classement : égalités gérées', () => {
  const ps = [{ id: 'a' }, { id: 'b' }, { id: 'c' }];
  const r = ranking(ps, new Map([['a', 3], ['b', 3], ['c', 1]]));
  assert.deepEqual(r.map((x) => x.rank), [0, 0, 2]);
});
