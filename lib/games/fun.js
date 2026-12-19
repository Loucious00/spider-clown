// ============================================================
//  Jeux V12 : jeux de mots et jeux de soirée
//  Mots éclair, Petit Bac, Chaîne de mots, Course de frappe, Calcul mental, Qui veut gagner,
//  Duel de réflexes, Patate chaude, Drapeaux, Action ou vérité, Course de chevaux.
//  Même contrat que lib/games/extra.js.
// ============================================================
import fs from 'node:fs';
import { pick, shuffle, noAccents, rand } from '../helpers.js';
import { tag, indexOf, numEmoji } from './engine.js';
import { WORDS } from './simple.js';
import { buildQuiz, ranking, rankText } from './extra.js';

const ended = (s) => s.phase === 'end';
const secs = (ms) => Math.round(ms / 1000);
export const wn = (t) => noAccents(String(t)).toLowerCase().replace(/[^a-z]/g, '');       // lettres seules
export const an = (t) => noAccents(String(t)).toLowerCase().replace(/[^a-z0-9]/g, '');    // lettres + chiffres
const clearAll = (io, list) => { for (const t of list || []) io.clear(t); };
const money = (n) => String(n).replace(/\B(?=(\d{3})+(?!\d))/g, ' ');
const SHAPE = /^[a-zà-ÿ'’-]{3,25}$/i;

// ---------- Dictionnaire facultatif ----------
// Dépose un fichier data/mots.txt (un mot par ligne, ≥ 1000 mots) ou pointe MOTS_FILE vers lui :
// les jeux de mots libres deviennent alors stricts. Sans fichier, on filtre seulement les faux mots évidents.
let DICT;
export function loadDict(file = process.env.MOTS_FILE || new URL('../../data/mots.txt', import.meta.url)) {
  if (DICT !== undefined) return DICT;
  try { const d = new Set(fs.readFileSync(file, 'utf8').split(/\r?\n/).map(wn).filter(Boolean)); DICT = d.size >= 1000 ? d : null; } catch { DICT = null; }
  return DICT;
}
export const resetDict = () => { DICT = undefined; };
export const plausible = (w) => w.length >= 3 && w.length <= 18 && /[aeiouy]/.test(w) && !/(.)\1\1/.test(w) && !/[^aeiouy]{6}/.test(w);
const wordKnown = (w) => { const d = loadDict(); return d ? d.has(w) : plausible(w); };
// Verdict sur un mot libre : { silent } = ce n'est pas une proposition (on ignore) ; { ok:false, why } = refusé
export function checkFreeWord(raw, letter) {
  const t = String(raw).trim();
  if (!SHAPE.test(t)) return { ok: false, silent: true };
  const w = wn(t);
  if (!w || w[0] !== letter) return { ok: false, silent: true };
  if (!wordKnown(w)) return { ok: false, why: loadDict() ? 'je ne connais pas ce mot' : 'ça ne ressemble pas à un mot' };
  return { ok: true, w };
}
const wordPts = (w) => (w.length >= 7 ? 3 : w.length >= 5 ? 2 : 1);
const LETTER_POOL = 'abcdefghilmnoprstuv';

// ================================================================ MOTS ÉCLAIR
export const ECLAIR_ROUNDS = 5, ECLAIR_MS = 45000;
export const motseclair = {
  id: 'motseclair', name: 'Mots éclair', emoji: '🔠', min: 1, max: 20, aliases: ['eclair', 'motlettre'],
  blurb: 'Une lettre, 45 s : donne un maximum de mots qui commencent par elle.',
  rules: '5 manches. À chaque manche je tire une lettre et vous avez *45 secondes* pour envoyer un maximum de mots qui *commencent* par cette lettre (3 lettres minimum, un mot par message). Un mot déjà donné par quelqu’un ne compte plus pour les autres. 3-4 lettres = 1 pt · 5-6 = 2 pts · 7 et plus = 3 pts. Je filtre les faux mots évidents ; si un mot douteux passe, l’hôte ou un admin l’annule avec *.refusemot mot*.',
  async start(s, io) {
    s.state = { letters: shuffle([...LETTER_POOL]).slice(0, ECLAIR_ROUNDS), i: 0, scores: new Map(), token: 0, open: false, cur: null, timers: [] };
    await io.say(`🔠 *MOTS ÉCLAIR* — ${ECLAIR_ROUNDS} manches de ${secs(ECLAIR_MS)} s.${loadDict() ? '\n📖 Dictionnaire activé : seuls les vrais mots comptent.' : ''}\nUn message = un mot. Prêts ?`);
    io.later(2000, () => motseclair.round(s, io));
  },
  async round(s, io) {
    const st = s.state;
    if (ended(s)) return;
    if (st.i >= st.letters.length) return motseclair.finish(s, io);
    const letter = st.letters[st.i], token = ++st.token;
    st.cur = { letter, words: new Map() }; st.open = true;
    await io.say(`🔠 *Manche ${st.i + 1}/${st.letters.length}* — lettre *${letter.toUpperCase()}*\n⏱️ ${secs(ECLAIR_MS)} s : tous les mots qui commencent par *${letter.toUpperCase()}* !\n💡 3-4 lettres = 1 pt · 5-6 = 2 pts · 7+ = 3 pts`);
    st.timers = [io.later(ECLAIR_MS - 15000, () => motseclair.warn(s, io, token)), io.later(ECLAIR_MS, () => motseclair.endRound(s, io, token))];
  },
  async warn(s, io, token) { const st = s.state; if (ended(s) || token !== st.token || !st.open) return; await io.say(`⏳ Plus que *15 s* — lettre *${st.cur.letter.toUpperCase()}* !`); },
  async word(s, io, idx, raw) {
    const st = s.state;
    if (!st.open) return false;
    const r = checkFreeWord(raw, st.cur.letter);
    if (r.silent) return false;
    if (!r.ok) { await io.say(`🕸️ « ${String(raw).trim()} » : ${r.why}.`); return true; }
    const p = s.players[idx], prev = st.cur.words.get(r.w);
    if (prev) { await io.say(`🤡 *${String(raw).trim()}* a déjà été donné par ${tag(prev.p)}.`); return true; }
    const pts = wordPts(r.w);
    st.cur.words.set(r.w, { p, raw: String(raw).trim().toLowerCase(), pts });
    st.scores.set(p.id, (st.scores.get(p.id) || 0) + pts);
    await io.say(`✅ *${String(raw).trim().toLowerCase()}* +${pts} (${tag(p)})`);
    return true;
  },
  async endRound(s, io, token) {
    const st = s.state;
    if (ended(s) || token !== st.token || !st.open) return;
    st.open = false; clearAll(io, st.timers);
    const per = new Map();
    for (const e of st.cur.words.values()) { const o = per.get(e.p.id) || { p: e.p, n: 0, pts: 0 }; o.n++; o.pts += e.pts; per.set(e.p.id, o); }
    const lines = [`🏁 *Manche ${st.i + 1} terminée* — ${st.cur.words.size} mot(s)`];
    if (!per.size) lines.push('😴 Aucun mot… le clown s’endort.');
    else {
      lines.push(...[...per.values()].sort((a, b) => b.pts - a.pts).map((o) => `▪️ ${tag(o.p)} : ${o.n} mot(s) · ${o.pts} pt(s)`));
      const longest = [...st.cur.words.entries()].sort((a, b) => b[0].length - a[0].length)[0];
      lines.push(`🏆 Plus long : *${longest[1].raw}* (${tag(longest[1].p)})`);
    }
    st.i++;
    await io.say(lines.join('\n'));
    io.later(3500, () => motseclair.round(s, io));
  },
  async finish(s, io) {
    const rk = ranking(s.players, s.state.scores);
    if (s.players.length === 1) await io.say(`🏁 *Mots éclair terminé* — ${tag(s.players[0])} : *${rk[0].pts}* points.`);
    else await io.say(`🏁 *Mots éclair terminé !*\n\n${rankText(rk)}\n\n👏 Bravo ${tag(rk[0].p)} !`);
    io.end();
  },
  async text(s, c, io, idx) { return motseclair.word(s, io, idx, c.text); },
  cmds: {
    async refusemot(s, c, io, args) {
      if (!(c.isOwner || c.isAdmin || s.host.id === c.num)) return;
      const st = s.state, w = wn(args[0] || ''), e = st.cur?.words.get(w);
      if (!e) return io.say('🕸️ Ce mot n’est pas dans la manche en cours.');
      st.cur.words.delete(w); st.scores.set(e.p.id, Math.max(0, (st.scores.get(e.p.id) || 0) - e.pts));
      await io.say(`🚫 *${e.raw}* annulé (−${e.pts} pour ${tag(e.p)}).`);
    },
  },
};

// ================================================================ PETIT BAC
export const FLAGS = [
  ['TG', 'Togo'], ['BJ', 'Bénin'], ['GH', 'Ghana'], ['NG', 'Nigeria', 'Nigéria'], ['CI', 'Côte d’Ivoire', 'Ivoire'], ['SN', 'Sénégal'], ['ML', 'Mali'],
  ['BF', 'Burkina Faso', 'Burkina'], ['NE', 'Niger'], ['CM', 'Cameroun'], ['GA', 'Gabon'], ['CG', 'Congo', 'Congo-Brazzaville'], ['CD', 'RD Congo', 'RDC', 'Congo-Kinshasa'],
  ['MA', 'Maroc'], ['DZ', 'Algérie'], ['TN', 'Tunisie'], ['EG', 'Égypte'], ['ZA', 'Afrique du Sud'], ['KE', 'Kenya'], ['ET', 'Éthiopie'], ['TZ', 'Tanzanie'],
  ['UG', 'Ouganda'], ['RW', 'Rwanda'], ['MG', 'Madagascar'], ['AO', 'Angola'], ['MZ', 'Mozambique'], ['SD', 'Soudan'], ['GN', 'Guinée'], ['LR', 'Libéria', 'Liberia'],
  ['SL', 'Sierra Leone'], ['TD', 'Tchad'],
  ['FR', 'France'], ['DE', 'Allemagne'], ['IT', 'Italie'], ['ES', 'Espagne'], ['PT', 'Portugal'], ['BE', 'Belgique'], ['CH', 'Suisse'], ['GB', 'Royaume-Uni', 'Angleterre', 'UK'],
  ['IE', 'Irlande'], ['NL', 'Pays-Bas', 'Hollande'], ['SE', 'Suède'], ['NO', 'Norvège'], ['GR', 'Grèce'], ['TR', 'Turquie'], ['RU', 'Russie'],
  ['US', 'États-Unis', 'USA'], ['CA', 'Canada'], ['MX', 'Mexique'], ['BR', 'Brésil'], ['AR', 'Argentine'], ['CO', 'Colombie'], ['CL', 'Chili'], ['HT', 'Haïti'], ['CU', 'Cuba'], ['JM', 'Jamaïque'],
  ['JP', 'Japon'], ['CN', 'Chine'], ['IN', 'Inde'], ['KR', 'Corée du Sud', 'Corée'], ['SA', 'Arabie saoudite'], ['AU', 'Australie'], ['NZ', 'Nouvelle-Zélande'],
];
export const flagEmoji = (iso) => String.fromCodePoint(...[...iso].map((ch) => 0x1f1e6 + ch.charCodeAt(0) - 65));

const ANIMAUX = ['âne', 'abeille', 'aigle', 'antilope', 'araignée', 'autruche', 'baleine', 'blaireau', 'buffle', 'bison', 'belette', 'canard', 'chat', 'cheval', 'chien', 'chèvre', 'cochon', 'corbeau', 'crabe', 'crocodile', 'cygne', 'cerf', 'castor', 'chameau', 'chimpanzé', 'coq', 'dauphin', 'dindon', 'dromadaire', 'éléphant', 'écureuil', 'escargot', 'élan', 'faucon', 'flamant', 'fourmi', 'furet', 'fouine', 'gazelle', 'girafe', 'gorille', 'grenouille', 'guépard', 'guêpe', 'gnou', 'hamster', 'hérisson', 'hibou', 'hippopotame', 'hirondelle', 'hyène', 'héron', 'iguane', 'jaguar', 'kangourou', 'koala', 'kiwi', 'lapin', 'léopard', 'lézard', 'lion', 'loup', 'loutre', 'lynx', 'mouton', 'mouche', 'moustique', 'mule', 'marmotte', 'mouette', 'narval', 'ours', 'oie', 'otarie', 'oiseau', 'panda', 'panthère', 'paon', 'perroquet', 'pingouin', 'pigeon', 'poule', 'poulpe', 'poisson', 'phoque', 'python', 'pie', 'puma', 'rat', 'renard', 'requin', 'rhinocéros', 'rossignol', 'renne', 'sanglier', 'serpent', 'singe', 'souris', 'sauterelle', 'tigre', 'taureau', 'tortue', 'toucan', 'truite', 'vache', 'vautour', 'varan', 'yak', 'zèbre', 'zébu'];
const FRUITS = ['ananas', 'abricot', 'ail', 'artichaut', 'asperge', 'aubergine', 'avocat', 'banane', 'betterave', 'brocoli', 'cerise', 'citron', 'citrouille', 'clémentine', 'concombre', 'courge', 'courgette', 'carotte', 'céleri', 'champignon', 'chou', 'datte', 'endive', 'épinard', 'figue', 'fraise', 'framboise', 'fenouil', 'goyave', 'grenade', 'haricot', 'igname', 'kiwi', 'litchi', 'mangue', 'melon', 'mandarine', 'mûre', 'myrtille', 'manioc', 'navet', 'noix', 'oignon', 'orange', 'papaye', 'pastèque', 'pêche', 'poire', 'pomme', 'prune', 'poireau', 'poivron', 'pamplemousse', 'patate', 'plantain', 'piment', 'radis', 'raisin', 'rhubarbe', 'salade', 'tomate', 'taro', 'gombo', 'tamarin', 'maïs', 'olive'];
const METIERS = ['acteur', 'agriculteur', 'architecte', 'avocat', 'artiste', 'boulanger', 'boucher', 'berger', 'chauffeur', 'coiffeur', 'cuisinier', 'charpentier', 'chanteur', 'couturier', 'commerçant', 'dentiste', 'docteur', 'danseur', 'dessinateur', 'électricien', 'écrivain', 'éleveur', 'facteur', 'fleuriste', 'forgeron', 'fermier', 'infirmier', 'ingénieur', 'instituteur', 'journaliste', 'juge', 'jardinier', 'magicien', 'maçon', 'mécanicien', 'médecin', 'menuisier', 'musicien', 'notaire', 'ouvrier', 'pilote', 'pêcheur', 'plombier', 'policier', 'pompier', 'professeur', 'peintre', 'pharmacien', 'photographe', 'programmeur', 'pâtissier', 'restaurateur', 'serveur', 'soldat', 'sculpteur', 'secrétaire', 'tailleur', 'traducteur', 'vendeur', 'vétérinaire', 'vigneron', 'chercheur', 'comptable', 'garagiste', 'gendarme', 'marin', 'maître', 'mineur', 'banquier', 'astronaute', 'bijoutier', 'cordonnier'];
const PRENOMS = ['Adama', 'Alain', 'Alice', 'Amina', 'André', 'Anne', 'Awa', 'Bruno', 'Béatrice', 'Brice', 'Carine', 'Claire', 'Clément', 'Camille', 'Daniel', 'David', 'Diane', 'Dorcas', 'Eric', 'Emma', 'Esther', 'Fatou', 'Félix', 'Fanny', 'Gabriel', 'Grace', 'Gilles', 'Hugo', 'Hélène', 'Hervé', 'Ibrahim', 'Inès', 'Isaac', 'Jean', 'Julie', 'Jacques', 'Kofi', 'Kossi', 'Koffi', 'Kevin', 'Laure', 'Lucas', 'Léa', 'Louis', 'Marie', 'Marc', 'Mohamed', 'Moussa', 'Nadia', 'Noël', 'Nathan', 'Noémie', 'Olivier', 'Omar', 'Oscar', 'Pascal', 'Paul', 'Pierre', 'Rachel', 'Rita', 'Rémi', 'Sarah', 'Samuel', 'Sophie', 'Sébastien', 'Thomas', 'Tatiana', 'Théo', 'Ulrich', 'Ursule', 'Vincent', 'Victoire', 'Victor', 'Yves', 'Yasmine', 'Yann', 'Zoé', 'Zacharie', 'Alexandre', 'Antoine', 'Charles', 'Chloé', 'Delphine', 'Edgar', 'Élise', 'Fabrice', 'Georges', 'Isabelle', 'Jules', 'Karine', 'Luc', 'Mathieu', 'Nicolas', 'Patrick', 'Quentin', 'Roméo', 'Sylvie', 'Tania', 'Valérie', 'Xavier'];
export const BAC_CATS = [
  { id: 'pays', label: '🌍 Un pays', words: FLAGS.map((f) => f[1]) },
  { id: 'animal', label: '🐾 Un animal', words: ANIMAUX },
  { id: 'fruit', label: '🍎 Un fruit ou un légume', words: FRUITS },
  { id: 'metier', label: '🧑‍🔧 Un métier', words: METIERS },
  { id: 'prenom', label: '🧒 Un prénom', words: PRENOMS },
].map((c) => ({ ...c, set: new Set(c.words.map(wn)) }));
export function letterOptions(words, min = 3) {
  const m = {}; for (const w of words) { const l = wn(w)[0]; m[l] = (m[l] || 0) + 1; }
  return Object.keys(m).filter((l) => m[l] >= min);
}
export const BAC_MS = 40000;
export const petitbac = {
  id: 'petitbac', name: 'Petit Bac', emoji: '📝', min: 1, max: 20, aliases: ['bac'],
  blurb: 'Une catégorie + une lettre, 40 s : trouve un max de mots valides.',
  rules: '5 manches, une catégorie par manche (pays, animal, fruit ou légume, métier, prénom) avec une lettre tirée au hasard. En *40 secondes*, envoie un maximum de mots de la catégorie qui commencent par la lettre (un mot par message). Chaque mot valide = *1 point*, et un mot donné par un autre joueur ne compte plus pour toi. Un mot juste que je ne connais pas ? L’hôte ou un admin le valide avec *.acceptemot mot*.',
  async start(s, io) {
    s.state = { cats: shuffle(BAC_CATS), i: 0, scores: new Map(), token: 0, open: false, cur: null, timers: [], usedLetters: new Set() };
    await io.say(`📝 *PETIT BAC* — ${BAC_CATS.length} manches de ${secs(BAC_MS)} s. Un message = un mot !`);
    io.later(2000, () => petitbac.round(s, io));
  },
  async round(s, io) {
    const st = s.state;
    if (ended(s)) return;
    if (st.i >= st.cats.length) return petitbac.finish(s, io);
    const cat = st.cats[st.i], token = ++st.token;
    let opts = letterOptions(cat.words).filter((l) => !st.usedLetters.has(l)); if (!opts.length) opts = letterOptions(cat.words);
    const letter = pick(opts); st.usedLetters.add(letter);
    st.cur = { cat, letter, found: new Map(), rejected: new Map() }; st.open = true;
    await io.say(`📝 *Manche ${st.i + 1}/${st.cats.length}* — ${cat.label} en *${letter.toUpperCase()}*\n⏱️ ${secs(BAC_MS)} s : envoie tes mots !`);
    st.timers = [io.later(BAC_MS - 15000, () => petitbac.warn(s, io, token)), io.later(BAC_MS, () => petitbac.endRound(s, io, token))];
  },
  async warn(s, io, token) { const st = s.state; if (ended(s) || token !== st.token || !st.open) return; await io.say(`⏳ Plus que *15 s* — ${st.cur.cat.label} en *${st.cur.letter.toUpperCase()}*`); },
  async word(s, io, idx, raw) {
    const st = s.state;
    if (!st.open) return false;
    const t = String(raw).trim();
    if (!/^[a-zà-ÿ'’ -]{3,30}$/i.test(t) || t.split(/\s+/).length > 3) return false;
    const n = wn(t);
    if (n.length < 3 || n[0] !== st.cur.letter) return false;
    const p = s.players[idx], prev = st.cur.found.get(n);
    if (prev) { await io.say(`🤡 *${t}* a déjà été donné par ${tag(prev.p)}.`); return true; }
    if (!st.cur.cat.set.has(n)) {
      st.cur.rejected.set(n, { p, raw: t });
      await io.say(`🤷 « ${t} » : je ne le connais pas dans cette catégorie. (L’hôte peut le valider : *.acceptemot ${t.split(/\s+/)[0]}*)`);
      return true;
    }
    st.cur.found.set(n, { p, raw: t });
    st.scores.set(p.id, (st.scores.get(p.id) || 0) + 1);
    await io.say(`✅ *${t}* +1 (${tag(p)})`);
    return true;
  },
  async endRound(s, io, token) {
    const st = s.state;
    if (ended(s) || token !== st.token || !st.open) return;
    st.open = false; clearAll(io, st.timers);
    const per = new Map();
    for (const e of st.cur.found.values()) per.set(e.p.id, { p: e.p, n: (per.get(e.p.id)?.n || 0) + 1 });
    const missed = shuffle(st.cur.cat.words.filter((w) => wn(w)[0] === st.cur.letter && !st.cur.found.has(wn(w)))).slice(0, 4);
    const lines = [`🏁 *Manche ${st.i + 1} terminée* — ${st.cur.found.size} mot(s) valide(s)`];
    if (per.size) lines.push(...[...per.values()].sort((a, b) => b.n - a.n).map((o) => `▪️ ${tag(o.p)} : ${o.n} point(s)`));
    else lines.push('😴 Personne n’a trouvé.');
    if (missed.length) lines.push(`💡 Il y avait aussi : ${missed.join(', ')}`);
    st.i++;
    await io.say(lines.join('\n'));
    io.later(3500, () => petitbac.round(s, io));
  },
  async finish(s, io) {
    const rk = ranking(s.players, s.state.scores);
    if (s.players.length === 1) await io.say(`🏁 *Petit Bac terminé* — ${tag(s.players[0])} : *${rk[0].pts}* point(s).`);
    else await io.say(`🏁 *Petit Bac terminé !*\n\n${rankText(rk)}\n\n👏 Bravo ${tag(rk[0].p)} !`);
    io.end();
  },
  async text(s, c, io, idx) { return petitbac.word(s, io, idx, c.text); },
  cmds: {
    async acceptemot(s, c, io, args) {
      if (!(c.isOwner || c.isAdmin || s.host.id === c.num)) return;
      const st = s.state, n = wn(args.join(' ')), e = st.cur?.rejected.get(n);
      if (!e) return io.say('🕸️ Aucun mot refusé de ce nom dans la manche en cours.');
      st.cur.rejected.delete(n); st.cur.found.set(n, e);
      st.scores.set(e.p.id, (st.scores.get(e.p.id) || 0) + 1);
      await io.say(`⚖️ *${e.raw}* validé par l’arbitre : +1 pour ${tag(e.p)}.`);
    },
  },
};

// ================================================================ CHAÎNE DE MOTS
export const CHAIN_WORDS = [...new Set([...WORDS, ...ANIMAUX, ...FRUITS, ...METIERS, ...PRENOMS, ...FLAGS.map((f) => f[1])].map(wn).filter((w) => w.length >= 3 && w.length <= 14))];
const HARD_END = 'wkxyqz';
export const needLetter = (w) => { let i = w.length - 1; while (i > 0 && HARD_END.includes(w[i])) i--; return w[i]; };
const chainMs = (st) => Math.max(7000, 15000 - 1000 * Math.floor(st.turns / st.alive.length));
async function chainPrompt(s, io, prefix = '') {
  const st = s.state;
  if (ended(s)) return;
  const p = s.players[st.alive[st.turn]], token = ++st.token, ms = chainMs(st);
  if (p.isAI) {
    if (prefix) await io.say(prefix);
    st.timer = io.later(1300, () => chainAi(s, io, token));
    return;
  }
  await io.say(`${prefix ? prefix + '\n' : ''}👉 ${tag(p)} : un mot qui commence par *${st.need.toUpperCase()}* (${secs(ms)} s)`);
  st.timer = io.later(ms, () => chainTimeout(s, io, token));
}
async function chainAccept(s, io, n, shown) {
  const st = s.state;
  io.clear(st.timer); st.token++;
  st.used.add(n); st.last = n; st.need = needLetter(n); st.turns++;
  st.turn = (st.turn + 1) % st.alive.length;
  await chainPrompt(s, io, shown);
}
async function chainOut(s, io, reason) {
  const st = s.state, pos = st.turn, p = s.players[st.alive[pos]];
  io.clear(st.timer); st.token++;
  st.alive.splice(pos, 1);
  await io.say(`${reason} ${tag(p)} est éliminé !`);
  if (st.alive.length === 1) { await io.say(`🏆 ${tag(s.players[st.alive[0]])} gagne la chaîne ! (${st.turns} mots enchaînés)`); return io.end(); }
  if (st.turn >= st.alive.length) st.turn = 0;
  return chainPrompt(s, io);
}
async function chainTimeout(s, io, token) { if (ended(s) || token !== s.state.token) return; await chainOut(s, io, '⌛ Temps écoulé !'); }
async function chainAi(s, io, token) {
  const st = s.state;
  if (ended(s) || token !== st.token) return;
  const cand = shuffle(CHAIN_WORDS.filter((w) => w[0] === st.need && !st.used.has(w)));
  if (!cand.length) return chainOut(s, io, '🤖 « Je sèche ! »');
  await chainAccept(s, io, cand[0], `🤖 *IA* : *${cand[0]}*`);
}
export const chainemots = {
  id: 'chainemots', name: 'Chaîne de mots', emoji: '🔗', min: 2, max: 12, ai: true, aliases: ['chaine', 'enchaine'],
  blurb: 'Chaque mot commence par la dernière lettre du précédent. Dernier en vie gagne.',
  rules: 'À ton tour, donne un mot qui commence par la *dernière lettre* du mot précédent (si elle est difficile comme X, Y ou K, on prend l’avant-dernière : je te dis toujours la lettre). Pas de mot déjà utilisé, 3 lettres minimum. *15 secondes* au début, de plus en plus court. Trop lent, ou bloqué = éliminé. Le dernier en vie gagne. Ajoute *ia* pour jouer seul contre le bot (*.chainemots ia*).',
  async start(s, io) {
    const seed = pick(CHAIN_WORDS.filter((w) => w.length >= 4 && w.length <= 8 && !HARD_END.includes(w.at(-1))));
    s.state = { alive: s.players.map((_, i) => i), turn: 0, used: new Set([seed]), last: seed, need: needLetter(seed), token: 0, timer: null, turns: 0 };
    await io.say(`🔗 *CHAÎNE DE MOTS* — ${s.players.map(tag).join(' · ')}\nMot de départ : *${seed}*`);
    await chainPrompt(s, io);
  },
  async text(s, c, io, idx) {
    const st = s.state, t = c.text.trim();
    if (st.alive[st.turn] !== idx || !SHAPE.test(t)) return false;
    const n = wn(t);
    if (n[0] !== st.need) { await io.say(`🕸️ Le mot doit commencer par *${st.need.toUpperCase()}*.`); return true; }
    if (st.used.has(n)) { await io.say('🤡 Mot déjà utilisé, trouve-en un autre !'); return true; }
    if (!wordKnown(n)) { await io.say(`🕸️ « ${t} » : ${loadDict() ? 'je ne connais pas ce mot' : 'ça ne ressemble pas à un mot'}.`); return true; }
    await chainAccept(s, io, n, `✅ *${t.toLowerCase()}*`);
    return true;
  },
  cmds: {},
};

// ================================================================ COURSE DE FRAPPE
export const PHRASES = [
  'Les chaussettes de l’archiduchesse sont-elles sèches, archi-sèches ?',
  'Un chasseur sachant chasser doit savoir chasser sans son chien.',
  'Si six scies scient six cyprès, six cent six scies scient six cent six cyprès.',
  'Didon dîna, dit-on, du dos d’un dodu dindon.',
  'Tonton, ton thé t’a-t-il ôté ta toux ?',
  'Cinq chiens chassent six chats.',
  'Je veux et j’exige d’exquises excuses.',
  'Trois tortues trottaient sur un trottoir très étroit.',
  'Poisson sans boisson est poison.',
  'Spider le clown tisse sa toile en silence, puis se moque de tout le monde.',
  'Avec de grands pouvoirs viennent de grandes responsabilités.',
  'Le clown glisse sur une peau de banane et atterrit dans la piscine.',
  'Ce soir, le chapiteau s’illumine et la fête commence.',
  'Il faut toujours garder un nez rouge dans sa poche.',
  'Le code secret du coffre est 4 8 15 16 23 42.',
  'Trois petits chats trottinent dans la rue du marché.',
  'Une araignée dans le plafond vaut mieux que deux dans le salon.',
  'Le perroquet répète tout ce que dit le magicien.',
  'Dans la jungle, le singe jongle avec trois bananes mûres.',
  'Hier soir, j’ai mangé quatre-vingt-dix-neuf beignets au sucre.',
  'Le funambule traverse la ville sur un fil plus fin qu’un cheveu.',
  'Quand le chat n’est pas là, les souris dansent sur la table.',
  'Mon ordinateur plante toujours quand j’ai le plus besoin de lui.',
  'Chaque matin, le coq chante plus fort que le réveil du voisin.',
  'Un éléphant qui se balance sur une toile d’araignée, ça s’appelle du cirque.',
  'La girafe mange les feuilles les plus hautes de l’arbre sans se fatiguer.',
  'Le meilleur moment pour rire, c’est tout de suite.',
  'Le footballeur dribble, tire, et marque un but extraordinaire.',
];
export const FRAPPE_ROUNDS = 6, FRAPPE_MS = 35000;
export const frappe = {
  id: 'frappe', name: 'Course de frappe', emoji: '⌨️', min: 1, max: 20, aliases: ['typerace', 'frappevite'],
  blurb: 'Recopie la phrase le plus vite possible. Le plus rapide gagne le point.',
  rules: '6 manches. Je donne une phrase (souvent un virelangue 😅), recopie-la le plus vite possible dans le chat. Les accents, majuscules et la ponctuation ne comptent pas, mais les mots doivent être exacts. Le plus rapide marque 1 point. *35 secondes* max par phrase.',
  async start(s, io) {
    s.state = { phrases: shuffle(PHRASES).slice(0, FRAPPE_ROUNDS), i: 0, scores: new Map(), token: 0, open: false, t0: 0, timer: null };
    await io.say(`⌨️ *COURSE DE FRAPPE* — ${FRAPPE_ROUNDS} phrases. Prêts à recopier ?`);
    io.later(2200, () => frappe.round(s, io));
  },
  async round(s, io) {
    const st = s.state;
    if (ended(s)) return;
    if (st.i >= st.phrases.length) return frappe.finish(s, io);
    const token = ++st.token;
    st.open = true; st.t0 = Date.now();
    await io.say(`⌨️ *Phrase ${st.i + 1}/${st.phrases.length}* — recopie vite :\n\n« ${st.phrases[st.i]} »`);
    st.t0 = Date.now();
    st.timer = io.later(FRAPPE_MS, () => frappe.timeout(s, io, token));
  },
  async timeout(s, io, token) {
    const st = s.state;
    if (ended(s) || token !== st.token || !st.open) return;
    st.open = false; st.i++;
    await io.say('⌛ Trop lent, personne n’a recopié la phrase !');
    io.later(2200, () => frappe.round(s, io));
  },
  async attempt(s, io, idx, text) {
    const st = s.state;
    if (!st.open || an(text) !== an(st.phrases[st.i])) return false;
    st.open = false; io.clear(st.timer); st.token++;
    const p = s.players[idx];
    st.scores.set(p.id, (st.scores.get(p.id) || 0) + 1);
    st.i++;
    await io.say(`⚡ ${tag(p)} recopie en *${((Date.now() - st.t0) / 1000).toFixed(1)} s* !${s.players.length > 1 ? `\n📊 ${ranking(s.players, st.scores).slice(0, 3).map((r) => `${tag(r.p)} ${r.pts}`).join(' · ')}` : ''}`);
    io.later(2200, () => frappe.round(s, io));
    return true;
  },
  async finish(s, io) {
    const rk = ranking(s.players, s.state.scores);
    if (s.players.length === 1) await io.say(`🏁 *Course de frappe terminée* — ${tag(s.players[0])} : *${rk[0].pts}/${FRAPPE_ROUNDS}*.`);
    else await io.say(`🏁 *Course de frappe terminée !*\n\n${rankText(rk)}\n\n👏 Doigts d’or : ${tag(rk[0].p)} !`);
    io.end();
  },
  async text(s, c, io, idx) { return c.text.length >= 8 ? frappe.attempt(s, io, idx, c.text) : false; },
  cmds: {},
};

// ================================================================ CALCUL MENTAL
export function genCalc(level) {
  const r = rand;
  if (level < 3) { const a = r(10, 60), b = r(10, 60); return Math.random() < 0.5 ? { t: `${a} + ${b}`, a: a + b } : { t: `${a + b} − ${a}`, a: b }; }
  if (level < 6) {
    if (Math.random() < 0.6) { const a = r(3, 12), b = r(3, 12); return { t: `${a} × ${b}`, a: a * b }; }
    const a = r(100, 500), b = r(100, 400); return { t: `${a} + ${b}`, a: a + b };
  }
  if (level < 8) { const a = r(3, 12), b = r(3, 12), c = r(5, 50); return { t: `${a} × ${b} + ${c}`, a: a * b + c }; }
  if (Math.random() < 0.5) { const a = r(5, 30), b = r(5, 30), c = r(2, 9); return { t: `(${a} + ${b}) × ${c}`, a: (a + b) * c }; }
  const a = r(6, 15), b = r(6, 15), c = r(5, a * b - 1); return { t: `${a} × ${b} − ${c}`, a: a * b - c };
}
export const CALC_ROUNDS = 10, CALC_MS = 20000;
export const calcul = {
  id: 'calculrapide', name: 'Calcul mental', emoji: '🧮', min: 1, max: 20, aliases: ['calculmental', 'mathrush'],
  blurb: '10 calculs de plus en plus durs. Le plus rapide marque le point.',
  rules: '10 calculs, de plus en plus difficiles, *20 secondes* chacun. Envoie directement le résultat (un nombre). Le premier à trouver marque 1 point. Sans calculatrice, évidemment 😏',
  async start(s, io) {
    s.state = { i: 0, scores: new Map(), token: 0, open: false, cur: null, timer: null };
    await io.say(`🧮 *CALCUL MENTAL* — ${CALC_ROUNDS} calculs. Réponds juste avec le nombre !`);
    io.later(2000, () => calcul.round(s, io));
  },
  async round(s, io) {
    const st = s.state;
    if (ended(s)) return;
    if (st.i >= CALC_ROUNDS) return calcul.finish(s, io);
    const token = ++st.token;
    st.cur = genCalc(st.i); st.open = true;
    await io.say(`🧮 *Calcul ${st.i + 1}/${CALC_ROUNDS}*\n\n*${st.cur.t} = ?*`);
    st.timer = io.later(CALC_MS, () => calcul.timeout(s, io, token));
  },
  async timeout(s, io, token) {
    const st = s.state;
    if (ended(s) || token !== st.token || !st.open) return;
    st.open = false; st.i++;
    await io.say(`⌛ Temps écoulé ! ${st.cur.t} = *${st.cur.a}*`);
    io.later(2000, () => calcul.round(s, io));
  },
  async answer(s, io, idx, n) {
    const st = s.state;
    if (!st.open) return false;
    if (n !== st.cur.a) return true; // mauvaise réponse : silence (on peut réessayer)
    st.open = false; io.clear(st.timer); st.token++;
    const p = s.players[idx];
    st.scores.set(p.id, (st.scores.get(p.id) || 0) + 1);
    st.i++;
    await io.say(`✅ *${st.cur.a}* ! ${tag(p)} marque le point.`);
    io.later(2000, () => calcul.round(s, io));
    return true;
  },
  async finish(s, io) {
    const rk = ranking(s.players, s.state.scores);
    if (s.players.length === 1) await io.say(`🏁 *Calcul mental terminé* — ${tag(s.players[0])} : *${rk[0].pts}/${CALC_ROUNDS}*.`);
    else await io.say(`🏁 *Calcul mental terminé !*\n\n${rankText(rk)}\n\n🧠 Cerveau en or : ${tag(rk[0].p)} !`);
    io.end();
  },
  async text(s, c, io, idx) { return /^-?\d{1,9}$/.test(c.text.trim()) ? calcul.answer(s, io, idx, Number(c.text.trim())) : false; },
  cmds: {},
};

// ================================================================ QUI VEUT GAGNER DES PIÈCES
export const LADDER = [100, 200, 300, 500, 1000, 2000, 4000, 8000, 16000, 32000];
const SAFE_AT = 4; // la question 5 (1 000) est un palier garanti
const LET = ['A', 'B', 'C', 'D'];
const gainsAt = (i) => (i === 0 ? 0 : LADDER[i - 1]);
const safeGain = (i) => (i > SAFE_AT ? LADDER[SAFE_AT] : 0);
function millionView(st) {
  const q = st.qs[st.i];
  return [
    `💰 *Question ${st.i + 1}/${LADDER.length}* pour *${money(LADDER[st.i])}* 🪙${st.i === SAFE_AT ? ' (🛡️ palier garanti)' : ''}`,
    q.cat, `❓ ${q.q}`, '',
    ...q.opts.map((o, k) => (st.removed.has(k) ? null : `*${LET[k]}.* ${o}`)).filter(Boolean), '',
    `🆘 ${st.fifty ? '*.cinquante* (50/50)' : '~~50/50~~'} · ${st.pub ? '*.avispublic* (avis du public)' : '~~public~~'} · 💼 *.encaisser* (${money(gainsAt(st.i))} 🪙)`,
  ].join('\n');
}
export const millionnaire = {
  id: 'millionnaire', name: 'Qui veut gagner ?', emoji: '💰', min: 1, max: 1, aliases: ['million', 'quiveut'],
  blurb: '10 questions de plus en plus dures, des jokers, un palier garanti. Solo.',
  rules: '10 questions à 4 choix, gains de 100 à 32 000 🪙. Réponds *A*, *B*, *C* ou *D*. Le palier de *1 000 🪙* (question 5) est garanti : si tu te trompes avant, tu repars avec 0, après avec 1 000. Jokers : *.cinquante* (retire 2 mauvaises réponses) et *.avispublic* (le public vote). *.encaisser* pour partir avec tes gains avant de risquer la prochaine question.',
  async start(s, io) {
    s.state = { qs: buildQuiz(LADDER.length), i: 0, removed: new Set(), fifty: true, pub: true };
    await io.say(`💰 *QUI VEUT GAGNER DES PIÈCES ?* — ${tag(s.players[0])}, installe-toi dans le fauteuil rouge.\n\n${millionView(s.state)}`);
  },
  async answer(s, io, letter) {
    const st = s.state, k = 'abcd'.indexOf(String(letter).toLowerCase());
    if (ended(s) || k < 0) return false;
    if (st.removed.has(k)) { await io.say('🕸️ Cette réponse a été retirée par le 50/50.'); return true; }
    const q = st.qs[st.i];
    if (k !== q.a) {
      await io.say(`❌ Raté ! C’était *${LET[q.a]}. ${q.opts[q.a]}*.\n💸 Tu repars avec *${money(safeGain(st.i))}* 🪙.`);
      return io.end(), true;
    }
    if (st.i === LADDER.length - 1) { await io.say(`🏆 *BONNE RÉPONSE !* Tu remportes *${money(LADDER[st.i])}* 🪙 ! Le clown s’évanouit de joie.`); return io.end(), true; }
    st.i++; st.removed = new Set();
    await io.say(`✅ Bonne réponse ! Tu as *${money(gainsAt(st.i))}* 🪙${st.i === SAFE_AT + 1 ? ' — 🛡️ palier garanti atteint !' : ''}\n\n${millionView(st)}`);
    return true;
  },
  async text(s, c, io) { return /^[a-d]$/i.test(c.text.trim()) ? millionnaire.answer(s, io, c.text.trim()) : false; },
  cmds: {
    async cinquante(s, c, io) {
      const st = s.state;
      if (!st.fifty) return io.say('🕸️ Tu as déjà utilisé le 50/50.');
      st.fifty = false;
      const q = st.qs[st.i];
      shuffle([0, 1, 2, 3].filter((k) => k !== q.a)).slice(0, 2).forEach((k) => st.removed.add(k));
      await io.say(`✂️ *50/50* : deux mauvaises réponses disparaissent.\n\n${millionView(st)}`);
    },
    async avispublic(s, c, io) {
      const st = s.state;
      if (!st.pub) return io.say('🕸️ Tu as déjà utilisé le joker du public.');
      st.pub = false;
      const q = st.qs[st.i], left = [0, 1, 2, 3].filter((k) => !st.removed.has(k));
      const good = rand(45, 80); let rest = 100 - good;
      const bad = left.filter((k) => k !== q.a), pct = new Map([[q.a, good]]);
      bad.forEach((k, n) => { const v = n === bad.length - 1 ? rest : rand(0, rest); pct.set(k, v); rest -= v; });
      await io.say(`👥 *Le public a voté :*\n${left.map((k) => `*${LET[k]}* ${'█'.repeat(Math.round(pct.get(k) / 10))}${'░'.repeat(10 - Math.round(pct.get(k) / 10))} ${pct.get(k)} %`).join('\n')}\n\n(le public peut se tromper 😉)`);
    },
    async encaisser(s, c, io) {
      const st = s.state;
      await io.say(`💼 Tu encaisses *${money(gainsAt(st.i))}* 🪙 et tu quittes le plateau. Sage décision !`);
      io.end();
    },
  },
};

// ================================================================ DUEL DE RÉFLEXES
export const REFLEXE_ROUNDS = 5;
export const reflexe = {
  id: 'reflexe', name: 'Duel de réflexes', emoji: '🔫', min: 2, max: 12, aliases: ['duelreflexe'],
  blurb: 'Attends le signal 🟢, tape BANG le premier. Faux départ = disqualifié.',
  rules: '5 manches. Je dis « attention… », puis après un délai aléatoire j’envoie 🟢 *BANG*. Le premier qui tape *bang* marque 1 point. Si tu tapes *bang* avant le signal, c’est un *faux départ* : tu es disqualifié pour la manche. Restez concentrés, le clown aime tromper.',
  async start(s, io) {
    s.state = { i: 0, scores: new Map(), token: 0, phase: 'idle', fouls: new Set(), timer: null };
    await io.say(`🔫 *DUEL DE RÉFLEXES* — ${REFLEXE_ROUNDS} manches. Doigts sur le clavier !`);
    io.later(2000, () => reflexe.round(s, io));
  },
  async round(s, io) {
    const st = s.state;
    if (ended(s)) return;
    if (st.i >= REFLEXE_ROUNDS) return reflexe.finish(s, io);
    const token = ++st.token;
    st.phase = 'wait'; st.fouls = new Set();
    await io.say(`🟡 *Manche ${st.i + 1}/${REFLEXE_ROUNDS}* — attention…\nNe tape *bang* qu’au signal 🟢 !`);
    io.later(rand(2500, 7500), () => reflexe.go(s, io, token));
  },
  async go(s, io, token) {
    const st = s.state;
    if (ended(s) || token !== st.token || st.phase !== 'wait') return;
    st.phase = 'go';
    await io.say('🟢 *BANG !* Tape *bang* !');
    st.timer = io.later(8000, () => reflexe.nobody(s, io, token));
  },
  async nobody(s, io, token) {
    const st = s.state;
    if (ended(s) || token !== st.token) return;
    await reflexe.closeRound(s, io, '😴 Personne n’a tiré… les cowboys dorment.');
  },
  async closeRound(s, io, message) {
    const st = s.state;
    st.phase = 'idle'; st.token++; io.clear(st.timer); st.i++;
    await io.say(message);
    io.later(2500, () => reflexe.round(s, io));
  },
  async shot(s, io, idx) {
    const st = s.state, p = s.players[idx];
    if (st.phase === 'wait') {
      if (st.fouls.has(p.id)) return true;
      st.fouls.add(p.id);
      if (st.fouls.size >= s.players.length) return reflexe.closeRound(s, io, `🚨 Faux départ de ${tag(p)} ! Tout le monde a triché, on rejoue la prochaine.`), true;
      await io.say(`🚨 *Faux départ* de ${tag(p)} ! Disqualifié pour la manche.`);
      return true;
    }
    if (st.phase === 'go') {
      if (st.fouls.has(p.id)) return true;
      st.scores.set(p.id, (st.scores.get(p.id) || 0) + 1);
      await reflexe.closeRound(s, io, `💥 ${tag(p)} dégaine le premier ! +1`);
      return true;
    }
    return false;
  },
  async finish(s, io) {
    const rk = ranking(s.players, s.state.scores);
    await io.say(`🏁 *Duel terminé !*\n\n${rankText(rk)}\n\n🤠 Le plus rapide de l’Ouest : ${tag(rk[0].p)} !`);
    io.end();
  },
  async text(s, c, io, idx) { return /^bang\s*!*$/i.test(c.text.trim()) ? reflexe.shot(s, io, idx) : false; },
  cmds: { async tirebang(s, c, io) { const i = indexOf(s, c); if (i >= 0) await reflexe.shot(s, io, i); } },
};

// ================================================================ PATATE CHAUDE
export const patate = {
  id: 'patate', name: 'Patate chaude', emoji: '💣', min: 3, max: 15, aliases: ['patatechaude', 'bombe'],
  blurb: 'Refile la bombe avant qu’elle explose. Celui qui la tient saute !',
  rules: 'Une bombe avec une mèche aléatoire (20 à 55 s) est donnée à un joueur. Pour la passer, envoie le *numéro* d’un joueur vivant (ex : *3*, ou *.passepatate 3*). Quand elle explose, celui qui la tient est éliminé, et on relance. Le dernier survivant gagne. Pas de passe à soi-même.',
  async start(s, io) {
    s.state = { alive: s.players.map((_, i) => i), holder: -1, token: 0, round: 0, timers: [] };
    await io.say(`💣 *PATATE CHAUDE* — ${s.players.length} joueurs. Que la mèche soit avec vous !`);
    io.later(1500, () => patate.bomb(s, io));
  },
  list(s) { const st = s.state; return st.alive.map((pi, n) => `${numEmoji(n + 1)} ${tag(s.players[pi])}`).join('\n'); },
  async bomb(s, io) {
    const st = s.state;
    if (ended(s)) return;
    const token = ++st.token, fuse = rand(20000, 55000);
    st.round++; st.holder = pick(st.alive); clearAll(io, st.timers);
    st.timers = [io.later(fuse * 0.6, () => patate.tick(s, io, token, '⏳ *tic… tac…* la mèche raccourcit.')), io.later(fuse * 0.85, () => patate.tick(s, io, token, '🔥 *Elle chauffe sérieusement !*')), io.later(fuse, () => patate.boom(s, io, token))];
    await io.say(`💣 *Bombe n°${st.round}* — elle démarre chez ${tag(s.players[st.holder])} !\nPasse-la avec le *numéro* d’un joueur :\n${patate.list(s)}`);
  },
  async tick(s, io, token, text) { if (ended(s) || token !== s.state.token) return; await io.say(`${text} (chez ${tag(s.players[s.state.holder])})`); },
  async pass(s, io, idx, n) {
    const st = s.state;
    if (st.holder !== idx) return false;
    const target = st.alive[n - 1];
    if (target === undefined) { await io.say(`🕸️ Numéro de 1 à ${st.alive.length}.`); return true; }
    if (target === idx) { await io.say('🤡 Tu ne peux pas te la repasser à toi-même !'); return true; }
    st.holder = target;
    await io.say(`🔥 ${tag(s.players[idx])} refile la patate à ${tag(s.players[target])} !`);
    return true;
  },
  async boom(s, io, token) {
    const st = s.state;
    if (ended(s) || token !== st.token) return;
    st.token++; clearAll(io, st.timers);
    const p = s.players[st.holder];
    st.alive = st.alive.filter((i) => i !== st.holder);
    await io.say(`💥 *BOUM !* ${tag(p)} se fait sauter la patate. Éliminé !`);
    if (st.alive.length === 1) { await io.say(`🏆 ${tag(s.players[st.alive[0]])} est le dernier survivant et remporte la partie !`); return io.end(); }
    io.later(3000, () => patate.bomb(s, io));
  },
  async text(s, c, io, idx) { return /^\d{1,2}$/.test(c.text.trim()) ? patate.pass(s, io, idx, Number(c.text.trim())) : false; },
  cmds: { async passepatate(s, c, io, args) { const i = indexOf(s, c); if (i >= 0 && /^\d{1,2}$/.test(args[0] || '')) { if (!(await patate.pass(s, io, i, Number(args[0])))) await io.say('🕸️ Tu n’as pas la patate !'); } } },
};

// ================================================================ DRAPEAUX
export const DRAPEAUX_ROUNDS = 10, DRAPEAU_HINT_MS = 10000, DRAPEAU_MS = 20000;
export const drapeaux = {
  id: 'drapeaux', name: 'Drapeaux', emoji: '🏳️', min: 1, max: 20, aliases: ['flags', 'devinepays'],
  blurb: 'Devine le pays à partir de son drapeau. Afrique et monde entier.',
  rules: '10 drapeaux à identifier, tape simplement le nom du pays (accents et majuscules sans importance). 2 points avant l’indice (donné à 10 s), 1 point après. *20 secondes* par drapeau.',
  async start(s, io) {
    s.state = { flags: shuffle(FLAGS).slice(0, DRAPEAUX_ROUNDS), i: 0, scores: new Map(), token: 0, open: false, cur: null, timers: [] };
    await io.say(`🏳️ *DRAPEAUX* — ${DRAPEAUX_ROUNDS} pays à deviner. Tape le nom du pays !`);
    io.later(2000, () => drapeaux.round(s, io));
  },
  async round(s, io) {
    const st = s.state;
    if (ended(s)) return;
    if (st.i >= st.flags.length) return drapeaux.finish(s, io);
    const [iso, name, ...alts] = st.flags[st.i], token = ++st.token;
    st.cur = { name, ok: new Set([name, ...alts].map(an)), hint: false }; st.open = true;
    await io.say(`🏳️ *Drapeau ${st.i + 1}/${st.flags.length}*\n\n${flagEmoji(iso)}\n\nQuel est ce pays ?`);
    st.timers = [io.later(DRAPEAU_HINT_MS, () => drapeaux.hint(s, io, token)), io.later(DRAPEAU_MS, () => drapeaux.timeout(s, io, token))];
  },
  async hint(s, io, token) {
    const st = s.state;
    if (ended(s) || token !== st.token || !st.open) return;
    st.cur.hint = true;
    const n = st.cur.name;
    await io.say(`💡 Indice : *${n[0].toUpperCase()}${n.slice(1).replace(/[^\s’'-]/g, ' _').replace(/ {2,}/g, ' ')}* (${n.replace(/[^a-zà-ÿ]/gi, '').length} lettres)`);
  },
  async timeout(s, io, token) {
    const st = s.state;
    if (ended(s) || token !== st.token || !st.open) return;
    st.open = false; clearAll(io, st.timers); st.i++;
    await io.say(`⌛ Temps écoulé ! C’était *${st.cur.name}*.`);
    io.later(2000, () => drapeaux.round(s, io));
  },
  async guess(s, io, idx, text) {
    const st = s.state;
    if (!st.open || !st.cur.ok.has(an(text))) return false;
    st.open = false; clearAll(io, st.timers); st.token++;
    const p = s.players[idx], pts = st.cur.hint ? 1 : 2;
    st.scores.set(p.id, (st.scores.get(p.id) || 0) + pts);
    st.i++;
    await io.say(`✅ *${st.cur.name}* ! ${tag(p)} marque *+${pts}*${s.players.length > 1 ? `\n📊 ${ranking(s.players, st.scores).slice(0, 3).map((r) => `${tag(r.p)} ${r.pts}`).join(' · ')}` : ''}`);
    io.later(2000, () => drapeaux.round(s, io));
    return true;
  },
  async finish(s, io) {
    const rk = ranking(s.players, s.state.scores);
    if (s.players.length === 1) await io.say(`🏁 *Drapeaux terminé* — ${tag(s.players[0])} : *${rk[0].pts}/${DRAPEAUX_ROUNDS * 2}* points.`);
    else await io.say(`🏁 *Drapeaux terminé !*\n\n${rankText(rk)}\n\n🌍 Globe-trotter : ${tag(rk[0].p)} !`);
    io.end();
  },
  async text(s, c, io, idx) { return c.text.length <= 40 ? drapeaux.guess(s, io, idx, c.text) : false; },
  cmds: {},
};

// ================================================================ ACTION OU VÉRITÉ
export const VERITES = [
  'Quelle est la chose la plus bizarre que tu aies mangée ?', 'Quel est ton plus gros fou rire en public ?', 'Quelle est ta plus grande peur irrationnelle ?',
  'Quel dessin animé regardes-tu encore en cachette ?', 'Quel est le pire cadeau que tu aies reçu ?', 'Quel super-pouvoir aimerais-tu avoir, et pourquoi ?',
  'Quelle chanson connais-tu par cœur mais n’avoues jamais ?', 'Quel est ton pire souvenir de l’école ?', 'Dans quel film aimerais-tu vivre une semaine ?',
  'Quelle est la dernière chose qui t’a fait pleurer de rire ?', 'Quel est le surnom le plus ridicule qu’on t’ait donné ?', 'Qui, dans ce groupe, ferait le meilleur clown, et pourquoi ?',
  'Quel est le plus gros mensonge (inoffensif) que tu aies raconté ?', 'Quelle application utilises-tu le plus sur ton téléphone ?', 'Quel métier ferais-tu si l’argent n’existait pas ?',
  'Quel est ton talent caché dont personne ne se doute ?', 'Quelle est la pire coupe de cheveux que tu aies eue ?', 'Quel est le dernier rêve dont tu te souviennes ?',
  'Quel plat serais-tu incapable de refuser ?', 'Dis une qualité à chaque joueur de la partie.', 'Quel est ton plus beau souvenir d’enfance ?',
  'Quelle est la chose la plus folle que tu aimerais faire un jour ?', 'Quelle est ta plus grande honte au téléphone ?', 'Si tu étais un animal, lequel serais-tu ?',
  'Quelle est la dernière série que tu as regardée d’une traite ?',
];
export const ACTIONS = [
  'Envoie un vocal où tu imites un animal de ton choix.', 'Écris un petit poème de 4 lignes sur le dernier joueur qui a parlé.', 'Imite un personnage connu dans un vocal.',
  'Chante un refrain de ton choix dans un vocal de 10 secondes.', 'Raconte une blague (et si personne ne rit, refais-en une).', 'Envoie un selfie avec ta grimace la plus drôle.',
  'Parle avec un accent de ton choix pendant tes 3 prochains messages.', 'Écris ton prochain message sans utiliser la lettre E.', 'Dis le mot « chaussette » avec 5 émotions différentes (en vocal).',
  'Décris ta journée uniquement avec des emojis.', 'Fais un compliment sincère à chaque autre joueur.', 'Envoie un vocal où tu récites l’alphabet à l’envers.',
  'Invente un slogan publicitaire pour l’objet le plus proche de toi.', 'Fais 10 pompes ou 20 squats et envoie la preuve (ou un vocal essoufflé).',
  'Dis « Les chaussettes de l’archiduchesse » 3 fois très vite (vocal).', 'Raconte ta journée comme un commentateur sportif (vocal).', 'Parle comme un robot pendant ta prochaine phrase.',
  'Imite la voix de Spider-Man qui a oublié où il a posé sa toile.', 'Fais deviner un film aux autres uniquement avec des emojis.', 'Donne à chaque joueur un surnom de clown.',
  'Envoie la photo de ce que tu vois en levant la tête.', 'Dis « Je suis un clown fier » avec 3 intonations différentes (vocal).', 'Raconte une histoire de 5 phrases dont chacune commence par S, P, I, D, E.',
];
export const actionverite = {
  id: 'actverite', name: 'Action ou vérité', emoji: '🎭', min: 2, max: 20, aliases: ['avjeu', 'veritejeu'],
  blurb: 'Le bot désigne un joueur : action ou vérité ? Version fun, sans méchanceté.',
  rules: 'Je désigne un joueur au hasard (chacun son tour). Il répond *action* ou *vérité* (ou juste *a* / *v*), je lui donne un défi ou une question, puis il écrit *fait* quand c’est terminé et je passe au suivant. N’importe quel joueur peut utiliser *.avsuivant* pour passer. Partie libre : *.stopjeu* pour finir. On joue pour rire, jamais pour embarrasser quelqu’un.',
  async start(s, io) {
    s.state = { bag: [], cur: -1, phase: 'choose', n: 0 };
    await io.say('🎭 *ACTION OU VÉRITÉ* — version clown : on rit, on ne blesse personne.');
    await actionverite.next(s, io);
  },
  async next(s, io) {
    const st = s.state;
    if (ended(s)) return;
    if (!st.bag.length) { st.bag = shuffle(s.players.map((_, i) => i)); if (st.bag[0] === st.cur && st.bag.length > 1) st.bag.push(st.bag.shift()); }
    st.cur = st.bag.shift(); st.phase = 'choose'; st.n++;
    await io.say(`🎭 *Tour ${st.n}* — ${tag(s.players[st.cur])}, c’est à toi ! Réponds *action* ou *vérité*.`);
  },
  async choose(s, io, kind) {
    const st = s.state, p = s.players[st.cur];
    st.phase = 'do';
    const item = kind === 'a' ? pick(ACTIONS) : pick(VERITES);
    await io.say(`${kind === 'a' ? '🔥 *ACTION*' : '🧠 *VÉRITÉ*'} pour ${tag(p)} :\n\n${item}\n\n✅ Écris *fait* quand c’est terminé (ou *.avsuivant* pour passer).`);
  },
  async text(s, c, io, idx) {
    const st = s.state, t = an(c.text);
    if (idx !== st.cur) return false;
    if (st.phase === 'choose' && /^(a|action|v|verite)$/.test(t)) { await actionverite.choose(s, io, t[0] === 'a' ? 'a' : 'v'); return true; }
    if (st.phase === 'do' && /^(fait|ok|done|termine)$/.test(t)) { await io.say('👏 Bien joué !'); await actionverite.next(s, io); return true; }
    return false;
  },
  cmds: { async avsuivant(s, c, io) { if (indexOf(s, c) >= 0) await actionverite.next(s, io); } },
};

// ================================================================ COURSE DE CHEVAUX
export const HORSES = ['Éclair', 'Tonnerre', 'Spider', 'Clown', 'Fusée', 'Tornade'];
export const TRACK = 8, COURSES = 3, BET_MS = 20000;
export const horseLine = (k, pos) => `${numEmoji(k + 1)}${'▫️'.repeat(pos)}🐎${'▫️'.repeat(TRACK - pos)}🏁`;
export const course = {
  id: 'course', name: 'Course de chevaux', emoji: '🏇', min: 1, max: 12, aliases: ['chevaux', 'tierce'],
  blurb: 'Mise sur un cheval, regarde la course en direct. 3 courses.',
  rules: '3 courses. À chaque course, tu as *20 secondes* pour miser sur un cheval en envoyant son numéro (*1* à *6*, ou *.pariecourse 4*) ; tu peux changer d’avis avant la fin du temps. Puis la course défile en direct. Le cheval gagnant rapporte *1 point* à tous ceux qui ont misé sur lui. Pas de mise = pas de point.',
  async start(s, io) {
    s.state = { n: 0, scores: new Map(), bets: new Map(), phase: 'idle', token: 0, timer: null };
    await io.say(`🏇 *COURSE DE CHEVAUX* — ${COURSES} courses, 6 chevaux. Place aux paris !`);
    io.later(1800, () => course.bet(s, io));
  },
  async bet(s, io) {
    const st = s.state;
    if (ended(s)) return;
    const token = ++st.token;
    st.phase = 'bet'; st.bets = new Map();
    await io.say(`🎟️ *Course ${st.n + 1}/${COURSES}* — paris ouverts (${secs(BET_MS)} s) !\n${HORSES.map((h, k) => `${numEmoji(k + 1)} ${h}`).join('\n')}\n\nEnvoie le *numéro* de ton cheval.`);
    st.timer = io.later(BET_MS, () => course.race(s, io, token));
  },
  async placeBet(s, io, idx, k) {
    const st = s.state;
    if (st.phase !== 'bet') return false;
    const p = s.players[idx];
    st.bets.set(p.id, k);
    if (st.bets.size >= s.players.length) { io.clear(st.timer); await io.say(`🎟️ ${tag(p)} → ${numEmoji(k + 1)} *${HORSES[k]}*\n✅ Tout le monde a misé !`); return course.race(s, io, st.token), true; }
    await io.say(`🎟️ ${tag(p)} → ${numEmoji(k + 1)} *${HORSES[k]}*`);
    return true;
  },
  async race(s, io, token) {
    const st = s.state;
    if (ended(s) || token !== st.token || st.phase !== 'bet') return;
    st.phase = 'race'; io.clear(st.timer);
    const token2 = ++st.token, pos = Array(HORSES.length).fill(0);
    await io.say(`🏁 *Les paris sont faits !* ${st.bets.size ? `${st.bets.size} mise(s).` : 'Personne n’a misé…'}\n🚦 Départ !`);
    io.later(1500, () => course.step(s, io, token2, pos));
  },
  async step(s, io, token, pos) {
    const st = s.state;
    if (ended(s) || token !== st.token) return;
    for (let k = 0; k < pos.length; k++) pos[k] = Math.min(TRACK, pos[k] + rand(0, 3));
    await io.say(pos.map((p, k) => horseLine(k, p)).join('\n'));
    if (Math.max(...pos) < TRACK) return io.later(1800, () => course.step(s, io, token, pos)), undefined;
    const top = pos.map((p, k) => (p === TRACK ? k : -1)).filter((k) => k >= 0), win = pick(top);
    const winners = s.players.filter((p) => st.bets.get(p.id) === win);
    winners.forEach((p) => st.scores.set(p.id, (st.scores.get(p.id) || 0) + 1));
    st.n++; st.phase = 'idle';
    await io.say(`🏆 *${HORSES[win]}* (${numEmoji(win + 1)}) remporte la course${top.length > 1 ? ' à la photo-finish' : ''} !\n${winners.length ? `🎉 Gagnants : ${winners.map(tag).join(' · ')}` : '😅 Personne n’avait misé dessus.'}`);
    if (st.n >= COURSES) return course.finish(s, io);
    io.later(3500, () => course.bet(s, io));
  },
  async finish(s, io) {
    const rk = ranking(s.players, s.state.scores);
    await io.say(`🏁 *Fin des courses !*\n\n${rankText(rk)}\n\n${rk[0].pts ? `💰 Le parieur de génie : ${tag(rk[0].p)} !` : '😅 Les chevaux ont gagné contre tout le monde.'}`);
    io.end();
  },
  async text(s, c, io, idx) { return /^[1-6]$/.test(c.text.trim()) ? course.placeBet(s, io, idx, Number(c.text.trim()) - 1) : false; },
  cmds: { async pariecourse(s, c, io, args) { const i = indexOf(s, c); if (i >= 0 && /^[1-6]$/.test(args[0] || '')) await course.placeBet(s, io, i, Number(args[0]) - 1); } },
};

export const FUN_GAMES = [motseclair, petitbac, chainemots, frappe, calcul, millionnaire, reflexe, patate, drapeaux, actionverite, course];
