import test from 'node:test';
import assert from 'node:assert/strict';
import { sessions, createSession, ioFor, endSession, tag, mkAI } from '../lib/games/engine.js';
import { winnerTTT, winnerP4, newGrid, drop, feedback, maskWord, morpion, puissance4, mastermind, pendu, WORDS, ttAiMove, p4AiMove } from '../lib/games/simple.js';
import { handValue, isBlackjack, newUnoDeck, canPlay, blackjack, uno } from '../lib/games/cartes.js';
import { scoreYams, totals, yams } from '../lib/games/yams.js';
import { rolesForUndercover, winnerUndercover, tallyVotes, undercover, PAIRS } from '../lib/games/undercover.js';
import { rolesFor, checkWin, topVotes, loupgarou, wolvesFor } from '../lib/games/loupgarou.js';

// ---------- Outils de test ----------
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
function fakeSock() { const log = []; return { log, sendMessage: async (jid, content) => { log.push({ jid, ...content }); return { key: { id: String(log.length) } }; } }; }
function setup(def, n, { speed = 0.0005 } = {}) {
  const sock = fakeSock(), chat = 'g' + Math.random() + '@g.us';
  const players = Array.from({ length: n }, (_, i) => ({ id: String(33600000000 + i), jid: `${33600000000 + i}@s.whatsapp.net`, dm: `${33600000000 + i}@s.whatsapp.net`, name: 'J' + i, ids: new Set([String(33600000000 + i)]) }));
  const s = createSession({ sock, chat, def, host: players[0] });
  s.players = players; s.speed = speed;
  return { s, sock, io: ioFor(s), players };
}
const ctxOf = (p, args = []) => { const replies = []; return { num: p.id, sender: p.jid, isOwner: false, args, text: args.join(' '), reply: async (t) => replies.push(t), replies }; };
const call = async (s, io, p, name, ...args) => s.def.cmds[name](s, ctxOf(p, args.map(String)), io, args.map(String));
const rnd = (n) => Math.floor(Math.random() * n);

// ---------- Morpion ----------
test('morpion : détection de victoire et partie complète', async () => {
  assert.equal(winnerTTT(['❌', '❌', '❌', null, null, null, null, null, null]), '❌');
  assert.equal(winnerTTT(Array(9).fill(null)), null);
  const { s, io, players } = setup(morpion, 2);
  await morpion.start(s, io);
  for (const [who, n] of [[0, 1], [1, 4], [0, 2], [1, 5], [0, 3]]) await morpion.play(s, io, who, n);
  assert.equal(sessions.has(s.chat), false, 'la session doit se terminer sur une victoire');
});
test('morpion : refuse hors tour et case prise', async () => {
  const { s, sock, io } = setup(morpion, 2);
  await morpion.start(s, io);
  await morpion.play(s, io, 1, 5); // pas son tour
  await morpion.play(s, io, 0, 5);
  await morpion.play(s, io, 1, 5); // case prise
  assert.match(sock.log.at(-1).text, /déjà prise|invalide/);
  endSession(s);
});

// ---------- Puissance 4 ----------
test('puissance 4 : victoires horizontale, verticale, diagonale', () => {
  let g = newGrid(); for (let c = 0; c < 4; c++) drop(g, c, 1); assert.equal(winnerP4(g), 1);
  g = newGrid(); for (let i = 0; i < 4; i++) drop(g, 2, 2); assert.equal(winnerP4(g), 2);
  g = newGrid();
  drop(g, 0, 1); drop(g, 1, 2); drop(g, 1, 1); drop(g, 2, 2); drop(g, 2, 2); drop(g, 2, 1); drop(g, 3, 2); drop(g, 3, 2); drop(g, 3, 2); drop(g, 3, 1);
  assert.equal(winnerP4(g), 1, 'diagonale ascendante');
  g = newGrid(); for (let i = 0; i < 6; i++) drop(g, 0, 1 + (i % 2)); assert.equal(drop(g, 0, 1), -1, 'colonne pleine');
});

