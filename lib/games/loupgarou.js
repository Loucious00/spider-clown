// ============================================================
//  Loup-Garou de Thiercelieux — version WhatsApp
//  Rôles : Loup-Garou, Villageois, Voyante, Sorcière, Chasseur, Cupidon
//  Les actions de nuit se font en message privé au bot.
// ============================================================
import { shuffle, pick } from '../helpers.js';
import { tag, indexOf, numEmoji } from './engine.js';

export const ROLES = {
  loup: { emoji: '🐺', name: 'Loup-Garou', team: 'loups', how: 'Chaque nuit, vous choisissez une victime avec les autres loups : *.manger <numéro>* (ici, en privé). Le jour, faites l’innocent.' },
  villageois: { emoji: '🧑‍🌾', name: 'Villageois', team: 'village', how: 'Pas de pouvoir, mais ton vote compte. Observe, accuse, survis.' },
  voyante: { emoji: '🔮', name: 'Voyante', team: 'village', how: 'Chaque nuit, découvre le rôle d’un joueur : *.voir <numéro>* (ici, en privé).' },
  sorciere: { emoji: '🧪', name: 'Sorcière', team: 'village', how: 'Tu as 1 potion de vie et 1 potion de mort. La nuit, je te dis qui est visé : *.sauver*, *.tuer <numéro>* ou *.rien* (ici, en privé). Une seule potion par nuit.' },
  chasseur: { emoji: '🏹', name: 'Chasseur', team: 'village', how: 'Si tu meurs, tu emportes quelqu’un avec toi : *.tirer <numéro>* (ici, en privé).' },
  cupidon: { emoji: '💘', name: 'Cupidon', team: 'village', how: 'La première nuit, lie deux joueurs : *.lier <n1> <n2>* (ici, en privé). Si l’un meurt, l’autre aussi.' },
};

export const wolvesFor = (n) => (n <= 6 ? 1 : n <= 9 ? 2 : n <= 13 ? 3 : n <= 17 ? 4 : 5);
export function rolesFor(n) {
  const out = Array(wolvesFor(n)).fill('loup');
  for (const [min, r] of [[5, 'voyante'], [6, 'sorciere'], [7, 'chasseur'], [8, 'cupidon']]) if (n >= min) out.push(r);
  while (out.length < n) out.push('villageois');
  return out.slice(0, n);
}

// Qui a gagné ? (null = la partie continue)
export function checkWin(roles, alive, lovers) {
  const idx = roles.map((_, i) => i).filter((i) => alive[i]);
  const wolves = idx.filter((i) => roles[i] === 'loup').length, others = idx.length - wolves;
  if (lovers && idx.length === 2 && lovers.every((l) => alive[l]) && ROLES[roles[lovers[0]]].team !== ROLES[roles[lovers[1]]].team) return 'amoureux';
  if (wolves === 0) return 'village';
  if (wolves >= others) return 'loups';
  return null;
}
// Dépouillement : renvoie les indices en tête (plusieurs = égalité)
export function topVotes(votes) {
  const c = {};
  for (const v of Object.values(votes)) c[v] = (c[v] || 0) + 1;
  const max = Math.max(0, ...Object.values(c));
  return { counts: c, max, top: max ? Object.keys(c).filter((k) => c[k] === max).map(Number) : [] };
}

const D = { night: 75000, witch: 40000, hunter: 40000, day: 150000 };

