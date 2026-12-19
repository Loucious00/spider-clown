// Blackjack et Uno
import { shuffle } from '../helpers.js';
import { tag, indexOf } from './engine.js';

// ---------------------------------------------------------------- BLACKJACK
const RANKS = ['A', '2', '3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K'];
const SUITS = ['♠️', '♥️', '♦️', '♣️'];
export const newDeck = () => shuffle(SUITS.flatMap((s) => RANKS.map((r) => ({ r, s }))));
export const showCard = (c) => `${c.r}${c.s}`;
export function handValue(hand) {
  let total = 0, aces = 0;
  for (const c of hand) { if (c.r === 'A') { aces++; total += 11; } else total += ['J', 'Q', 'K'].includes(c.r) ? 10 : Number(c.r); }
  while (total > 21 && aces > 0) { total -= 10; aces--; }
  return total;
}
export const isBlackjack = (h) => h.length === 2 && handValue(h) === 21;
const showHand = (h) => h.map(showCard).join(' ') + ` (*${handValue(h)}*)`;

export const blackjack = {
  id: 'blackjack', name: 'Blackjack', emoji: '🃏', min: 1, max: 6, aliases: ['21', 'bj'],
  blurb: 'Approchez 21 sans le dépasser, face au croupier (le bot).',
  rules: 'Chacun son tour : *.tirer* pour une carte, *.rester* pour s’arrêter. Plus de 21 = éliminé. Le croupier tire jusqu’à 17. Les As valent 1 ou 11, les têtes 10.',
  async start(s, io) {
    const deck = newDeck();
    s.state = { deck, dealer: [deck.pop(), deck.pop()], hands: s.players.map(() => [deck.pop(), deck.pop()]), turn: 0, done: s.players.map(() => false) };
    const lines = s.players.map((p, i) => `${tag(p)} : ${showHand(s.state.hands[i])}`);
    await io.say(`🃏 *BLACKJACK* — le croupier montre ${showCard(s.state.dealer[0])} 🂠\n\n${lines.join('\n')}`);
    await this.next(s, io);
  },
  async next(s, io) {
    const st = s.state;
    while (st.turn < s.players.length && (st.done[st.turn] || isBlackjack(st.hands[st.turn]))) st.turn++;
    if (st.turn >= s.players.length) return this.dealer(s, io);
    await io.say(`👉 ${tag(s.players[st.turn])}, *.tirer* ou *.rester* ? (${showHand(st.hands[st.turn])})`);
  },
  async hit(s, io, idx) {
    const st = s.state;
    if (idx !== st.turn) return io.say('🤡 Pas ton tour, croupier-en-herbe.');
    st.hands[idx].push(st.deck.pop());
    const v = handValue(st.hands[idx]);
    if (v > 21) { st.done[idx] = true; await io.say(`💥 ${tag(s.players[idx])} : ${showHand(st.hands[idx])} — *brûlé* !`); st.turn++; return this.next(s, io); }
    if (v === 21) { st.done[idx] = true; await io.say(`🎯 ${tag(s.players[idx])} : ${showHand(st.hands[idx])} — 21 pile !`); st.turn++; return this.next(s, io); }
    await io.say(`${tag(s.players[idx])} : ${showHand(st.hands[idx])}\n*.tirer* ou *.rester* ?`);
  },
  async stand(s, io, idx) {
    const st = s.state;
    if (idx !== st.turn) return io.say('🤡 Pas ton tour.');
    st.done[idx] = true; st.turn++;
    await io.say(`✋ ${tag(s.players[idx])} reste à ${handValue(st.hands[idx])}.`);
    return this.next(s, io);
  },
  async dealer(s, io) {
    const st = s.state;
    while (handValue(st.dealer) < 17) st.dealer.push(st.deck.pop());
    const dv = handValue(st.dealer);
    const res = s.players.map((p, i) => {
      const h = st.hands[i], v = handValue(h);
      let r;
      if (v > 21) r = '❌ perdu (brûlé)';
      else if (isBlackjack(h) && !isBlackjack(st.dealer)) r = '🏆 Blackjack !';
      else if (dv > 21 || v > dv) r = '🏆 gagné';
      else if (v === dv) r = '🤝 égalité';
      else r = '❌ perdu';
      return `${tag(p)} (${v}) : ${r}`;
    });
    await io.say(`🎩 Croupier : ${showHand(st.dealer)}${dv > 21 ? ' — *il saute !*' : ''}\n\n${res.join('\n')}`);
    io.end();
  },
  cmds: {
    async tirer(s, c, io) { const i = indexOf(s, c); if (i >= 0) await blackjack.hit(s, io, i); },
    async rester(s, c, io) { const i = indexOf(s, c); if (i >= 0) await blackjack.stand(s, io, i); },
  },
};