// ---------- Mastermind / Pendu ----------
test('mastermind : retour de couleurs', () => {
  assert.deepEqual(feedback(['r', 'j', 'v', 'b'], ['r', 'j', 'v', 'b']), { exact: 4, misplaced: 0 });
  assert.deepEqual(feedback(['r', 'r', 'j', 'j'], ['j', 'j', 'r', 'r']), { exact: 0, misplaced: 4 });
  assert.deepEqual(feedback(['r', 'r', 'r', 'j'], ['r', 'j', 'j', 'j']), { exact: 2, misplaced: 0 });
});
test('mastermind : une partie se joue et se termine', async () => {
  const { s, io, sock } = setup(mastermind, 1);
  await mastermind.start(s, io);
  s.state.secret = ['r', 'j', 'v', 'b'];
  await mastermind.guess(s, io, s.players[0], 'rjvb');
  assert.equal(sessions.has(s.chat), false);
  assert.match(sock.log.at(-1).text, /craqué/);
});
test('pendu : masque, accents, victoire', async () => {
  assert.equal(maskWord('été', new Set(['e'])), 'É ＿ É');
  const { s, io } = setup(pendu, 1);
  await pendu.start(s, io);
  s.state.word = 'été';
  await pendu.letter(s, io, s.players[0], 'e'); await pendu.letter(s, io, s.players[0], 't');
  assert.equal(sessions.has(s.chat), false);
  assert.ok(WORDS.length > 80);
});

// ---------- Blackjack ----------
test('blackjack : valeur des mains', () => {
  assert.equal(handValue([{ r: 'A' }, { r: 'K' }]), 21);
  assert.equal(handValue([{ r: 'A' }, { r: 'A' }, { r: '9' }]), 21);
  assert.equal(handValue([{ r: 'K' }, { r: 'Q' }, { r: '5' }]), 25);
  assert.equal(isBlackjack([{ r: 'A' }, { r: '10' }]), true);
});
test('blackjack : partie complète à 2 joueurs', async () => {
  const { s, io, players } = setup(blackjack, 2);
  await blackjack.start(s, io);
  for (let k = 0; k < 40 && sessions.has(s.chat); k++) {
    const i = s.state.turn; if (i >= players.length) break;
    if (handValue(s.state.hands[i]) < 14) await blackjack.hit(s, io, i); else await blackjack.stand(s, io, i);
  }
  assert.equal(sessions.has(s.chat), false);
});

// ---------- Uno ----------
test('uno : paquet de 108 cartes et règles de pose', () => {
  const d = newUnoDeck(); assert.equal(d.length, 108);
  assert.equal(d.filter((c) => c.v === '+4').length, 4);
  assert.equal(canPlay({ c: 'r', v: '5' }, { c: 'r', v: '2' }, 'r'), true);
  assert.equal(canPlay({ c: 'b', v: '5' }, { c: 'r', v: '5' }, 'r'), true);
  assert.equal(canPlay({ c: 'b', v: '6' }, { c: 'r', v: '5' }, 'r'), false);
  assert.equal(canPlay({ c: null, v: 'wild' }, { c: 'r', v: '5' }, 'r'), true);
});
test('uno : une partie simulée à 4 joueurs se termine sans erreur', async () => {
  const { s, io, players } = setup(uno, 4);
  await uno.start(s, io);
  let guard = 0;
  while (sessions.has(s.chat) && guard++ < 3000) {
    const st = s.state, i = st.turn, hand = st.hands[i];
    const k = hand.findIndex((c) => canPlay(c, st.discard.at(-1), st.color));
    if (k >= 0) await uno.place(s, io, i, k + 1, 'rouge');
    else { await uno.pick(s, io, i); if (sessions.has(s.chat) && st.turn === i) { const k2 = st.hands[i].findIndex((c) => canPlay(c, st.discard.at(-1), st.color)); if (k2 >= 0) await uno.place(s, io, i, k2 + 1, 'bleu'); else await uno.pass(s, io, i); } }
    const total = st.deck.length + st.discard.length + st.hands.reduce((a, h) => a + h.length, 0);
    assert.equal(total, 108, 'aucune carte ne doit disparaître');
  }
  assert.equal(sessions.has(s.chat), false, 'la partie doit finir (guard=' + guard + ')');
});