export const loupgarou = {
  id: 'loupgarou', name: 'Loup-Garou', emoji: '🐺', min: 5, max: 18, groupOnly: true, aliases: ['lg'],
  blurb: 'Le jeu culte : le village dort, les loups chassent. Voyante, Sorcière, Chasseur, Cupidon.',
  rules: 'Rôles secrets envoyés en *privé*. Chaque *nuit*, les loups dévorent un villageois (et les pouvoirs agissent en privé). Chaque *jour*, le village débat puis vote : *.voter <numéro>* dans le groupe. Les villageois gagnent s’ils éliminent tous les loups ; les loups gagnent quand ils sont aussi nombreux que les autres.',
  async start(s, io) {
    const roles = shuffle(rolesFor(s.players.length));
    s.state = { roles, alive: s.players.map(() => true), lovers: null, potions: { heal: true, poison: true }, nightCount: 0, token: 0, phase: 'init', hunterQueue: [], night: null, votes: {} };
    for (let i = 0; i < s.players.length; i++) {
      const r = ROLES[roles[i]];
      const mates = roles[i] === 'loup' ? `\n🐺 Tes complices : ${s.players.filter((_, k) => roles[k] === 'loup' && k !== i).map((p) => `${numEmoji(k_of(s, p))} ${tag(p)}`).join(', ') || 'aucun, tu es seul(e) !'}` : '';
      await io.dm(s.players[i], `🐺 *LOUP-GAROU* — ton rôle : ${r.emoji} *${r.name}*\n${r.how}${mates}\n\n${this.numbered(s)}`);
    }
    const comp = {};
    roles.forEach((r) => (comp[r] = (comp[r] || 0) + 1));
    await io.say(`🐺 *LE LOUP-GAROU COMMENCE* — rôles envoyés en privé !\nDans le village : ${Object.entries(comp).map(([r, n]) => `${ROLES[r].emoji} ${n} ${ROLES[r].name}`).join(' · ')}\n\n${this.numbered(s)}`);
    await this.night(s, io);
  },
  numbered(s) { const st = s.state; return '👥 *Joueurs*\n' + s.players.map((p, i) => `${st && !st.alive[i] ? '☠️' : numEmoji(i + 1)} ${tag(p)}`).join('\n'); },
  aliveIdx(s) { return s.players.map((_, i) => i).filter((i) => s.state.alive[i]); },
  has(s, role) { return this.aliveIdx(s).filter((i) => s.state.roles[i] === role); },

  // ------------------------------------------------------------ NUIT
  async night(s, io) {
    const st = s.state;
    st.phase = 'night'; st.token++; st.votes = {};
    st.nightCount++;
    const n = st.night = { n: st.nightCount, wolfVotes: {}, victim: null, wolvesDone: false, seerDone: !this.has(s, 'voyante').length, cupidDone: !(st.nightCount === 1 && this.has(s, 'cupidon').length), witchAsked: false, witchDone: false, saved: false, poisoned: null };
    await io.say(`🌙 *Nuit ${n.n}* — le village s’endort… 😴\nLes pouvoirs agissent en privé. Chut.`);
    const list = this.numbered(s);
    for (const i of this.has(s, 'cupidon')) if (!n.cupidDone) await io.dm(s.players[i], `💘 Cupidon, lie deux joueurs : *.lier <n1> <n2>*\n\n${list}`);
    for (const i of this.has(s, 'voyante')) await io.dm(s.players[i], `🔮 Voyante, qui veux-tu sonder ? *.voir <numéro>*\n\n${list}`);
    for (const i of this.has(s, 'loup')) await io.dm(s.players[i], `🐺 Loups, qui dévorez-vous ? *.manger <numéro>*\n\n${list}`);
    const token = st.token;
    io.later(D.night, () => { if (st.token === token && st.phase === 'night') return this.forceNight(s, io); });
  },
  async progress(s, io) {
    const st = s.state, n = st.night;
    if (st.phase !== 'night') return;
    if (n.wolvesDone && !n.witchAsked) {
      n.witchAsked = true;
      const w = this.has(s, 'sorciere')[0];
      if (w !== undefined && (st.potions.heal || st.potions.poison)) {
        const victim = n.victim !== null ? `*${numEmoji(n.victim + 1)} ${tag(s.players[n.victim])}*` : '*personne* (les loups n’ont pas mordu)';
        await io.dm(s.players[w], `🧪 Sorcière, les loups visent : ${victim}\n${st.potions.heal && n.victim !== null ? '• *.sauver* (potion de vie)\n' : ''}${st.potions.poison ? '• *.tuer <numéro>* (potion de mort)\n' : ''}• *.rien*\n\n${this.numbered(s)}`);
        const token = st.token;
        io.later(D.witch, () => { if (st.token === token && st.phase === 'night' && !n.witchDone) { n.witchDone = true; return this.progress(s, io); } });
        return;
      }
      n.witchDone = true;
    }
    if (n.cupidDone && n.seerDone && n.wolvesDone && n.witchDone) return this.dawn(s, io);
  },
  async forceNight(s, io) {
    const n = s.state.night;
    n.cupidDone = n.seerDone = true;
    if (!n.wolvesDone) this.resolveWolves(s);
    return this.progress(s, io); // interroge la sorcière si besoin, sinon passe à l'aube
  },
  resolveWolves(s) {
    const n = s.state.night, { top } = topVotes(n.wolfVotes);
    n.victim = top.length ? pick(top) : null;
    n.wolvesDone = true;
  },
  async kill(s, io, i, cause) {
    const st = s.state;
    if (!st.alive[i]) return;
    st.alive[i] = false;
    const r = ROLES[st.roles[i]];
    const why = { loups: 'dévoré(e) par les loups', poison: 'empoisonné(e)', vote: 'éliminé(e) par le village', chasseur: 'abattu(e) par le chasseur', chagrin: 'mort(e) de chagrin' }[cause] || 'mort(e)';
    await io.say(`☠️ ${tag(s.players[i])} est ${why}. C’était ${r.emoji} *${r.name}*.`);
    if (st.roles[i] === 'chasseur') st.hunterQueue.push(i);
    if (st.lovers && st.lovers.includes(i)) {
      const p = st.lovers.find((x) => x !== i);
      if (st.alive[p]) { await io.say(`💔 ${tag(s.players[p])} ne survit pas à la perte de son amoureux(se)…`); await this.kill(s, io, p, 'chagrin'); }
    }
  },
  async dawn(s, io) {
    const st = s.state, n = st.night;
    if (st.phase !== 'night') return;
    st.phase = 'dawn'; st.token++;
    await io.say('☀️ *Le jour se lève sur le village…*');
    const deaths = [];
    if (n.victim !== null && !n.saved) deaths.push([n.victim, 'loups']);
    if (n.poisoned !== null && !deaths.some(([i]) => i === n.poisoned)) deaths.push([n.poisoned, 'poison']);
    if (!deaths.length) await io.say('🕊️ Miracle : personne n’est mort cette nuit.');
    for (const [i, cause] of deaths) await this.kill(s, io, i, cause);
    return this.after(s, io, () => this.day(s, io));
  },
  // Après des morts : chasseurs d'abord, puis victoire éventuelle, sinon la suite
  async after(s, io, next) {
    const st = s.state;
    if (st.hunterQueue.length) {
      const h = st.hunterQueue.shift();
      st.phase = 'hunter'; st.hunter = h; st.token++;
      await io.say(`🏹 ${tag(s.players[h])} était Chasseur : il a quelques secondes pour tirer une dernière fois !`);
      await io.dm(s.players[h], `🏹 Tu es mort(e)… mais tu tires ! *.tirer <numéro>*\n\n${this.numbered(s)}`);
      const token = st.token;
      io.later(D.hunter, async () => { if (st.token === token && st.phase === 'hunter') { const t = pick(this.aliveIdx(s)); if (t !== undefined) await this.shoot(s, io, h, t + 1, next); } });
      st.afterHunter = next;
      return;
    }
    const w = checkWin(st.roles, st.alive, st.lovers);
    if (w) return this.finish(s, io, w);
    return next();
  },
  async shoot(s, io, h, nStr, next) {
    const st = s.state, t = Number(nStr) - 1;
    if (st.phase !== 'hunter' || st.hunter !== h) return;
    if (!s.players[t] || !st.alive[t]) return io.dm(s.players[h], '🕸️ Numéro invalide ou déjà mort.');
    st.token++; st.phase = 'dawn';
    await io.say(`🏹 *Bang !* ${tag(s.players[h])} emporte ${tag(s.players[t])} dans sa chute.`);
    await this.kill(s, io, t, 'chasseur');
    return this.after(s, io, next || st.afterHunter);
  },

  // ------------------------------------------------------------ JOUR
  async day(s, io) {
    const st = s.state;
    st.phase = 'day'; st.votes = {}; st.token++;
    await io.say(`🗣️ *Jour ${st.nightCount}* — le village débat !\n${this.numbered(s)}\n\n🗳️ Votez avec *.voter <numéro>* (le vote se clôt quand tout le monde a voté, ou dans ${Math.round(D.day / 60000 * 10) / 10} min).`);
    const token = st.token;
    io.later(D.day, () => { if (st.token === token && st.phase === 'day') return this.resolveVote(s, io); });
  },
  async vote(s, io, idx, nStr) {
    const st = s.state;
    if (st.phase !== 'day') return io.say('🕸️ Pas de vote en ce moment (c’est la nuit ?).');
    if (!st.alive[idx]) return io.say('☠️ Les morts ne votent pas.');
    const t = Number(nStr) - 1;
    if (!s.players[t] || !st.alive[t]) return io.say('🕸️ Numéro invalide.');
    st.votes[idx] = t;
    const alive = this.aliveIdx(s), done = alive.filter((i) => st.votes[i] !== undefined).length;
    await io.say(`🗳️ ${tag(s.players[idx])} vote contre ${tag(s.players[t])} (${done}/${alive.length})`);
    if (done === alive.length) await this.resolveVote(s, io);
  },
  async resolveVote(s, io) {
    const st = s.state;
    if (st.phase !== 'day') return;
    st.phase = 'dawn'; st.token++;
    const { counts, top } = topVotes(st.votes);
    const detail = Object.entries(counts).map(([i, c]) => `${tag(s.players[i])} : ${c}`).join(' · ') || 'aucun vote';
    if (top.length !== 1) { await io.say(`🗳️ *Résultat* — ${detail}\n🤝 Égalité (ou silence) : personne n’est éliminé aujourd’hui.`); return this.after(s, io, () => this.night(s, io)); }
    await io.say(`🗳️ *Résultat* — ${detail}`);
    await this.kill(s, io, top[0], 'vote');
    return this.after(s, io, () => this.night(s, io));
  },

  // ------------------------------------------------------------ FIN
  async finish(s, io, w) {
    const st = s.state;
    const title = { village: '🏆 *LE VILLAGE GAGNE !* Plus aucun loup dans les parages. 🌅', loups: '🏆 *LES LOUPS GAGNENT !* Le village a été dévoré. 🌕🐺', amoureux: '💘🏆 *LES AMOUREUX GAGNENT !* L’amour est plus fort que tout.' }[w];
    await io.say(`${title}\n\n🎭 *Rôles*\n` + s.players.map((p, i) => `${st.alive[i] ? '🙂' : '☠️'} ${tag(p)} — ${ROLES[st.roles[i]].emoji} ${ROLES[st.roles[i]].name}`).join('\n') + (st.lovers ? `\n💘 Amoureux : ${st.lovers.map((i) => tag(s.players[i])).join(' & ')}` : ''));
    io.end();
  },

  // ------------------------------------------------------------ ACTIONS PRIVÉES
  actor(s, c, role) {
    const i = indexOf(s, c), st = s.state;
    if (i < 0) return { err: null };
    if (st.roles[i] !== role) return { err: '🕸️ Ce pouvoir n’est pas le tien.' };
    if (!st.alive[i] && role !== 'chasseur') return { err: '☠️ Tu es mort(e).' };
    return { i };
  },
  cmds: {
    async manger(s, c, io, args) {
      const st = s.state, { i, err } = loupgarou.actor(s, c, 'loup'); if (err !== undefined) return err && c.reply(err);
      if (st.phase !== 'night' || st.night.wolvesDone) return c.reply('🕸️ Ce n’est pas le moment.');
      const t = Number(args[0]) - 1;
      if (!s.players[t] || !st.alive[t] || st.roles[t] === 'loup') return c.reply('🕸️ Choisis un joueur vivant qui n’est pas un loup.');
      st.night.wolfVotes[i] = t;
      for (const w of loupgarou.has(s, 'loup')) if (w !== i) await io.dm(s.players[w], `🐺 ${tag(s.players[i])} vote pour ${numEmoji(t + 1)} ${tag(s.players[t])}`);
      await c.reply(`🐺 Vote enregistré : ${numEmoji(t + 1)} ${tag(s.players[t])}`);
      if (loupgarou.has(s, 'loup').every((w) => st.night.wolfVotes[w] !== undefined)) { loupgarou.resolveWolves(s); await loupgarou.progress(s, io); }
    },
    async voir(s, c, io, args) {
      const st = s.state, { i, err } = loupgarou.actor(s, c, 'voyante'); if (err !== undefined) return err && c.reply(err);
      if (st.phase !== 'night' || st.night.seerDone) return c.reply('🕸️ Tu as déjà sondé cette nuit.');
      const t = Number(args[0]) - 1;
      if (!s.players[t] || !st.alive[t]) return c.reply('🕸️ Numéro invalide.');
      st.night.seerDone = true;
      const r = ROLES[st.roles[t]];
      await c.reply(`🔮 ${numEmoji(t + 1)} ${tag(s.players[t])} est… ${r.emoji} *${r.name}* !`);
      await loupgarou.progress(s, io);
    },
    async lier(s, c, io, args) {
      const st = s.state, { err } = loupgarou.actor(s, c, 'cupidon'); if (err !== undefined) return err && c.reply(err);
      if (st.phase !== 'night' || st.night.cupidDone) return c.reply('🕸️ Les flèches sont déjà parties.');
      const a = Number(args[0]) - 1, b = Number(args[1]) - 1;
      if (a === b || ![a, b].every((x) => s.players[x] && st.alive[x])) return c.reply('🕸️ Choisis deux joueurs différents : *.lier 2 5*');
      st.lovers = [a, b]; st.night.cupidDone = true;
      await c.reply('💘 Flèches tirées !');
      for (const [x, y] of [[a, b], [b, a]]) await io.dm(s.players[x], `💘 Tu es amoureux(se) de ${numEmoji(y + 1)} ${tag(s.players[y])} (${ROLES[st.roles[y]].emoji} ${ROLES[st.roles[y]].name}). Si l’un de vous meurt, l’autre aussi. Vous gagnez ensemble s’il ne reste que vous deux.`);
      await loupgarou.progress(s, io);
    },
    async sauver(s, c, io) {
      const st = s.state, { err } = loupgarou.actor(s, c, 'sorciere'); if (err !== undefined) return err && c.reply(err);
      const n = st.night;
      if (st.phase !== 'night' || !n.witchAsked || n.witchDone) return c.reply('🕸️ Pas maintenant.');
      if (!st.potions.heal || n.victim === null) return c.reply('🕸️ Rien à sauver (ou plus de potion de vie).');
      st.potions.heal = false; n.saved = true; n.witchDone = true;
      await c.reply('🧪 Potion de vie utilisée. La victime vivra.');
      await loupgarou.progress(s, io);
    },
    async tuer(s, c, io, args) {
      const st = s.state, { err } = loupgarou.actor(s, c, 'sorciere'); if (err !== undefined) return err && c.reply(err);
      const n = st.night;
      if (st.phase !== 'night' || !n.witchAsked || n.witchDone) return c.reply('🕸️ Pas maintenant.');
      const t = Number(args[0]) - 1;
      if (!st.potions.poison) return c.reply('🕸️ Plus de potion de mort.');
      if (!s.players[t] || !st.alive[t]) return c.reply('🕸️ Numéro invalide.');
      st.potions.poison = false; n.poisoned = t; n.witchDone = true;
      await c.reply(`☠️ Potion de mort versée sur ${tag(s.players[t])}…`);
      await loupgarou.progress(s, io);
    },
    async rien(s, c, io) {
      const st = s.state, { err } = loupgarou.actor(s, c, 'sorciere'); if (err !== undefined) return err && c.reply(err);
      const n = st.night;
      if (st.phase !== 'night' || !n.witchAsked || n.witchDone) return c.reply('🕸️ Pas maintenant.');
      n.witchDone = true; await c.reply('🧪 Tu ranges tes fioles.'); await loupgarou.progress(s, io);
    },
    async tirer(s, c, io, args) {
      const st = s.state, i = indexOf(s, c);
      if (i < 0 || st.phase !== 'hunter' || st.hunter !== i) return c.reply('🕸️ Tu n’as personne à abattre maintenant.');
      await loupgarou.shoot(s, io, i, args[0], st.afterHunter);
    },
    async voter(s, c, io, args) { const i = indexOf(s, c); if (i >= 0) await loupgarou.vote(s, io, i, args[0]); },
    async monrole(s, c, io) {
      const i = indexOf(s, c); if (i < 0) return;
      const r = ROLES[s.state.roles[i]];
      await io.dm(s.players[i], `${r.emoji} Ton rôle : *${r.name}*\n${r.how}\n\n${loupgarou.numbered(s)}`);
    },
  },
};
const k_of = (s, p) => s.players.findIndex((q) => q.id === p.id) + 1;
