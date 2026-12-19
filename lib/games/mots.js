// ============================================================
//  Jeux de mots au chrono : WCG (Word Chain Game) et Mot Chrono
//  Chacun son tour, le temps diminue, le dernier en jeu gagne.
//  Salle d’attente : on écrit « join », la partie démarre toute seule.
// ============================================================
import { pick } from '../helpers.js';
import { tag, indexOf, mkPlayer } from './engine.js';
import { wn, loadDict, plausible, needLetter } from './fun.js';

export const ATTENTE_MS = 45000;
const LETTRES = 'abcdefglmnoprstv'; // lettres qui offrent beaucoup de mots
const MOT = /^[a-zà-ÿ'’-]{3,25}$/i;
const connu = (mot) => { const dico = loadDict(); return dico ? dico.has(mot) : plausible(mot); };
const fini = (s) => s.phase === 'end';

// ---------------------------------------------------------------- Salle d’attente
const salle = {
  async onLobby(s, io) {
    io.later(ATTENTE_MS, async () => {
      if (s.phase !== 'lobby') return; // déjà lancée avec .lancerjeu
      if (s.players.length < s.def.min) { await io.say(`⌛ Personne n’a rejoint le ${s.def.name} : partie annulée.`); return io.end(); }
      s.phase = 'play';
      await s.def.start(s, io);
    });
    await io.say(`✍️ Écris *join* pour participer. Départ automatique dans *${ATTENTE_MS / 1000} s* (2 joueurs minimum).`);
  },
  async lobby(s, c, io) {
    if (!/^join$/i.test(c.text)) return false;
    if (indexOf(s, c) >= 0) { await io.say('🤡 Tu es déjà inscrit.'); return true; }
    if (s.players.length >= s.def.max) { await io.say('🎲 Partie complète.'); return true; }
    const joueur = mkPlayer(c);
    s.players.push(joueur);
    await io.say(`✅ ${tag(joueur)} rejoint la partie (${s.players.length} joueurs).`);
    return true;
  },
};

// ---------------------------------------------------------------- Tours de jeu
const etat = (s, lettre) => ({ vivants: s.players.map((_, i) => i), tour: 0, lettre, utilises: new Set(), mots: 0, n: 0, record: null, jeton: 0, minuterie: null });

async function demander(s, io, avant = '') {
  const st = s.state;
  if (fini(s)) return;
  const jeton = ++st.jeton, joueur = s.players[st.vivants[st.tour]], { min, ms } = s.def.regle(st);
  await io.say(`${avant ? avant + '\n\n' : ''}👉 ${tag(joueur)} : un mot qui commence par *${st.lettre.toUpperCase()}*, ${min} lettres minimum ⏱️ *${ms / 1000} s*`);
  if (jeton === st.jeton && !fini(s)) st.minuterie = io.later(ms, () => eliminer(s, io, jeton));
}

async function eliminer(s, io, jeton) {
  const st = s.state;
  if (fini(s) || jeton !== st.jeton) return;
  st.jeton++; st.n++;
  const [sorti] = st.vivants.splice(st.tour, 1);
  const annonce = `⌛ Temps écoulé ! ${tag(s.players[sorti])} est éliminé.`;
  if (st.vivants.length === 1) {
    const record = st.record ? `\n📏 Mot le plus long : *${st.record.texte}* (${tag(st.record.joueur)})` : '';
    await io.say(`${annonce}\n\n🏆 ${tag(s.players[st.vivants[0]])} gagne la partie !\n📊 Mots joués : ${st.mots}${record}`);
    return io.end();
  }
  if (st.tour >= st.vivants.length) st.tour = 0;
  await demander(s, io, annonce);
}

async function repondre(s, c, io, idx) {
  const st = s.state, brut = c.text.trim();
  if (fini(s) || st.vivants[st.tour] !== idx || !MOT.test(brut)) return false;
  const mot = wn(brut), { min } = s.def.regle(st);
  let refus = '';
  if (mot[0] !== st.lettre) refus = `Le mot doit commencer par *${st.lettre.toUpperCase()}*.`;
  else if (mot.length < min) refus = `Trop court : *${min} lettres* minimum.`;
  else if (st.utilises.has(mot)) refus = 'Mot déjà utilisé, trouve-en un autre !';
  else if (!connu(mot)) refus = `« ${brut} » : ${loadDict() ? 'je ne connais pas ce mot' : 'ça ne ressemble pas à un mot'}.`;
  if (refus) { await io.say(`🕸️ ${refus}`); return true; } // le chrono continue

  io.clear(st.minuterie); st.jeton++;
  st.utilises.add(mot); st.mots++; st.n++;
  if (!st.record || mot.length > st.record.taille) st.record = { texte: brut.toLowerCase(), taille: mot.length, joueur: s.players[idx] };
  s.def.suite(st, mot);
  st.tour = (st.tour + 1) % st.vivants.length;
  await demander(s, io, `✅ *${brut.toLowerCase()}*`);
  return true;
}

// ---------------------------------------------------------------- WCG
export const wcg = {
  ...salle,
  id: 'wcg', name: 'WCG', emoji: '⛓️', min: 2, max: 20, aliases: ['wordchain'],
  blurb: 'Word Chain Game : mots en chaîne, de plus en plus longs, temps réduit.',
  rules: 'Écris *join* pour entrer. À ton tour, donne un mot qui commence par la lettre demandée (la dernière du mot précédent ; si elle est difficile comme X ou Y, l’avant-dernière). Au début : *3 lettres* minimum et *40 s*. À chaque tour de table, les mots s’allongent (jusqu’à 8 lettres) et le temps baisse (jusqu’à 20 s). Trop lent = éliminé. Le dernier en jeu gagne.',
  regle(st) {
    const niveau = Math.floor(st.mots / st.vivants.length);
    return { min: Math.min(8, 3 + niveau), ms: Math.max(20000, 40000 - 5000 * niveau) };
  },
  suite(st, mot) { st.lettre = needLetter(mot); },
  async start(s, io) {
    s.state = etat(s, pick(LETTRES));
    await io.say(`⛓️ *WORD CHAIN GAME* : ${s.players.map(tag).join(' · ')}`);
    await demander(s, io);
  },
  text: repondre,
  cmds: {},
};

// ---------------------------------------------------------------- MOT CHRONO
export const motchrono = {
  ...salle,
  id: 'motchrono', name: 'Mot Chrono', emoji: '⏱️', min: 2, max: 20, aliases: ['lettrechrono'],
  blurb: 'Une lettre, un mot chacun son tour, et le temps diminue.',
  rules: 'Écris *join* pour entrer. Je tire *une lettre* pour toute la partie. Chacun son tour, donne un mot (3 lettres minimum) qui commence par elle, sans répéter un mot déjà dit. Tu as *20 s* au début, puis 1 s de moins à chaque tour (jamais moins de 5 s). Trop lent = éliminé. Pas de manches : le dernier en jeu gagne.',
  regle(st) { return { min: 3, ms: Math.max(5000, 20000 - 1000 * st.n) }; },
  suite() {}, // la lettre ne change pas
  async start(s, io) {
    s.state = etat(s, pick(LETTRES));
    await io.say(`⏱️ *MOT CHRONO* : ${s.players.map(tag).join(' · ')}\n🔤 Lettre de la partie : *${s.state.lettre.toUpperCase()}*`);
    await demander(s, io);
  },
  text: repondre,
  cmds: {},
};