// ---------- Yams ----------
test('yams : calcul des scores', () => {
  assert.equal(scoreYams([1, 1, 1, 2, 3], 'as'), 3);
  assert.equal(scoreYams([4, 4, 4, 2, 3], 'brelan'), 17);
  assert.equal(scoreYams([4, 4, 4, 4, 3], 'carre'), 19);
  assert.equal(scoreYams([2, 2, 5, 5, 5], 'full'), 25);
  assert.equal(scoreYams([2, 2, 2, 2, 2], 'full'), 0);
  assert.equal(scoreYams([1, 2, 3, 4, 6], 'petite'), 30);
  assert.equal(scoreYams([2, 3, 4, 5, 6], 'grande'), 40);
  assert.equal(scoreYams([6, 6, 6, 6, 6], 'yams'), 50);
  assert.equal(scoreYams([1, 2, 4, 5, 6], 'grande'), 0);
  assert.equal(totals({ as: 3, deux: 6, trois: 9, quatre: 12, cinq: 15, six: 18 }).bonus, 35);
});
test('yams : partie complète à 2 joueurs (13 tours)', async () => {
  const { s, io, players } = setup(yams, 2);
  await yams.start(s, io);
  const cats = ['as', 'deux', 'trois', 'quatre', 'cinq', 'six', 'brelan', 'carre', 'full', 'petite', 'grande', 'yams', 'chance'];
  for (let t = 0; t < 26; t++) { const i = s.state.turn; await yams.roll(s, io, i, []); await yams.roll(s, io, i, ['1', '2']); await yams.note(s, io, i, cats[Math.floor(t / 2)]); }
  assert.equal(sessions.has(s.chat), false);
});

// ---------- Undercover ----------
test('undercover : rôles, dépouillement, victoire', () => {
  assert.equal(rolesForUndercover(4).filter((r) => r === 'undercover').length, 1);
  assert.equal(rolesForUndercover(6).filter((r) => r === 'white').length, 1);
  assert.equal(rolesForUndercover(10).filter((r) => r === 'undercover').length, 2);
  assert.equal(winnerUndercover(['civil', 'civil', 'undercover'], [true, true, false]), 'civils');
  assert.equal(winnerUndercover(['civil', 'undercover'], [true, true]), 'infiltres');
  assert.equal(winnerUndercover(['civil', 'civil', 'civil', 'undercover'], [true, true, true, true]), null);
  assert.deepEqual(tallyVotes({ 0: 2, 1: 2, 2: 0 }, [0, 1, 2]).top, [2]);
  assert.ok(PAIRS.length >= 30);
});
test('undercover : une partie simulée se termine', async () => {
  const { s, io, players } = setup(undercover, 5);
  await undercover.start(s, io);
  let guard = 0;
  while (sessions.has(s.chat) && guard++ < 60) {
    const st = s.state;
    if (st.phase === 'guess') { await undercover.guess(s, io, st.guesser, 'nimportequoi'); continue; }
    const alive = players.map((_, i) => i).filter((i) => st.alive[i]);
    const target = alive[0] === alive[1] ? alive[2] : alive[1];
    for (const v of alive) { if (!sessions.has(s.chat) || s.state.phase !== 'vote') break; const t = v === target ? alive.find((x) => x !== target) : target; await undercover.vote(s, io, v, t + 1); }
  }
  assert.equal(sessions.has(s.chat), false, 'la partie doit se terminer');
});