// ---------------------------------------------------------------- UNO
export const COLORS = { r: '🔴', j: '🟡', v: '🟢', b: '🔵' };
const COLOR_NAMES = { r: 'r', rouge: 'r', j: 'j', jaune: 'j', v: 'v', vert: 'v', b: 'b', bleu: 'b' };
export const parseColor = (s) => COLOR_NAMES[String(s || '').toLowerCase()] || null;
const VAL = { skip: '⏭️', rev: '🔄', '+2': '+2', wild: '🌈', '+4': '🌈+4' };
export const showUno = (c) => (c.c ? COLORS[c.c] : '') + (VAL[c.v] || c.v);

export function newUnoDeck() {
  const d = [];
  for (const col of Object.keys(COLORS)) {
    d.push({ c: col, v: '0' });
    for (let i = 1; i <= 9; i++) d.push({ c: col, v: String(i) }, { c: col, v: String(i) });
    for (const v of ['skip', 'rev', '+2']) d.push({ c: col, v }, { c: col, v });
  }
  for (let i = 0; i < 4; i++) d.push({ c: null, v: 'wild' }, { c: null, v: '+4' });
  return shuffle(d);
}
export const canPlay = (card, top, color) => card.v === 'wild' || card.v === '+4' || card.c === color || card.v === top.v;

