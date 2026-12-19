// Undercover : civils, undercover et Mr White
import { pick, shuffle, noAccents } from '../helpers.js';
import { tag, indexOf, numEmoji } from './engine.js';

export const PAIRS = [['chat', 'chien'], ['café', 'thé'], ['plage', 'piscine'], ['pizza', 'tarte'], ['voiture', 'moto'], ['Spider-Man', 'Batman'], ['clown', 'magicien'], ['guitare', 'violon'], ['football', 'rugby'], ['pomme', 'poire'], ['lunettes', 'jumelles'], ['fromage', 'beurre'], ['hôpital', 'clinique'], ['mer', 'océan'], ['train', 'tramway'], ['stylo', 'crayon'], ['pull', 'veste'], ['douche', 'bain'], ['cinéma', 'théâtre'], ['lion', 'tigre'], ['sucre', 'miel'], ['avion', 'hélicoptère'], ['biscuit', 'gâteau'], ['livre', 'magazine'], ['maison', 'appartement'], ['soleil', 'lune'], ['ballon', 'balle'], ['école', 'université'], ['chocolat', 'caramel'], ['hiver', 'automne'], ['cirque', 'zoo'], ['araignée', 'scorpion'], ['masque', 'cagoule'], ['pompier', 'policier'], ['sushi', 'poisson cru'], ['vampire', 'fantôme'], ['jus d’orange', 'limonade'], ['smartphone', 'tablette'], ['restaurant', 'cantine'], ['mariage', 'baptême']];

export function rolesForUndercover(n) {
  const under = n >= 9 ? 2 : 1, white = n >= 6 ? 1 : 0;
  return shuffle([...Array(under).fill('undercover'), ...Array(white).fill('white'), ...Array(n - under - white).fill('civil')]);
}
export function winnerUndercover(roles, alive) {
  const a = roles.map((r, i) => (alive[i] ? r : null)).filter(Boolean);
  const bad = a.filter((r) => r !== 'civil').length, civ = a.length - bad;
  if (bad === 0) return 'civils';
  if (bad >= civ) return 'infiltres';
  return null;
}
export function tallyVotes(votes, aliveIdx) {
  const counts = {};
  for (const v of Object.values(votes)) counts[v] = (counts[v] || 0) + 1;
  const max = Math.max(0, ...Object.values(counts));
  const top = Object.keys(counts).filter((k) => counts[k] === max).map(Number).filter((i) => aliveIdx.includes(i));
  return { counts, max, top };
}
const LABEL = { civil: '🙂 Civil', undercover: '🕵️ Undercover', white: '⚪ Mr White' };