// ---------- Loup-Garou ----------
test('loup-garou : répartition des rôles', () => {
  for (let n = 5; n <= 18; n++) {
    const r = rolesFor(n);
    assert.equal(r.length, n);
    assert.equal(r.filter((x) => x === 'loup').length, wolvesFor(n));
  }
  assert.ok(rolesFor(5).includes('voyante'));
  assert.ok(rolesFor(8).includes('cupidon'));
  assert.ok(!rolesFor(5).includes('sorciere'));
});
test('loup-garou : conditions de victoire', () => {
  const roles = ['loup', 'villageois', 'villageois', 'voyante'];
  assert.equal(checkWin(roles, [true, true, true, true], null), null);
  assert.equal(checkWin(roles, [false, true, true, true], null), 'village');
  assert.equal(checkWin(roles, [true, true, false, false], null), 'loups');
  assert.equal(checkWin(roles, [true, true, false, false], [0, 1]), 'amoureux');
  assert.deepEqual(topVotes({ 0: 3, 1: 3, 2: 1 }).top.sort(), [3]);
  assert.equal(topVotes({ 0: 3, 1: 2 }).top.length, 2);
  assert.equal(topVotes({}).top.length, 0);
});
for (const n of [5, 6, 8, 10, 14]) {
  test(`loup-garou : 20 parties simulées à ${n} joueurs vont au bout sans erreur`, async () => {
    for (let game = 0; game < 20; game++) {
      const { s, io, players } = setup(loupgarou, n, { speed: 0.0004 });
      await loupgarou.start(s, io);
      let guard = 0;
      while (sessions.has(s.chat) && guard++ < 400) {
        const st = s.state, alive = players.map((_, i) => i).filter((i) => st.alive[i]);
        const roleIdx = (r) => alive.filter((i) => st.roles[i] === r);
        if (st.phase === 'night') {
          const n_ = st.night;
          for (const i of roleIdx('cupidon')) if (!n_.cupidDone) { const a = alive[rnd(alive.length)]; let b = alive[rnd(alive.length)]; while (b === a) b = alive[rnd(alive.length)]; await call(s, io, players[i], 'lier', a + 1, b + 1); }
          for (const i of roleIdx('voyante')) if (!n_.seerDone) await call(s, io, players[i], 'voir', alive[rnd(alive.length)] + 1);
          for (const i of roleIdx('loup')) { const prey = alive.filter((x) => st.roles[x] !== 'loup'); if (prey.length && !n_.wolvesDone) await call(s, io, players[i], 'manger', prey[rnd(prey.length)] + 1); }
          for (const i of roleIdx('sorciere')) if (n_.witchAsked && !n_.witchDone) { const r = rnd(3); if (r === 0) await call(s, io, players[i], 'sauver'); else if (r === 1) await call(s, io, players[i], 'tuer', alive[rnd(alive.length)] + 1); else await call(s, io, players[i], 'rien'); }
        } else if (st.phase === 'day') {
          for (const i of alive) { if (st.phase !== 'day') break; let t = alive[rnd(alive.length)]; if (alive.length > 1) while (t === i) t = alive[rnd(alive.length)]; await call(s, io, players[i], 'voter', t + 1); }
        } else if (st.phase === 'hunter') {
          await call(s, io, players[st.hunter], 'tirer', alive[rnd(alive.length)] + 1);
        }
        await sleep(2);
      }
      assert.equal(sessions.has(s.chat), false, `partie ${game} bloquée en phase ${s.state.phase} (tour ${guard})`);
      endSession(s);
    }
  });
}

// ---------- 🤖 IA de jeu (vrai algorithme, pas un coup au hasard) ----------

