import { cmd } from '../lib/core.js';
import { GAMES, byId, sessions, createSession, ioFor, endSession, mkPlayer, mkAI, lobbyText, tag, indexOf, sessionForDM } from '../lib/games/index.js';
import { card, section } from '../lib/ui.js';
import { MSG } from '../lib/theme.js';
import { first } from '../lib/helpers.js';

const J = (name, o) => cmd({ cat: 'jeux', sub: o.sub || 'Salle de jeux', ...o, name });
const canStart = (c) => c.isOwner || c.isPremium || c.db.data.global.jeuxOuverts;
const silentOrReply = (c, t) => (c.level === 'user' ? null : c.reply(t));

// ---------- Catalogue ----------
J('jeux', { aliases: ['chapiteau', 'jeuxliste'], desc: 'Liste des jeux de société', run: async (c) => {
  const P = c.prefix;
  await c.reply(card('🎲', 'Chapiteau des jeux', GAMES.flatMap((g) => [`${g.emoji} *${g.name}* (${g.min === g.max ? g.min : g.min + '–' + g.max} j.)`, `   ${first(g.blurb, 60)}`, `   ▸ ${P}jouer ${g.id}`]), `${P}regle <jeu> pour les règles`));
} });
J('regle', { aliases: ['reglejeu'], desc: 'Règles d’un jeu', usage: 'jeu', open: false, run: async (c) => {
  const g = byId(c.args[0] || ''); if (!g) return c.reply('🎲 Jeu inconnu. Tape *.jeux*.');
  await c.reply(card(g.emoji, g.name, [g.blurb, '', g.rules, '', `👥 ${g.min}–${g.max} joueurs${g.groupOnly ? ' · en groupe' : ''}`], `.jouer ${g.id}`));
} });

// ---------- Salle d'attente ----------
J('jouer', { aliases: ['partie', 'newgame'], desc: 'Ouvre une partie (voir .jeux pour la liste complète)', usage: 'jeu', run: (c) => startLobby(c, byId(c.args[0] || '')) });
async function startLobby(c, g) {
  if (!g) return c.reply('🎲 Quel jeu ? Tape *.jeux* pour la liste.');
  if (!canStart(c)) return;
  if (g.groupOnly && !c.isGroup) return c.reply(`${g.emoji} ${g.name} se joue en groupe.`);
  if (sessions.has(c.jid)) return c.reply('🎲 Une partie est déjà en cours ici (*.stopjeu* pour l’arrêter).');
  const wantsAI = c.args.some((a) => /^ia$/i.test(a));
  if (wantsAI && !g.ai) return c.reply(`🤖 ${g.name} ne se joue pas contre l’IA (pas un duel à 2). Essaie *.morpion ia* ou *.puissance4 ia*.`);
  const s = createSession({ sock: c.sock, chat: c.jid, def: g, host: mkPlayer(c) });
  s.sock = c.sock;
  if (g.max === 1) { // jeu solo : démarre tout de suite, pas de salle d'attente
    s.phase = 'play'; s.touched = Date.now();
    await c.here(`${g.emoji} *${g.name.toUpperCase()}* — ${tag(s.host)}\n📖 ${g.blurb}`, { mentions: [s.host.jid] });
    return s.def.start(s, ioFor(s));
  }
  if (wantsAI) {
    s.players.push(mkAI());
    s.phase = 'play'; s.touched = Date.now();
    await c.here(`${g.emoji} *${g.name.toUpperCase()}* — ${tag(s.host)} contre 🤖 *IA*\n📖 ${g.blurb}`, { mentions: [s.host.jid] });
    return s.def.start(s, ioFor(s));
  }
  await c.here(lobbyText(s) + `\n\n📖 ${g.blurb}`, { mentions: [s.host.jid] });
  await g.onLobby?.(s, ioFor(s)); // salle avec « join » et départ automatique (WCG, Mot Chrono)
}
for (const g of GAMES) {
  if (g.id === 'uno') continue; // « .uno » sert aussi à crier UNO : voir plus bas
  J(g.id, { sub: 'Lancer un jeu', aliases: g.aliases || [], desc: `${g.emoji} ${g.name} : ${g.blurb}`, run: (c) => startLobby(c, g) });
}

