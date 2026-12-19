// Yams (Yahtzee à la française)
import { rand } from '../helpers.js';
import { tag, indexOf } from './engine.js';

export const CATS = [
  ['as', '1️⃣ As'], ['deux', '2️⃣ Deux'], ['trois', '3️⃣ Trois'], ['quatre', '4️⃣ Quatre'], ['cinq', '5️⃣ Cinq'], ['six', '6️⃣ Six'],
  ['brelan', '🎰 Brelan'], ['carre', '🟦 Carré'], ['full', '🏠 Full'], ['petite', '➡️ Petite suite'], ['grande', '⏩ Grande suite'], ['yams', '🎲 Yams'], ['chance', '🍀 Chance'],
];
const UPPER = ['as', 'deux', 'trois', 'quatre', 'cinq', 'six'];
const sum = (d) => d.reduce((a, b) => a + b, 0);
const counts = (d) => { const c = Array(7).fill(0); d.forEach((x) => c[x]++); return c; };

export function scoreYams(dice, cat) {
  const c = counts(dice), idx = UPPER.indexOf(cat);
  if (idx >= 0) return c[idx + 1] * (idx + 1);
  const run = (len) => { for (let s = 1; s + len - 1 <= 6; s++) if (Array.from({ length: len }, (_, k) => c[s + k]).every((x) => x > 0)) return true; return false; };
  switch (cat) {
    case 'brelan': return c.some((x) => x >= 3) ? sum(dice) : 0;
    case 'carre': return c.some((x) => x >= 4) ? sum(dice) : 0;
    case 'full': return c.includes(3) && c.includes(2) ? 25 : 0;
    case 'petite': return run(4) ? 30 : 0;
    case 'grande': return run(5) ? 40 : 0;
    case 'yams': return c.includes(5) ? 50 : 0;
    case 'chance': return sum(dice);
    default: return 0;
  }
}
export const totals = (sheet) => {
  const up = UPPER.reduce((a, k) => a + (sheet[k] || 0), 0);
  const bonus = up >= 63 ? 35 : 0;
  return { up, bonus, total: Object.values(sheet).reduce((a, b) => a + b, 0) + bonus };
};
const faces = ['', '⚀', '⚁', '⚂', '⚃', '⚄', '⚅'];
const showDice = (d) => d.map((x, i) => `${i + 1}:${faces[x]}${x}`).join('  ');
const normalizeCat = (s) => { const x = String(s || '').toLowerCase().replace(/[éè]/g, 'e'); const alias = { 1: 'as', 2: 'deux', 3: 'trois', 4: 'quatre', 5: 'cinq', 6: 'six', petitesuite: 'petite', grandesuite: 'grande', carré: 'carre', suitepetite: 'petite' }; return alias[x] || x; };

export const yams = {
  id: 'yams', name: 'Yams', emoji: '🎲', min: 1, max: 6, aliases: ['yahtzee'],
  blurb: '13 tours, 5 dés, 3 lancers par tour : remplissez votre feuille de score.',
  rules: 'À ton tour : *.jeter* lance les 5 dés. Tu peux relancer jusqu’à 2 fois : *.jeter 1 4* relance les dés n°1 et n°4. Puis *.noter <catégorie>* (as, deux, trois, quatre, cinq, six, brelan, carre, full, petite, grande, yams, chance). *.feuille* montre ta feuille. Bonus de 35 si les 6 premières lignes totalisent 63+.',
  async start(s, io) {
    s.state = { turn: 0, dice: [], rolls: 0, sheets: s.players.map(() => ({})) };
    await io.say(`🎲 *YAMS* — 13 tours chacun. ${tag(s.players[0])} commence : *.jeter* !`);
  },
  async roll(s, io, idx, args) {
    const st = s.state;
    if (idx !== st.turn) return io.say('🤡 Pas ton tour.');
    if (st.rolls >= 3) return io.say('🕸️ Trois lancers déjà faits : *.noter <catégorie>*.');
    if (st.rolls === 0) st.dice = Array.from({ length: 5 }, () => rand(1, 6));
    else {
      const which = [...new Set(args.map(Number).filter((n) => n >= 1 && n <= 5))];
      if (!which.length) return io.say('🕸️ Indique les dés à relancer : *.jeter 1 3 5*');
      for (const n of which) st.dice[n - 1] = rand(1, 6);
    }
    st.rolls++;
    const avail = CATS.filter(([k]) => st.sheets[idx][k] === undefined).map(([k]) => `${k}:${scoreYams(st.dice, k)}`).join(' · ');
    await io.say(`🎲 ${tag(s.players[idx])} (lancer ${st.rolls}/3)\n${showDice(st.dice)}\n\n💡 ${avail}\n${st.rolls < 3 ? '🔁 *.jeter 1 2…* pour relancer, ou ' : ''}✍️ *.noter <catégorie>*`);
  },
  async note(s, io, idx, catRaw) {
    const st = s.state;
    if (idx !== st.turn) return io.say('🤡 Pas ton tour.');
    if (st.rolls === 0) return io.say('🕸️ Lance d’abord les dés (*.jeter*).');
    const cat = normalizeCat(catRaw);
    if (!CATS.some(([k]) => k === cat)) return io.say('🕸️ Catégorie inconnue : as, deux, trois, quatre, cinq, six, brelan, carre, full, petite, grande, yams, chance.');
    if (st.sheets[idx][cat] !== undefined) return io.say('🕸️ Cette ligne est déjà remplie.');
    const pts = scoreYams(st.dice, cat);
    st.sheets[idx][cat] = pts;
    await io.say(`✍️ ${tag(s.players[idx])} note *${pts}* en ${cat}${pts === 0 ? ' (aïe, un zéro, on fait semblant de rien)' : ''}. Total : ${totals(st.sheets[idx]).total}`);
    st.turn = (st.turn + 1) % s.players.length; st.rolls = 0; st.dice = [];
    if (s.players.every((_, i) => Object.keys(st.sheets[i]).length >= 13)) return this.finish(s, io);
    await io.say(`👉 ${tag(s.players[st.turn])}, *.jeter* !`);
  },
  sheetText(s, i) {
    const sh = s.state.sheets[i], t = totals(sh);
    return `📋 ${tag(s.players[i])}\n` + CATS.map(([k, l]) => `${l} : ${sh[k] === undefined ? '·' : sh[k]}`).join('\n') + `\nBonus : ${t.bonus} (haut : ${t.up}/63)\n*Total : ${t.total}*`;
  },
  async finish(s, io) {
    const rank = s.players.map((p, i) => ({ p, t: totals(s.state.sheets[i]).total })).sort((a, b) => b.t - a.t);
    await io.say(`🏁 *Fin de partie !*\n` + rank.map((r, i) => `${['🥇', '🥈', '🥉'][i] || i + 1 + '.'} ${tag(r.p)} — ${r.t} pts`).join('\n'));
    io.end();
  },
  cmds: {
    async jeter(s, c, io, args) { const i = indexOf(s, c); if (i >= 0) await yams.roll(s, io, i, args); },
    async noter(s, c, io, args) { const i = indexOf(s, c); if (i >= 0) await yams.note(s, io, i, args[0]); },
    async feuille(s, c, io) { const i = indexOf(s, c); if (i >= 0) await io.say(yams.sheetText(s, i)); },
  },
};