export const uno = {
  id: 'uno', name: 'Uno', emoji: '🃏', min: 2, max: 8, aliases: [],
  blurb: 'Le jeu de cartes culte : défaussez-vous de toutes vos cartes. Mains envoyées en privé.',
  rules: 'Ta main arrive en *privé*. Dans le groupe : *.poser 3* (numéro de la carte), *.poser 5 rouge* (couleur pour 🌈), *.piocher*, *.passer*, *.uno* quand il te reste 1 carte, *.contreuno* pour punir un oubli, *.main* pour revoir ta main. Cartes : ⏭️ saute, 🔄 sens inverse, +2, 🌈 joker, 🌈+4.',
  async start(s, io) {
    const deck = newUnoDeck();
    const hands = s.players.map(() => deck.splice(0, 7));
    let top = deck.pop();
    while (top.c === null || ['skip', 'rev', '+2'].includes(top.v)) { deck.unshift(top); top = deck.pop(); }
    s.state = { deck, discard: [top], hands, turn: 0, dir: 1, color: top.c, drawn: false, pendingUno: -1 };
    await io.say(`🃏 *UNO* — ${s.players.length} joueurs. Je vous envoie vos mains en privé !`);
    for (let i = 0; i < s.players.length; i++) await this.sendHand(s, io, i);
    await this.announce(s, io);
  },
  async sendHand(s, io, i, prefix = '🃏 *Ta main*') {
    const st = s.state;
    const list = st.hands[i].map((c, k) => `${k + 1}. ${showUno(c)}${canPlay(c, st.discard.at(-1), st.color) ? '' : ' ▫️'}`).join('\n');
    await io.dm(s.players[i], `${prefix} (${st.hands[i].length} cartes)\n${list}\n\n_Carte posée : ${showUno(st.discard.at(-1))} — couleur ${COLORS[st.color]}_`);
  },
  async announce(s, io, note = '') {
    const st = s.state, p = s.players[st.turn];
    const counts = s.players.map((q, i) => `${tag(q)} ${st.hands[i].length}🂠`).join(' · ');
    await io.say(`${note ? note + '\n\n' : ''}🂡 Sur la table : *${showUno(st.discard.at(-1))}* (couleur ${COLORS[st.color]})\n${counts}\n\n👉 ${tag(p)} : *.poser n*, *.piocher* ou *.passer*`);
    await this.sendHand(s, io, st.turn, '🃏 *C’est ton tour* —');
  },
  draw(st, n) {
    const out = [];
    for (let k = 0; k < n; k++) {
      if (!st.deck.length) { const top = st.discard.pop(); st.deck = shuffle(st.discard); st.discard = [top]; if (!st.deck.length) break; }
      out.push(st.deck.pop());
    }
    return out;
  },
  advance(s, steps = 1) {
    const st = s.state, n = s.players.length;
    st.turn = (((st.turn + st.dir * steps) % n) + n) % n;
    st.drawn = false;
  },
  async place(s, io, idx, numStr, colorStr) {
    const st = s.state;
    if (idx !== st.turn) return io.say('🤡 Ce n’est pas ton tour.');
    const k = Number(numStr) - 1, card = st.hands[idx][k];
    if (!card) return io.say('🕸️ Numéro de carte invalide (regarde ta main en privé, ou *.main*).');
    if (!canPlay(card, st.discard.at(-1), st.color)) return io.say(`🚫 ${showUno(card)} ne va ni sur ${showUno(st.discard.at(-1))} ni sur la couleur ${COLORS[st.color]}.`);
    let chosen = null;
    if (card.c === null) { chosen = parseColor(colorStr); if (!chosen) return io.say('🌈 Choisis une couleur : *.poser ' + numStr + ' rouge|jaune|vert|bleu*'); }
    st.hands[idx].splice(k, 1);
    st.discard.push(card);
    st.color = chosen || card.c;
    const me = s.players[idx];
    if (st.pendingUno >= 0 && st.pendingUno !== idx) st.pendingUno = -1;
    if (st.hands[idx].length === 0) { await io.say(`🏆🎉 *${tag(me)} pose sa dernière carte et gagne la partie !* Le chapiteau est en délire.`); return io.end(); }
    st.pendingUno = st.hands[idx].length === 1 ? idx : -1;
    let note = `${tag(me)} pose *${showUno(card)}*${chosen ? ` et choisit ${COLORS[chosen]}` : ''}.`;
    if (st.pendingUno === idx) note += `\n⚠️ Il lui reste 1 carte : *.uno* !`;
    let steps = 1;
    const nextIdx = () => (((st.turn + st.dir) % s.players.length) + s.players.length) % s.players.length;
    if (card.v === 'rev') { if (s.players.length === 2) steps = 2; else st.dir *= -1; note += ' 🔄'; }
    else if (card.v === 'skip') { steps = 2; note += ' ⏭️ le suivant passe son tour.'; }
    else if (card.v === '+2' || card.v === '+4') {
      const n = card.v === '+2' ? 2 : 4, v = nextIdx();
      st.hands[v].push(...this.draw(st, n));
      note += ` ${tag(s.players[v])} pioche ${n} et passe son tour !`;
      steps = 2;
      this.advance(s, steps);
      await this.sendHand(s, io, v, `🃏 *Tu as pioché ${n} cartes* —`);
      return this.announce(s, io, note);
    }
    this.advance(s, steps);
    await this.announce(s, io, note);
  },
  async pick(s, io, idx) {
    const st = s.state;
    if (idx !== st.turn) return io.say('🤡 Pas ton tour.');
    if (st.drawn) return io.say('🕸️ Tu as déjà pioché : pose ta carte ou *.passer*.');
    const [card] = this.draw(st, 1);
    if (!card) return io.say('🕸️ Plus de cartes à piocher !');
    st.hands[idx].push(card); st.drawn = true;
    await this.sendHand(s, io, idx, `🃏 *Tu pioches ${showUno(card)}* —`);
    if (canPlay(card, st.discard.at(-1), st.color)) return io.say(`${tag(s.players[idx])} pioche une carte jouable : *.poser ${st.hands[idx].length}* ou *.passer*.`);
    this.advance(s);
    await this.announce(s, io, `${tag(s.players[idx])} pioche et ne peut pas jouer.`);
  },
  async pass(s, io, idx) {
    const st = s.state;
    if (idx !== st.turn) return io.say('🤡 Pas ton tour.');
    if (!st.drawn) return io.say('🕸️ Pioche d’abord (*.piocher*).');
    this.advance(s);
    await this.announce(s, io, `${tag(s.players[idx])} passe.`);
  },
  cmds: {
    async poser(s, c, io, args) { const i = indexOf(s, c); if (i >= 0) await uno.place(s, io, i, args[0], args[1]); },
    async piocher(s, c, io) { const i = indexOf(s, c); if (i >= 0) await uno.pick(s, io, i); },
    async passer(s, c, io) { const i = indexOf(s, c); if (i >= 0) await uno.pass(s, io, i); },
    async main(s, c, io) { const i = indexOf(s, c); if (i >= 0) await uno.sendHand(s, io, i); },
    async uno(s, c, io) {
      const i = indexOf(s, c), st = s.state;
      if (i < 0) return;
      if (st.hands[i].length === 1) { if (st.pendingUno === i) st.pendingUno = -1; return io.say(`📣 *${tag(s.players[i])} : UNO !* 🔔`); }
      await io.say('🤡 Tu as plus d’une carte, inutile de crier.');
    },
    async contreuno(s, c, io) {
      const st = s.state, v = st.pendingUno;
      if (v < 0) return io.say('🕸️ Personne n’a oublié de dire UNO.');
      st.pendingUno = -1;
      st.hands[v].push(...uno.draw(st, 2));
      await io.say(`🚨 *Contre-UNO !* ${tag(s.players[v])} a oublié de crier et pioche 2 cartes.`);
      await uno.sendHand(s, io, v, '🃏 *Pénalité : +2* —');
    },
  },
};