test('morpion IA : ne perd jamais (minimax exact) sur 30 parties face à un humain aléatoire', () => {
  for (let game = 0; game < 30; game++) {
    const board = Array(9).fill(null);
    let turn = 0; // 0 = humain ❌, 1 = IA ⭕
    let winner = null;
    while (true) {
      const free = board.map((v, i) => (v ? null : i)).filter((v) => v !== null);
      if (!free.length) break;
      const mark = turn === 0 ? '❌' : '⭕';
      const move = turn === 0 ? free[Math.floor(Math.random() * free.length)] : ttAiMove(board, '⭕') - 1;
      board[move] = mark;
      winner = winnerTTT(board);
      if (winner) break;
      turn = 1 - turn;
    }
    assert.notEqual(winner, '❌', `l’IA n’a pas le droit de perdre (partie ${game})`);
  }
});
test('morpion IA : joue le coup gagnant immédiat s’il existe, et bloque un coup gagnant adverse', () => {
  // L'IA (⭕) peut gagner immédiatement en jouant la case 3
  assert.equal(ttAiMove(['⭕', '⭕', null, null, '❌', '❌', null, null, null], '⭕'), 3);
  // L'humain (❌) menace de gagner en case 3 : l'IA doit bloquer
  assert.equal(ttAiMove(['❌', '❌', null, null, '⭕', null, null, null, null], '⭕'), 3);
});
test('puissance4 IA : joue le coup gagnant immédiat et bloque la menace adverse', () => {
  let g = newGrid(); drop(g, 0, 1); drop(g, 1, 1); drop(g, 2, 1); // IA (1) a 3 alignés horizontalement
  assert.equal(p4AiMove(g, 1), 4, 'doit compléter l’alignement pour gagner tout de suite');
  g = newGrid(); drop(g, 0, 2); drop(g, 1, 2); drop(g, 2, 2); // l'adversaire (2) menace de gagner
  assert.equal(p4AiMove(g, 1), 4, 'doit bloquer la menace adverse');
});
test('puissance4 IA : ne perd jamais face à un humain aléatoire sur 15 parties', () => {
  for (let game = 0; game < 15; game++) {
    const g = newGrid(); let turn = 1, winner = 0, guard = 0;
    while (!winner && guard++ < 42) {
      const cols = [0, 1, 2, 3, 4, 5, 6].filter((c) => !g[0][c]);
      if (!cols.length) break;
      const col = turn === 2 ? cols[Math.floor(Math.random() * cols.length)] : p4AiMove(g, 1) - 1;
      drop(g, col, turn);
      winner = winnerP4(g);
      turn = turn === 1 ? 2 : 1;
    }
    assert.notEqual(winner, 2, `l’IA (1) n’a pas le droit de perdre contre un adversaire aléatoire (partie ${game})`);
  }
});

test('mkAI : joueur virtuel reconnu partout (tag, pas de vrai JID à mentionner)', async () => {
  const ai = mkAI();
  assert.equal(ai.isAI, true);
  assert.match(tag(ai), /IA/);
});
test('.morpion ia et .puissance4 ia : démarrent seul immédiatement avec un adversaire IA, partie jouable de bout en bout', async () => {
  for (const [gameDef, moveFn, stateKey, dim] of [[morpion, (st) => st.board, 'board', 9], [puissance4, (st) => st.grid, 'grid', null]]) {
    const { s, io, players } = setup(gameDef, 1);
    s.players.push(mkAI());
    s.phase = 'play';
    await gameDef.start(s, io);
    let guard = 0;
    while (sessions.has(s.chat) && guard++ < 50) {
      const idx = s.state.turn;
      if (s.players[idx].isAI) { await new Promise((r) => setTimeout(r, 5)); continue; } // laisse le io.later() de l'IA s'exécuter
      if (gameDef === morpion) { const free = s.state.board.map((v, i) => (v ? null : i + 1)).filter(Boolean); if (!free.length) break; await morpion.play(s, io, idx, free[0]); }
      else { const col = [1, 2, 3, 4, 5, 6, 7].find((c) => !s.state.grid[0][c - 1]); if (!col) break; await puissance4.play(s, io, idx, col); }
    }
    assert.equal(sessions.has(s.chat), false, gameDef.name + ' doit se terminer');
    endSession(s);
  }
});
