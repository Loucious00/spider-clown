import test from 'node:test';
import assert from 'node:assert/strict';
import { sessions, createSession, ioFor, endSession, mkAI } from '../lib/games/engine.js';
import { GAMES, byId } from '../lib/games/index.js';
import {
  checkFreeWord, wn, an, plausible, FLAGS, flagEmoji, BAC_CATS, letterOptions, CHAIN_WORDS, needLetter, PHRASES, genCalc, LADDER,
  motseclair, petitbac, chainemots, frappe, calcul, millionnaire, reflexe, patate, drapeaux, actionverite, course, VERITES, ACTIONS, HORSES, TRACK, horseLine,
} from '../lib/games/fun.js';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function until(fn, ms = 4000) { const t = Date.now(); while (!fn()) { if (Date.now() - t > ms) throw new Error('délai dépassé'); await sleep(2); } }
function fakeSock() { const log = []; return { log, sendMessage: async (jid, content) => { log.push({ jid, ...content }); return { key: { id: String(log.length) } }; } }; }
function setup(def, n, { speed = 0.01, ai = false } = {}) {
  const sock = fakeSock(), chat = 'g' + Math.random() + '@g.us';
  const players = Array.from({ length: n }, (_, i) => ({ id: String(33700000000 + i), jid: `${33700000000 + i}@s.whatsapp.net`, dm: `${33700000000 + i}@s.whatsapp.net`, name: 'J' + i, ids: new Set([String(33700000000 + i)]) }));
  if (ai) players.push(mkAI());
  const s = createSession({ sock, chat, def, host: players[0] });
  s.players = players; s.speed = speed; s.phase = 'play';
  return { s, sock, io: ioFor(s), players };
}
const last = (sock) => sock.log.at(-1).text;
const all = (sock) => sock.log.map((m) => m.text).join('\n');
const T = (t) => ({ text: t });

test('catalogue : 29 jeux, ids uniques, fiches complètes', () => {
  assert.equal(GAMES.length, 29);
  assert.equal(new Set(GAMES.map((g) => g.id)).size, 29);
  for (const id of ['motseclair', 'petitbac', 'chainemots', 'frappe', 'calculrapide', 'millionnaire', 'reflexe', 'patate', 'drapeaux', 'actverite', 'course']) {
    const g = byId(id); assert.ok(g, id); assert.ok(g.blurb.length <= 80 && g.rules && g.emoji, id);
  }
});

test('mots libres : lettre, forme, faux mots évidents', () => {
  assert.equal(checkFreeWord('Éléphant', 'e').ok, true);
  assert.equal(checkFreeWord('arbre', 'e').silent, true);
  assert.equal(checkFreeWord('bonjour tout le monde', 'b').silent, true);
  assert.equal(checkFreeWord('bbb', 'b').ok, false);
  assert.equal(checkFreeWord('brrrrrr', 'b').ok, false);
  assert.equal(checkFreeWord('xz', 'x').silent, true);
  assert.equal(plausible('chocolat'), true);
  assert.equal(wn('Côte d’Ivoire'), 'cotedivoire');
});

test('mots éclair : points, doublons, refus d’un mot par l’hôte, fin de manche', async () => {
  const { s, io, sock } = setup(motseclair, 2, { speed: 0.02 });
  await motseclair.start(s, io);
  await until(() => s.state.open);
  const L = s.state.cur.letter;
  assert.equal(await motseclair.text(s, T('zzz'), io, 0), L === 'z');
  const w1 = L + 'arole', w2 = L + 'oro';
  assert.equal(await motseclair.text(s, T(w1), io, 0), true);   // 5 lettres = 2 pts
  assert.equal(await motseclair.text(s, T(w1), io, 1), true);   // doublon refusé
  assert.match(last(sock), /déjà été donné/);
  await motseclair.text(s, T(w2), io, 1);                        // 4 lettres = 1 pt
  assert.equal(s.state.scores.get(s.players[0].id), 2);
  assert.equal(s.state.scores.get(s.players[1].id), 1);
  await motseclair.cmds.refusemot(s, { isOwner: false, isAdmin: false, num: s.host.id }, io, [w1]);
  assert.equal(s.state.scores.get(s.players[0].id), 0);
  await until(() => s.state.i === 1);
  assert.match(all(sock), /Manche 1 terminée/);
  endSession(s);
});

test('petit bac : listes valides, lettres jouables, mot inconnu validé par l’arbitre', async () => {
  for (const c of BAC_CATS) assert.ok(letterOptions(c.words).length >= 4, c.id);
  const { s, io, sock } = setup(petitbac, 2, { speed: 0.02 });
  await petitbac.start(s, io);
  await until(() => s.state.open);
  const cur = s.state.cur, good = cur.cat.words.find((w) => wn(w)[0] === cur.letter);
  assert.equal(await petitbac.text(s, T(good), io, 0), true);
  assert.equal(s.state.scores.get(s.players[0].id), 1);
  await petitbac.text(s, T(good), io, 1); assert.match(last(sock), /déjà été donné/);
  const fake = cur.letter + 'xqzorf';
  await petitbac.text(s, T(fake), io, 1); assert.match(last(sock), /ne le connais pas/);
  await petitbac.cmds.acceptemot(s, { isOwner: true }, io, [fake]);
  assert.equal(s.state.scores.get(s.players[1].id), 1);
  assert.equal(await petitbac.text(s, T((cur.letter === 'z' ? 'a' : 'z') + 'bonjour à tous'), io, 0), false);
  endSession(s);
});