export const undercover = {
  id: 'undercover', name: 'Undercover', emoji: '🕵️', min: 3, max: 12, aliases: ['uc'],
  blurb: 'Un infiltré a un mot proche du vôtre. Démasquez-le sans trahir votre mot !',
  rules: 'Chacun reçoit un mot *en privé*. Les civils ont le même mot, l’undercover un mot voisin, Mr White (dès 6 joueurs) n’en a pas. Chacun donne un indice d’un seul mot dans le groupe, puis on vote : *.voter 3* (en privé ou dans le groupe). Le plus voté est éliminé. Mr White éliminé peut tenter *.deviner <mot>*.',
  async start(s, io) {
    const [a, b] = pick(PAIRS), flip = Math.random() < 0.5, civilWord = flip ? a : b, underWord = flip ? b : a;
    const roles = rolesForUndercover(s.players.length);
    s.state = { roles, civilWord, underWord, alive: s.players.map(() => true), votes: {}, round: 0, guesser: -1, phase: 'vote' };
    const ok = [];
    for (let i = 0; i < s.players.length; i++) {
      const r = roles[i], word = r === 'civil' ? civilWord : r === 'undercover' ? underWord : null;
      ok.push(await io.dm(s.players[i], `🕵️ *UNDERCOVER* — ${word ? `ton mot secret : *${word}*` : 'tu es *Mr White* : tu n’as aucun mot ! Écoute les indices et bluffe.'}\n_Ne le dis à personne. Donne un indice d’un seul mot quand ce sera ton tour._`));
    }
    const u = roles.filter((r) => r === 'undercover').length, w = roles.filter((r) => r === 'white').length;
    await io.say(`🕵️ *UNDERCOVER* — mots envoyés en privé !\nParmi vous : ${s.players.length - u - w} civils, ${u} undercover${w ? ', 1 Mr White' : ''}.`);
    await this.round(s, io);
  },
  list(s) { return s.players.map((p, i) => `${s.state.alive[i] ? numEmoji(i + 1) : '☠️'} ${tag(p)}`).join('\n'); },
  async round(s, io) {
    const st = s.state; st.round++; st.votes = {}; st.phase = 'vote';
    const order = shuffle(s.players.map((_, i) => i).filter((i) => st.alive[i]));
    await io.say(`🗣️ *Tour ${st.round}* — donnez un indice (un mot !) dans cet ordre :\n${order.map((i, k) => `${k + 1}. ${tag(s.players[i])}`).join('\n')}\n\n🗳️ Puis votez : *.voter <numéro>*\n${this.list(s)}`);
  },
  async vote(s, io, idx, nStr) {
    const st = s.state;
    if (st.phase !== 'vote') return io.say('🕸️ Ce n’est pas le moment de voter.');
    if (!st.alive[idx]) return io.say('☠️ Les éliminés ne votent plus.');
    const t = Number(nStr) - 1;
    if (!s.players[t] || !st.alive[t]) return io.say('🕸️ Numéro invalide.');
    if (t === idx) return io.say('🤡 Voter contre soi-même ? Original, mais non.');
    st.votes[idx] = t;
    const alive = s.players.map((_, i) => i).filter((i) => st.alive[i]);
    const done = alive.filter((i) => st.votes[i] !== undefined).length;
    await io.say(`🗳️ Vote enregistré (${done}/${alive.length}).`);
    if (done === alive.length) await this.resolve(s, io);
  },
  async resolve(s, io) {
    const st = s.state, alive = s.players.map((_, i) => i).filter((i) => st.alive[i]);
    const { counts, top } = tallyVotes(st.votes, alive);
    const detail = Object.entries(counts).map(([i, n]) => `${tag(s.players[i])} : ${n}`).join('\n') || 'aucun vote';
    if (top.length !== 1) { await io.say(`🗳️ *Résultat*\n${detail}\n\n🤝 Égalité : personne n’est éliminé. Nouveau tour !`); return this.round(s, io); }
    const v = top[0]; st.alive[v] = false;
    await io.say(`🗳️ *Résultat*\n${detail}\n\n☠️ ${tag(s.players[v])} est éliminé(e) : ${LABEL[st.roles[v]]}${st.roles[v] === 'civil' ? ` (mot : ${st.civilWord})` : st.roles[v] === 'undercover' ? ` (mot : ${st.underWord})` : ''}`);
    if (st.roles[v] === 'white') { st.phase = 'guess'; st.guesser = v; await io.say(`⚪ ${tag(s.players[v])}, dernière chance : *.deviner <mot des civils>*`); return; }
    return this.afterElim(s, io);
  },
  async afterElim(s, io) {
    const st = s.state, w = winnerUndercover(st.roles, st.alive);
    if (w) return this.finish(s, io, w);
    await this.round(s, io);
  },
  async guess(s, io, idx, word) {
    const st = s.state;
    if (st.phase !== 'guess' || idx !== st.guesser) return io.say('🕸️ Tu ne peux pas deviner maintenant.');
    if (noAccents(word).toLowerCase().trim() === noAccents(st.civilWord).toLowerCase()) { await io.say(`🎩 *${tag(s.players[idx])} a deviné « ${st.civilWord} » !* Mr White gagne tout seul. Bluff magistral.`); return this.reveal(s, io); }
    await io.say(`❌ Raté ! Le mot des civils était *${st.civilWord}*.`);
    return this.afterElim(s, io);
  },
  async finish(s, io, w) {
    await io.say(w === 'civils' ? '🏆 *Les civils gagnent !* Tous les infiltrés sont démasqués.' : '🏆 *Les infiltrés gagnent !* Ils sont trop nombreux pour être battus.');
    return this.reveal(s, io);
  },
  async reveal(s, io) {
    const st = s.state;
    await io.say(`🎭 *Révélations* (civils : ${st.civilWord} · undercover : ${st.underWord})\n` + s.players.map((p, i) => `${tag(p)} — ${LABEL[st.roles[i]]}`).join('\n'));
    io.end();
  },
  cmds: {
    async voter(s, c, io, args) { const i = indexOf(s, c); if (i >= 0) await undercover.vote(s, io, i, args[0]); },
    async depouiller(s, c, io) { if (s.state.phase === 'vote' && (c.isOwner || s.host.id === c.num)) await undercover.resolve(s, io); },
    async deviner(s, c, io, args) { const i = indexOf(s, c); if (i >= 0 && args.length) await undercover.guess(s, io, i, args.join(' ')); },
    async monmot(s, c, io) {
      const i = indexOf(s, c); if (i < 0) return; const st = s.state, r = st.roles[i];
      await io.dm(s.players[i], r === 'white' ? '⚪ Tu es Mr White : pas de mot.' : `🕵️ Ton mot : *${r === 'civil' ? st.civilWord : st.underWord}*`);
    },
  },
};