J('uno', { sub: 'Lancer un jeu', hidden: false, open: true, desc: '🃏 Uno : ouvre une partie (ou crie UNO en cours de partie)', run: (c) => dispatch('uno', c) });
J('rejoindre', { aliases: ['join'], open: true, desc: 'Rejoint la partie en attente', run: async (c) => {
  const s = sessions.get(c.jid);
  if (!s) return silentOrReply(c, '🎲 Aucune partie ouverte ici. Lance-en une avec *.jouer*.');
  if (s.phase !== 'lobby') return c.here('🎲 La partie a déjà commencé, désolé !');
  if (indexOf(s, c) >= 0) return c.here('🤡 Tu es déjà dans la partie.');
  if (s.players.length >= s.def.max) return c.here('🎲 Partie complète.');
  s.players.push(mkPlayer(c)); s.touched = Date.now();
  if (s.players.length === s.def.max) return begin(c, s); // salle pleine : plus la peine d'attendre
  await c.here(lobbyText(s), { mentions: s.players.map((p) => p.jid) });
} });
J('quitterjeu', { aliases: ['leavegame'], open: true, desc: 'Quitte la salle d’attente', run: async (c) => {
  const s = sessions.get(c.jid); if (!s) return;
  if (s.phase !== 'lobby') return c.here('🎲 Trop tard pour partir, la partie est lancée !');
  const i = indexOf(s, c); if (i < 0) return;
  if (s.players[i].id === s.host.id) { endSession(s); return c.here('🎲 L’hôte part : partie annulée.'); }
  s.players.splice(i, 1); await c.here(lobbyText(s), { mentions: s.players.map((p) => p.jid) });
} });
async function begin(c, s) {
  s.phase = 'play'; s.touched = Date.now(); s.sock = c.sock;
  await s.def.start(s, ioFor(s));
}
J('lancerjeu', { aliases: ['go', 'startgame'], open: true, desc: 'Démarre la partie (hôte)', run: async (c) => {
  const s = sessions.get(c.jid); if (!s || s.phase !== 'lobby') return;
  if (!(c.isOwner || s.host.id === c.num)) return c.here('🎲 Seul l’hôte peut lancer la partie.');
  if (s.players.length < s.def.min) return c.here(`🎲 Il faut au moins ${s.def.min} joueur(s) (${s.players.length} ici).`);
  await begin(c, s);
} });
J('stopjeu', { aliases: ['finjeu', 'stopgame'], open: true, desc: 'Arrête la partie (hôte, admin ou proprio)', run: async (c) => {
  const s = sessions.get(c.jid); if (!s) return silentOrReply(c, '🎲 Aucune partie en cours.');
  if (!(c.isOwner || c.isAdmin || s.host.id === c.num)) return;
  endSession(s); await c.here('🛑 Partie arrêtée. Le chapiteau se vide.');
} });
J('joueurs', { aliases: ['players'], open: true, desc: 'Joueurs de la partie en cours', run: async (c) => {
  const s = sessions.get(c.jid); if (!s) return silentOrReply(c, '🎲 Aucune partie en cours.');
  if (s.def.id === 'loupgarou' && s.phase === 'play') return c.here(s.def.numbered(s), { mentions: s.players.map((p) => p.jid) });
  if (s.def.id === 'undercover' && s.phase === 'play') return c.here(s.def.list(s), { mentions: s.players.map((p) => p.jid) });
  await c.here(lobbyText(s), { mentions: s.players.map((p) => p.jid) });
} });

// ---------- Commandes de jeu (une seule entrée par nom, routée selon la partie en cours) ----------
const names = new Set();
for (const g of GAMES) for (const n of Object.keys(g.cmds || {})) names.add(n);
const used = new Set();
async function dispatch(name, c) {
  let s = sessions.get(c.jid);
  if (!s && !c.isGroup) s = sessionForDM(c);
  if (!s || s.phase !== 'play' || !s.def.cmds?.[name]) {
    if (name === 'uno') return startLobby(c, byId('uno'));
    return c.level === 'user' ? null : c.reply('🎲 Pas de partie correspondante en cours. Tape *.jeux*.');
  }
  const io = ioFor(s);
  if (indexOf(s, c) < 0) return c.level === 'user' ? null : c.reply('🎲 Tu ne joues pas dans cette partie.');
  s.touched = Date.now();
  await s.def.cmds[name](s, c, io, c.args);
}
for (const n of names) {
  if (n === 'uno') continue;
  const g = GAMES.filter((x) => x.cmds?.[n]).map((x) => x.name).join(' / ');
  J(n, { sub: 'En jeu', open: true, hidden: true, desc: `Action de jeu (${g})`, run: (c) => dispatch(n, c) });
}