test('chaîne de mots : lettre imposée, doublon, élimination au temps, victoire', async () => {
  assert.equal(needLetter('cheval'), 'l'); assert.equal(needLetter('index'), 'e'); assert.equal(needLetter('stylo'), 'o');
  assert.ok(CHAIN_WORDS.length > 300);
  const { s, io, sock } = setup(chainemots, 2, { speed: 0.01 });
  await chainemots.start(s, io);
  const st = s.state;
  assert.equal(await chainemots.text(s, T('maison'), io, 1), false);            // pas son tour
  const bad = st.need === 'a' ? 'bateau' : 'arbre';
  await chainemots.text(s, T(bad), io, 0); assert.match(last(sock), /doit commencer par/);
  const ok = st.need + 'arole';
  assert.equal(await chainemots.text(s, T(ok), io, 0), true);
  assert.equal(st.alive[st.turn], 1);
  await until(() => !sessions.has(s.chat));                                       // J1 ne répond pas → éliminé
  assert.match(all(sock), /Temps écoulé/); assert.match(all(sock), /gagne la chaîne/);
});

test('chaîne de mots contre l’IA : l’IA répond avec la bonne lettre', async () => {
  const { s, io, sock } = setup(chainemots, 1, { speed: 0.01, ai: true });
  await chainemots.start(s, io);
  const need = s.state.need;
  await chainemots.text(s, T(need + 'ouloulou'.slice(0, 5)), io, 0);
  await until(() => s.state.alive[s.state.turn] === 0 || !sessions.has(s.chat));
  assert.match(all(sock), /🤖 \*IA\*/);
  endSession(s);
});

test('course de frappe : phrase exacte (accents/ponctuation tolérés), points', async () => {
  assert.ok(PHRASES.length >= 25);
  const { s, io, sock } = setup(frappe, 2);
  await frappe.start(s, io);
  await until(() => s.state.open);
  const ph = s.state.phrases[0];
  assert.equal(await frappe.text(s, T('phrase complètement fausse ici'), io, 0), false);
  assert.equal(await frappe.text(s, T(noAcc(ph).toUpperCase()), io, 1), true);
  assert.equal(s.state.scores.get(s.players[1].id), 1);
  assert.match(all(sock), /recopie en/);
  endSession(s);
});
const noAcc = (t) => t.normalize('NFD').replace(/[\u0300-\u036f]/g, '');

test('calcul mental : générateur juste à tous les niveaux, partie solo', async () => {
  for (let lvl = 0; lvl < 10; lvl++) for (let k = 0; k < 200; k++) {
    const { t, a } = genCalc(lvl); assert.ok(Number.isInteger(a) && a > 0, t);
    const js = t.replace(/×/g, '*').replace(/−/g, '-'); assert.equal(eval(js), a, t); // eslint-disable-line no-eval
  }
  const { s, io, sock } = setup(calcul, 1, { speed: 0.02 });
  await calcul.start(s, io);
  for (let n = 0; n < 10; n++) { await until(() => s.state.open && s.state.i === n); await calcul.text(s, T('-1'), io, 0); await calcul.text(s, T(String(s.state.cur.a)), io, 0); }
  await until(() => !sessions.has(s.chat));
  assert.match(last(sock), /10\/10/);
});

test('qui veut gagner : montée, jokers, palier garanti, encaisser, défaite', async () => {
  assert.equal(LADDER.length, 10);
  const { s, io, sock } = setup(millionnaire, 1);
  await millionnaire.start(s, io);
  const L = (k) => 'abcd'[k];
  await millionnaire.cmds.cinquante(s, {}, io); assert.equal(s.state.removed.size, 2);
  await millionnaire.cmds.cinquante(s, {}, io); assert.match(last(sock), /déjà utilisé/);
  await millionnaire.cmds.avispublic(s, {}, io); assert.match(last(sock), /public a voté/);
  const gone = [...s.state.removed][0];
  await millionnaire.text(s, T(L(gone)), io); assert.match(last(sock), /retirée/);
  for (let n = 0; n < 5; n++) await millionnaire.text(s, T(L(s.state.qs[s.state.i].a)), io, 0);
  assert.equal(s.state.i, 5); assert.match(all(sock), /palier garanti atteint/);
  const q = s.state.qs[5]; await millionnaire.text(s, T(L((q.a + 1) % 4)), io);
  assert.match(last(sock), /repars avec \*1 000\*/); assert.equal(sessions.has(s.chat), false);
  const b = setup(millionnaire, 1); await millionnaire.start(b.s, b.io);
  await millionnaire.text(b.s, T(L((b.s.state.qs[0].a + 1) % 4)), b.io); assert.match(last(b.sock), /repars avec \*0\*/);
  const c = setup(millionnaire, 1); await millionnaire.start(c.s, c.io);
  await millionnaire.text(c.s, T(L(c.s.state.qs[0].a)), c.io); await millionnaire.cmds.encaisser(c.s, {}, c.io);
  assert.match(last(c.sock), /encaisses \*100\*/); assert.equal(sessions.has(c.s.chat), false);
});

test('duel de réflexes : faux départ, premier tireur, partie complète', async () => {
  const { s, io, sock } = setup(reflexe, 2, { speed: 0.01 });
  await reflexe.start(s, io);
  await until(() => s.state.phase === 'wait');
  assert.equal(await reflexe.text(s, T('bang'), io, 0), true); assert.match(last(sock), /Faux départ/);
  await until(() => s.state.phase === 'go');
  await reflexe.text(s, T('BANG'), io, 0);                      // J0 disqualifié : ignoré
  assert.equal(s.state.phase, 'go');
  await reflexe.text(s, T('bang!'), io, 1);
  assert.equal(s.state.scores.get(s.players[1].id), 1);
  for (let n = 1; n < 5; n++) { await until(() => s.state.phase === 'go' && s.state.i === n); await reflexe.text(s, T('bang'), io, 1); }
  await until(() => !sessions.has(s.chat));
  assert.match(last(sock), /Duel terminé/);
  assert.equal(await reflexe.text(s, T('salut'), io, 0), false);
});

test('patate chaude : passes, règles, explosion, dernier survivant', async () => {
  const { s, io, sock } = setup(patate, 3, { speed: 0.0004 });
  await patate.start(s, io);
  await until(() => s.state.holder >= 0);
  const h = s.state.holder, other = (h + 1) % 3;
  assert.equal(await patate.text(s, T('1'), io, other), false);         // pas le porteur
  await patate.text(s, T(String(s.state.alive.indexOf(h) + 1)), io, h); assert.match(last(sock), /à toi-même/);
  await patate.text(s, T('9'), io, h); assert.match(last(sock), /Numéro de 1 à/);
  await patate.text(s, T(String(s.state.alive.indexOf(other) + 1)), io, h);
  assert.equal(s.state.holder, other);
  await until(() => !sessions.has(s.chat), 8000);
  assert.match(all(sock), /BOUM/); assert.match(all(sock), /dernier survivant/);
});

test('drapeaux : emoji valides, accents tolérés, indice, temps écoulé', async () => {
  assert.equal(flagEmoji('TG'), '🇹🇬'); assert.equal(new Set(FLAGS.map((f) => f[0])).size, FLAGS.length);
  const { s, io, sock } = setup(drapeaux, 2, { speed: 0.02 });
  await drapeaux.start(s, io);
  await until(() => s.state.open);
  const name = s.state.cur.name;
  assert.equal(await drapeaux.text(s, T('mauvais pays'), io, 0), false);
  assert.equal(await drapeaux.text(s, T(noAcc(name).toUpperCase()), io, 1), true);
  assert.equal(s.state.scores.get(s.players[1].id), 2);
  await until(() => s.state.open && s.state.i === 1);
  await until(() => s.state.i === 2, 3000);                               // indice puis temps écoulé
  assert.match(all(sock), /Indice/); assert.match(all(sock), /Temps écoulé/);
  endSession(s);
});

test('action ou vérité : choix, défi, fait, tour suivant, rotation équitable', async () => {
  assert.ok(VERITES.length >= 20 && ACTIONS.length >= 20);
  const { s, io, sock } = setup(actverite(), 3);
  await actionverite.start(s, io);
  const st = s.state, cur = st.cur, other = (cur + 1) % 3;
  assert.equal(await actionverite.text(s, T('action'), io, other), false);
  assert.equal(await actionverite.text(s, T('Vérité'), io, cur), true); assert.match(last(sock), /VÉRITÉ/);
  assert.equal(await actionverite.text(s, T('fait'), io, cur), true);
  assert.notEqual(st.cur, cur);
  const seen = new Set([cur, st.cur]);
  await actionverite.cmds.avsuivant(s, { num: s.players[0].id, sender: s.players[0].jid }, io);
  seen.add(st.cur); assert.equal(seen.size, 3);
  endSession(s);
});
function actverite() { return actionverite; }

test('course de chevaux : paris, course, gagnants, 3 courses', async () => {
  assert.match(horseLine(0, 3), /^1️⃣(▫️){3}🐎(▫️){5}🏁$/);
  const { s, io, sock } = setup(course, 2, { speed: 0.01 });
  await course.start(s, io);
  for (let n = 0; n < 3; n++) {
    await until(() => s.state.phase === 'bet' && s.state.n === n);
    assert.equal(await course.text(s, T('9'), io, 0), false);
    await course.text(s, T('2'), io, 0); await course.text(s, T('3'), io, 1);
  }
  await until(() => !sessions.has(s.chat), 8000);
  assert.match(all(sock), /remporte la course/); assert.match(last(sock), /Fin des courses/);
});
