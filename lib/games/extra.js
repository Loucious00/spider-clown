// ============================================================
//  Jeux V11 : Bataille navale, Quiz, Memory, 2048, Démineur, Anagramme, Plus ou moins
//  Même contrat que les autres jeux (lib/games/*.js) : { id, name, emoji, min, max, blurb, rules,
//  start(s, io), text?(s, c, io, idx), cmds }.  Aucune dépendance externe.
// ============================================================
import { pick, shuffle, noAccents, rand } from '../helpers.js';
import { tag, indexOf, numEmoji } from './engine.js';
import { WORDS } from './simple.js';

const ended = (s) => s.phase === 'end';
const MEDALS = ['🥇', '🥈', '🥉'];

// « 34 », « 3 4 », « 3,4 », « 3-4 » → [ligne, colonne] (0-based) ou null
const COORD = /^([1-9])\s*[ ,.\-x×:]?\s*([1-9])$/i;
export function parseCoord(text, max) {
  const m = String(text || '').trim().match(COORD);
  if (!m) return null;
  const r = Number(m[1]) - 1, c = Number(m[2]) - 1;
  return r < max && c < max ? [r, c] : null;
}
const gridHead = (n) => ['▫️', ...Array.from({ length: n }, (_, i) => numEmoji(i + 1))].join('');

// Classement avec égalités (1er, 1er, 3e…)
export function ranking(players, scores) {
  const rows = players.map((p) => ({ p, pts: scores.get(p.id) || 0 })).sort((a, b) => b.pts - a.pts);
  let rank = 0, prev = null;
  rows.forEach((r, i) => { if (r.pts !== prev) { rank = i; prev = r.pts; } r.rank = rank; });
  return rows;
}
export const rankText = (rows) => rows.map((r) => `${MEDALS[r.rank] || '▪️'} ${tag(r.p)} — ${r.pts} pt${r.pts > 1 ? 's' : ''}`).join('\n');

// ================================================================ BATAILLE NAVALE
export const NAV = 8;
export const FLEET = [4, 3, 3, 2, 2];

export function placeFleet(rnd = Math.random) {
  for (let attempt = 0; attempt < 200; attempt++) {
    const cells = Array(NAV * NAV).fill(-1), ships = [];
    let ok = true;
    for (const len of FLEET) {
      let placed = false;
      for (let t = 0; t < 200 && !placed; t++) {
        const horiz = rnd() < 0.5;
        const r = Math.floor(rnd() * (horiz ? NAV : NAV - len + 1));
        const c = Math.floor(rnd() * (horiz ? NAV - len + 1 : NAV));
        const idxs = Array.from({ length: len }, (_, k) => (horiz ? r * NAV + c + k : (r + k) * NAV + c));
        if (idxs.some((i) => cells[i] !== -1)) continue;
        idxs.forEach((i) => { cells[i] = ships.length; });
        ships.push({ len, cells: idxs, hits: 0 });
        placed = true;
      }
      if (!placed) { ok = false; break; }
    }
    if (ok) return { cells, ships, shots: Array(NAV * NAV).fill(0) }; // shots : 0 inconnu · 1 raté · 2 touché
  }
  throw new Error('Placement de la flotte impossible');
}
export function fire(board, i) {
  if (board.shots[i]) return { again: true };
  const sid = board.cells[i];
  if (sid < 0) { board.shots[i] = 1; return { hit: false }; }
  board.shots[i] = 2;
  const ship = board.ships[sid]; ship.hits++;
  const sunk = ship.hits === ship.len;
  return { hit: true, sunk, ship: sunk ? ship : null, allSunk: sunk && board.ships.every((x) => x.hits === x.len) };
}
export function renderNav(board, showShips = false) {
  const sunk = new Set(board.ships.filter((x) => x.hits === x.len).flatMap((x) => x.cells));
  const rows = [gridHead(NAV)];
  for (let r = 0; r < NAV; r++) {
    let line = numEmoji(r + 1);
    for (let c = 0; c < NAV; c++) {
      const i = r * NAV + c, sh = board.shots[i];
      line += sh === 1 ? '⚪' : sh === 2 ? (sunk.has(i) ? '🟥' : '🔥') : showShips && board.cells[i] >= 0 ? '🟩' : '🟦';
    }
    rows.push(line);
  }
  return rows.join('\n');
}
// IA « chasse / cible » : tire en damier, puis s'acharne autour des touches non coulées.
export function navAiPick(board, st) {
  while (st.queue.length) { const i = st.queue.shift(); if (!board.shots[i]) return i; }
  const free = []; for (let i = 0; i < board.shots.length; i++) if (!board.shots[i]) free.push(i);
  const parity = free.filter((i) => (Math.floor(i / NAV) + (i % NAV)) % 2 === 0);
  return pick(parity.length ? parity : free);
}
const navNeighbors = (i) => {
  const r = Math.floor(i / NAV), c = i % NAV, out = [];
  if (r > 0) out.push(i - NAV); if (r < NAV - 1) out.push(i + NAV); if (c > 0) out.push(i - 1); if (c < NAV - 1) out.push(i + 1);
  return out;
};
export function navAiAfter(board, st, i, res) {
  if (!res.hit) return;
  const add = (cell) => { for (const j of navNeighbors(cell)) if (!board.shots[j] && !st.queue.includes(j)) st.queue.push(j); };
  if (!res.sunk) return add(i);
  // navire coulé : on repart des touches qui appartiennent encore à un navire à flot
  st.queue.length = 0;
  const sunk = new Set(board.ships.filter((x) => x.hits === x.len).flatMap((x) => x.cells));
  for (let k = 0; k < board.shots.length; k++) if (board.shots[k] === 2 && !sunk.has(k)) add(k);
}

export const navale = {
  id: 'navale', name: 'Bataille navale', emoji: '🚢', min: 2, max: 2, ai: true, aliases: ['bn', 'bataillenavale'],
  blurb: 'Coulez la flotte adverse sur une grille 8×8. Seul contre l’IA ou à deux.',
  rules: 'Chaque camp cache 5 navires (4, 3, 3, 2 et 2 cases) sur une grille 8×8, placés au hasard. À ton tour, envoie *ligne puis colonne* (ex : *34* = ligne 3, colonne 4, ou *.tir 3 4*). 🔥 touché · ⚪ à l’eau · 🟥 coulé. Le premier qui coule toute la flotte adverse gagne. Ajoute *ia* en lançant la partie (*.navale ia*) pour jouer seul contre le bot : il chasse en damier puis s’acharne sur tes navires touchés.',
  async start(s, io) {
    s.state = { boards: [placeFleet(), placeFleet()], turn: 0, ai: { queue: [] } };
    const [a, b] = s.players;
    await io.say(`🚢 *BATAILLE NAVALE* : ${tag(a)} contre ${tag(b)}\n🌊 Grille 8×8 · 5 navires (4-3-3-2-2) cachés au hasard.\n\n${renderNav(s.state.boards[1])}\n\n👉 ${tag(a)}, à toi ! Envoie *ligne+colonne* (ex : 34).`);
    await maybeAiNav(s, io);
  },
  async play(s, io, idx, r, c) {
    const st = s.state;
    if (ended(s)) return;
    if (idx !== st.turn) return io.say('🤡 Ce n’est pas ton tour, matelot.');
    const foe = 1 - idx, target = st.boards[foe], i = r * NAV + c;
    if (!(r >= 0 && r < NAV && c >= 0 && c < NAV)) return io.say('🕸️ Ligne et colonne de 1 à 8.');
    if (target.shots[i]) return io.say('🕸️ Tu as déjà tiré ici, change de case.');
    const res = fire(target, i);
    const me = s.players[idx], other = s.players[foe];
    if (me.isAI) navAiAfter(target, st.ai, i, res);
    const verdict = !res.hit ? '💦 À l’eau…' : res.sunk ? `💥 *COULÉ !* (navire de ${res.ship.len} cases)` : '🔥 *Touché !*';
    const left = target.ships.filter((x) => x.hits < x.len).length;
    const grid = renderNav(target, me.isAI); // l'IA ne « voit » rien : on montre au joueur sa propre flotte quand elle tire
    const head = `${tag(me)} tire en *${r + 1}${c + 1}* : ${verdict}`;
    if (res.allSunk) {
      await io.say(`${head}\n\n${grid}\n\n🏆 *${tag(me)} a coulé toute la flotte !* ${me.isAI ? 'La machine a gagné, le clown a coulé avec dignité.' : 'Victoire au grappin 🕷️'}`);
      return io.end();
    }
    st.turn = foe;
    const prompt = other.isAI ? '' : `\n\n👉 ${tag(other)}, à toi ! Envoie *ligne+colonne* (ex : 34).`;
    await io.say(`${head}\n🎯 ${me.isAI ? 'Ta flotte' : `Flotte de ${tag(other)}`} : ${left}/${target.ships.length} navire(s) à flot\n${grid}${prompt}`);
    await maybeAiNav(s, io);
  },
  async text(s, c, io, idx) { const p = parseCoord(c.text, NAV); if (!p) return false; await this.play(s, io, idx, p[0], p[1]); return true; },
  cmds: { async tir(s, c, io, args) { const i = indexOf(s, c); const p = parseCoord(args.join(' '), NAV); if (i >= 0) { if (p) await navale.play(s, io, i, p[0], p[1]); else await io.say('🕸️ Exemple : *.tir 3 4* (ligne 3, colonne 4).'); } } },
};
async function maybeAiNav(s, io) {
  const st = s.state, p = s.players[st.turn];
  if (!p?.isAI || ended(s)) return;
  io.later(1200, () => { const i = navAiPick(st.boards[1 - st.turn], st.ai); return navale.play(s, io, st.turn, Math.floor(i / NAV), i % NAV); });
}

// ================================================================ QUIZ
// [catégorie, question, bonne réponse, 3 mauvaises]
const G = '🌍 Géographie', H = '📜 Histoire', SC = '🔬 Science', M = '🧮 Maths', C = '🎭 Culture', SP = '⚽ Sport', SM = '🕷️ Spider-Man', T = '💻 Tech', V = '🍽️ Vie & saveurs';
export const QUESTIONS = [
  [G, 'Quelle est la capitale du Togo ?', 'Lomé', 'Accra', 'Cotonou', 'Kara'],
  [G, 'Quelle est la capitale du Burkina Faso ?', 'Ouagadougou', 'Bamako', 'Niamey', 'Bobo-Dioulasso'],
  [G, 'Quelle est la capitale officielle de la Côte d’Ivoire ?', 'Yamoussoukro', 'Abidjan', 'Bouaké', 'San-Pédro'],
  [G, 'Quelle est la capitale du Nigeria ?', 'Abuja', 'Lagos', 'Kano', 'Ibadan'],
  [G, 'Quelle est la capitale du Ghana ?', 'Accra', 'Kumasi', 'Lomé', 'Tamale'],
  [G, 'Quelle est la capitale du Sénégal ?', 'Dakar', 'Saint-Louis', 'Thiès', 'Touba'],
  [G, 'Quelle est la capitale du Maroc ?', 'Rabat', 'Casablanca', 'Marrakech', 'Fès'],
  [G, 'Quelle est la capitale du Cameroun ?', 'Yaoundé', 'Douala', 'Garoua', 'Bafoussam'],
  [G, 'Quelle est la capitale du Mali ?', 'Bamako', 'Sikasso', 'Kayes', 'Tombouctou'],
  [G, 'Quel est le plus long fleuve d’Afrique ?', 'Le Nil', 'Le Congo', 'Le Niger', 'Le Zambèze'],
  [G, 'Quel est le plus haut sommet d’Afrique ?', 'Le Kilimandjaro', 'Le mont Kenya', 'Le mont Cameroun', 'Le Toubkal'],
  [G, 'Quel est le plus grand désert chaud du monde ?', 'Le Sahara', 'Le Kalahari', 'Le Gobi', 'L’Atacama'],
  [G, 'Quel est le plus grand océan du monde ?', 'L’océan Pacifique', 'L’océan Atlantique', 'L’océan Indien', 'L’océan Arctique'],
  [G, 'Quel est le pays le plus peuplé d’Afrique ?', 'Le Nigeria', 'L’Éthiopie', 'L’Égypte', 'La RD Congo'],
  [G, 'Quelle est la capitale de l’Australie ?', 'Canberra', 'Sydney', 'Melbourne', 'Perth'],
  [G, 'Quelle est la capitale du Canada ?', 'Ottawa', 'Toronto', 'Montréal', 'Vancouver'],
  [G, 'Quelle est la capitale du Brésil ?', 'Brasilia', 'Rio de Janeiro', 'São Paulo', 'Salvador'],
  [G, 'Quel est le plus grand pays du monde par sa superficie ?', 'La Russie', 'Le Canada', 'La Chine', 'Les États-Unis'],
  [G, 'Quel fleuve traverse Paris ?', 'La Seine', 'La Loire', 'Le Rhône', 'La Garonne'],
  [G, 'Quel est le plus petit pays du monde ?', 'Le Vatican', 'Monaco', 'Saint-Marin', 'Malte'],
  [G, 'Dans quelle chaîne de montagnes se trouve l’Everest ?', 'L’Himalaya', 'Les Alpes', 'Les Andes', 'Les Rocheuses'],
  [G, 'Quelle est la capitale de la Turquie ?', 'Ankara', 'Istanbul', 'Izmir', 'Antalya'],
  [G, 'Quel pays est célèbre pour le carnaval de Rio ?', 'Le Brésil', 'L’Argentine', 'Le Portugal', 'Le Mexique'],
  [H, 'En quelle année a débuté la Révolution française ?', '1789', '1776', '1815', '1848'],
  [H, 'Qui fut le premier président des États-Unis ?', 'George Washington', 'Abraham Lincoln', 'Thomas Jefferson', 'John Adams'],
  [H, 'Qui a été le premier homme à marcher sur la Lune ?', 'Neil Armstrong', 'Buzz Aldrin', 'Youri Gagarine', 'Michael Collins'],
  [H, 'En quelle année l’homme a-t-il marché sur la Lune pour la première fois ?', '1969', '1961', '1972', '1957'],
  [H, 'En quelle année le Togo est-il devenu indépendant ?', '1960', '1957', '1963', '1975'],
  [H, 'Qui fut le premier président du Togo ?', 'Sylvanus Olympio', 'Gnassingbé Eyadéma', 'Nicolas Grunitzky', 'Kléber Dadjo'],
  [H, 'En quelle année le Ghana est-il devenu indépendant ?', '1957', '1960', '1963', '1945'],
  [H, 'En quelle année s’est terminée la Seconde Guerre mondiale ?', '1945', '1939', '1918', '1950'],
  [H, 'En quelle année est tombé le mur de Berlin ?', '1989', '1961', '1991', '1975'],
  [H, 'Sur quelle île est né Napoléon Bonaparte ?', 'La Corse', 'L’île d’Elbe', 'La Sardaigne', 'La Sicile'],
  [H, 'En quelle année Christophe Colomb a-t-il atteint l’Amérique ?', '1492', '1453', '1519', '1605'],
  [H, 'En quelle année le Titanic a-t-il coulé ?', '1912', '1905', '1921', '1898'],
  [H, 'Qui est devenu président de l’Afrique du Sud en 1994 ?', 'Nelson Mandela', 'Desmond Tutu', 'Thabo Mbeki', 'Jacob Zuma'],
  [H, 'Dans quel pays se trouvent les pyramides de Gizeh ?', 'L’Égypte', 'Le Soudan', 'La Libye', 'Le Maroc'],
  [SC, 'Quel est le symbole chimique de l’or ?', 'Au', 'Ag', 'Or', 'Fe'],
  [SC, 'Quelle est la planète la plus proche du Soleil ?', 'Mercure', 'Vénus', 'Mars', 'La Terre'],
  [SC, 'Quelle est la plus grande planète du système solaire ?', 'Jupiter', 'Saturne', 'Neptune', 'La Terre'],
  [SC, 'Combien d’os compte le corps humain adulte ?', '206', '150', '312', '187'],
  [SC, 'Quel gaz les plantes absorbent-elles pour la photosynthèse ?', 'Le dioxyde de carbone', 'L’oxygène', 'L’azote', 'L’hélium'],
  [SC, 'Quel est le plus grand organe du corps humain ?', 'La peau', 'Le foie', 'Les poumons', 'L’intestin'],
  [SC, 'Combien de planètes compte le système solaire ?', '8', '7', '9', '10'],
  [SC, 'Quel est le symbole chimique du sodium ?', 'Na', 'So', 'Sd', 'S'],
  [SC, 'Qui a formulé la théorie de la relativité ?', 'Albert Einstein', 'Isaac Newton', 'Galilée', 'Nikola Tesla'],
  [SC, 'À quelle température l’eau bout-elle au niveau de la mer ?', '100 °C', '90 °C', '110 °C', '212 °C'],
  [SC, 'Combien de cœurs possède une pieuvre ?', '3', '1', '2', '8'],
  [SC, 'Quel est l’animal terrestre le plus rapide ?', 'Le guépard', 'Le lion', 'L’antilope', 'Le lévrier'],
  [SC, 'Quelle planète est surnommée la planète rouge ?', 'Mars', 'Vénus', 'Jupiter', 'Mercure'],
  [SC, 'Quelle est la vitesse approximative de la lumière ?', '300 000 km/s', '150 000 km/s', '30 000 km/s', '1 000 000 km/s'],
  [SC, 'Quel est le plus gros animal du monde ?', 'La baleine bleue', 'L’éléphant d’Afrique', 'Le requin-baleine', 'La girafe'],
  [SC, 'Combien de pattes a une araignée ?', '8', '6', '10', '4'],
  [SC, 'Quel est le seul mammifère capable de voler ?', 'La chauve-souris', 'L’écureuil volant', 'Le colibri', 'Le pangolin'],
  [SC, 'Quelle est la formule chimique de l’eau ?', 'H2O', 'CO2', 'O2', 'NaCl'],
  [M, 'Combien font 7 × 8 ?', '56', '54', '49', '63'],
  [M, 'Combien font 9 × 9 ?', '81', '72', '99', '89'],
  [M, 'Quelle est la racine carrée de 144 ?', '12', '14', '11', '16'],
  [M, 'Lequel de ces nombres est premier ?', '17', '15', '21', '27'],
  [M, 'Combien de côtés a un hexagone ?', '6', '5', '7', '8'],
  [M, 'Combien de zéros y a-t-il dans un million ?', '6', '5', '7', '9'],
  [M, 'Combien de jours compte une année bissextile ?', '366', '365', '364', '367'],
  [M, 'Combien font 15 % de 200 ?', '30', '15', '20', '25'],
  [C, 'Qui a peint la Joconde ?', 'Léonard de Vinci', 'Michel-Ange', 'Raphaël', 'Picasso'],
  [C, 'Qui a écrit « Les Misérables » ?', 'Victor Hugo', 'Émile Zola', 'Molière', 'Balzac'],
  [C, 'Qui a écrit « Le Petit Prince » ?', 'Antoine de Saint-Exupéry', 'Jules Verne', 'Albert Camus', 'Marcel Pagnol'],
  [C, 'Combien de touches compte un piano standard ?', '88', '76', '96', '64'],
  [C, 'Quel artiste est surnommé le « Roi de la pop » ?', 'Michael Jackson', 'Prince', 'Elvis Presley', 'Justin Bieber'],
  [C, 'Qui est considéré comme le créateur de l’afrobeat ?', 'Fela Kuti', 'Burna Boy', 'Manu Dibango', 'Salif Keïta'],
  [C, 'Combien de cordes a une guitare classique ?', '6', '4', '5', '7'],
  [C, 'Quelle couleur obtient-on en mélangeant du bleu et du jaune ?', 'Le vert', 'L’orange', 'Le violet', 'Le marron'],
  [C, 'Quelle langue compte le plus de locuteurs natifs au monde ?', 'Le mandarin', 'L’anglais', 'L’espagnol', 'Le hindi'],
  [C, 'Quelle est la langue officielle du Brésil ?', 'Le portugais', 'L’espagnol', 'L’anglais', 'Le brésilien'],
  [C, 'De quel pays vient la pizza ?', 'L’Italie', 'La Grèce', 'La France', 'L’Espagne'],
  [C, 'Combien de bandes horizontales compte le drapeau du Togo ?', '5', '3', '4', '7'],
  [C, 'Quelle monnaie est utilisée au Togo ?', 'Le franc CFA', 'Le cedi', 'Le naira', 'Le dirham'],
  [C, 'Quelle est la monnaie du Japon ?', 'Le yen', 'Le won', 'Le yuan', 'Le baht'],
  [SP, 'Quel pays a remporté la Coupe du monde de football 2018 ?', 'La France', 'La Croatie', 'Le Brésil', 'L’Allemagne'],
  [SP, 'Quel pays a remporté la Coupe du monde de football 2022 ?', 'L’Argentine', 'La France', 'Le Maroc', 'La Croatie'],
  [SP, 'Quel pays a remporté la CAN jouée début 2024 ?', 'La Côte d’Ivoire', 'Le Nigeria', 'Le Sénégal', 'L’Égypte'],
  [SP, 'Quel pays a remporté la Coupe du monde de football 2010 ?', 'L’Espagne', 'Les Pays-Bas', 'L’Allemagne', 'L’Uruguay'],
  [SP, 'Combien de joueurs une équipe de football aligne-t-elle sur le terrain ?', '11', '9', '10', '12'],
  [SP, 'Dans quel sport joue-t-on à Roland-Garros ?', 'Le tennis', 'Le golf', 'Le rugby', 'Le cyclisme'],
  [SP, 'Combien d’anneaux compte le symbole olympique ?', '5', '4', '6', '7'],
  [SP, 'Dans quelle ville se sont déroulés les Jeux olympiques d’été de 2024 ?', 'Paris', 'Tokyo', 'Los Angeles', 'Londres'],
  [SP, 'Quelle est la nationalité de Cristiano Ronaldo ?', 'Portugaise', 'Espagnole', 'Brésilienne', 'Italienne'],
  [SM, 'Quelle est l’identité secrète de Spider-Man dans les films classiques ?', 'Peter Parker', 'Bruce Wayne', 'Clark Kent', 'Tony Stark'],
  [SM, 'Comment s’appelle l’oncle de Peter Parker ?', 'Ben', 'Tom', 'Harry', 'Max'],
  [SM, 'Comment s’appelle la tante de Peter Parker ?', 'May', 'Jane', 'Mary', 'Lois'],
  [SM, 'Quel super-vilain est surnommé « Doc Ock » ?', 'Docteur Octopus', 'Le Vautour', 'Sandman', 'Le Lézard'],
  [SM, 'Dans quel journal Peter Parker vend-il ses photos ?', 'Le Daily Bugle', 'Le Daily Planet', 'Le Gotham Gazette', 'Le New York Post'],
  [T, 'Que signifie « USB » ?', 'Universal Serial Bus', 'Unified System Backup', 'Ultra Speed Byte', 'Universal Software Base'],
  [T, 'Qui a fondé Microsoft ?', 'Bill Gates', 'Steve Jobs', 'Mark Zuckerberg', 'Elon Musk'],
  [T, 'Quel langage structure le contenu des pages web ?', 'HTML', 'Python', 'SQL', 'Java'],
  [T, 'À quelle entreprise appartient WhatsApp ?', 'Meta', 'Google', 'Microsoft', 'Apple'],
  [T, 'Quel système d’exploitation mobile est développé par Google ?', 'Android', 'iOS', 'Windows Phone', 'Symbian'],
  [V, 'L’attiéké est fabriqué à partir de quel aliment ?', 'Le manioc', 'Le maïs', 'Le riz', 'L’igname'],
  [V, 'Quel est l’ingrédient principal du guacamole ?', 'L’avocat', 'La tomate', 'Le concombre', 'Le citron'],
  [V, 'Quel insecte produit le miel ?', 'L’abeille', 'La guêpe', 'Le bourdon', 'La fourmi'],
];
export const QUIZ_ROUNDS = 10;
export const QUIZ_MS = 20000;
export function buildQuiz(n = QUIZ_ROUNDS) {
  return shuffle(QUESTIONS).slice(0, n).map(([cat, q, good, ...bad]) => {
    const opts = shuffle([good, ...bad]);
    return { cat, q, opts, a: opts.indexOf(good) };
  });
}
const LETTERS = ['A', 'B', 'C', 'D'];

export const quiz = {
  id: 'quiz', name: 'Quiz', emoji: '🧠', min: 1, max: 20, aliases: ['culture', 'trivia'],
  blurb: '10 questions de culture générale : le plus rapide marque le plus.',
  rules: '10 questions à 4 choix, *20 secondes* chacune. Réponds par *A*, *B*, *C* ou *D* (ou *.quizrep b*). Bonne réponse = 1 point, et *+1* pour le plus rapide à trouver quand on est plusieurs. Une seule réponse par question. Géographie, histoire, science, sport, Afrique, Spider-Man…',
  async start(s, io) {
    s.state = { qs: buildQuiz(), i: 0, scores: new Map(), token: 0, open: false, answers: new Map(), order: [], timer: null };
    const n = s.players.length;
    await io.say(`🧠 *QUIZ* — ${s.state.qs.length} questions, ${QUIZ_MS / 1000} s par question, ${n > 1 ? `${n} joueurs` : 'en solo'}.\nRéponds par *A*, *B*, *C* ou *D*. Prêts ?`);
    io.later(2000, () => quiz.ask(s, io));
  },
  async ask(s, io) {
    const st = s.state;
    if (ended(s)) return;
    if (st.i >= st.qs.length) return quiz.finish(s, io);
    const q = st.qs[st.i], token = ++st.token;
    st.open = true; st.answers = new Map(); st.order = [];
    await io.say([`${q.cat} · *Question ${st.i + 1}/${st.qs.length}*`, `❓ ${q.q}`, '', ...q.opts.map((o, k) => `*${LETTERS[k]}.* ${o}`), '', `⏱️ ${QUIZ_MS / 1000} s`].join('\n'));
    st.timer = io.later(QUIZ_MS, () => quiz.reveal(s, io, token));
  },
  async answer(s, io, idx, letter) {
    const st = s.state;
    if (!st.open) return false;
    const k = 'abcd'.indexOf(String(letter).toLowerCase());
    if (k < 0) return false;
    const p = s.players[idx];
    if (st.answers.has(p.id)) return true; // déjà répondu : on consomme sans bruit
    st.answers.set(p.id, k); st.order.push(p.id);
    if (st.answers.size >= s.players.length) { io.clear(st.timer); await quiz.reveal(s, io, st.token); }
    return true;
  },
  async reveal(s, io, token) {
    const st = s.state;
    if (ended(s) || token !== st.token || !st.open) return;
    st.open = false; io.clear(st.timer);
    const q = st.qs[st.i], multi = s.players.length > 1;
    const good = st.order.filter((id) => st.answers.get(id) === q.a).map((id) => s.players.find((p) => p.id === id));
    const bad = st.order.filter((id) => st.answers.get(id) !== q.a).map((id) => s.players.find((p) => p.id === id));
    good.forEach((p, n) => st.scores.set(p.id, (st.scores.get(p.id) || 0) + 1 + (multi && n === 0 ? 1 : 0)));
    const silent = s.players.filter((p) => !st.answers.has(p.id));
    const lines = [`✅ Réponse : *${LETTERS[q.a]}. ${q.opts[q.a]}*`];
    if (good.length) lines.push(`🏅 ${good.map((p, n) => `${tag(p)}${multi && n === 0 ? ' ⚡+2' : ' +1'}`).join(' · ')}`);
    if (bad.length) lines.push(`❌ ${bad.map(tag).join(' · ')}`);
    if (silent.length) lines.push(`💤 ${silent.map(tag).join(' · ')}`);
    if (!good.length) lines.push('🤡 Personne ! Le clown ricane.');
    st.i++;
    if (multi && st.i < st.qs.length) lines.push('', '📊 ' + ranking(s.players, st.scores).slice(0, 3).map((r) => `${tag(r.p)} ${r.pts}`).join(' · '));
    await io.say(lines.join('\n'));
    io.later(2500, () => quiz.ask(s, io));
  },
  async finish(s, io) {
    const st = s.state, total = st.qs.length;
    if (s.players.length === 1) {
      const pts = st.scores.get(s.players[0].id) || 0;
      const verdict = pts === total ? '🏆 Sans faute, génie !' : pts >= total * 0.7 ? '🔥 Très belle performance.' : pts >= total * 0.4 ? '👍 Pas mal du tout.' : '🤡 Le clown te conseille de réviser.';
      await io.say(`🏁 *Quiz terminé* — ${tag(s.players[0])} : *${pts}/${total}*\n${verdict}`);
    } else {
      await io.say(`🏁 *Quiz terminé !*\n\n${rankText(ranking(s.players, st.scores))}\n\n👏 Bravo ${tag(ranking(s.players, st.scores)[0].p)} !`);
    }
    io.end();
  },
  async text(s, c, io, idx) { return /^[a-d]$/i.test(c.text.trim()) ? quiz.answer(s, io, idx, c.text.trim()) : false; },
  cmds: { async quizrep(s, c, io, args) { const i = indexOf(s, c); if (i >= 0) await quiz.answer(s, io, i, (args[0] || '').trim()); } },
};

// ================================================================ MEMORY
export const MEM_EMOJI = ['🐶', '🐱', '🦊', '🐼', '🦁', '🐸', '🐙', '🦄'];
export const MEM_N = 4;
export const newMemory = () => shuffle([...MEM_EMOJI, ...MEM_EMOJI]);
function renderMemory(st, shown = []) {
  const rows = [gridHead(MEM_N)];
  for (let r = 0; r < MEM_N; r++) {
    let line = numEmoji(r + 1);
    for (let c = 0; c < MEM_N; c++) { const i = r * MEM_N + c; line += st.matched[i] || shown.includes(i) ? st.cards[i] : '🟦'; }
    rows.push(line);
  }
  return rows.join('\n');
}
export const memory = {
  id: 'memory', name: 'Memory', emoji: '🧩', min: 1, max: 4, aliases: ['paires', 'memo'],
  blurb: 'Retrouvez les 8 paires d’animaux. Seul ou jusqu’à 4 joueurs.',
  rules: '16 cartes cachées, 8 paires. À ton tour, retourne une carte en envoyant *ligne+colonne* (ex : *23*), puis une seconde. Paire trouvée = un point et tu rejoues. Sinon la main passe. Solo : trouve toutes les paires en un minimum d’essais.',
  async start(s, io) {
    s.state = { cards: newMemory(), matched: Array(16).fill(false), first: null, turn: 0, scores: new Map(), tries: 0 };
    await io.say(`🧩 *MEMORY* — 8 paires à retrouver.\n\n${renderMemory(s.state)}\n\n👉 ${tag(s.players[0])}, retourne une carte : *ligne+colonne* (ex : 23).`);
  },
  async flip(s, io, idx, r, c) {
    const st = s.state;
    if (ended(s)) return;
    if (idx !== st.turn) return io.say('🤡 Ce n’est pas ton tour.');
    const i = r * MEM_N + c;
    if (!(r >= 0 && r < MEM_N && c >= 0 && c < MEM_N)) return io.say('🕸️ Ligne et colonne de 1 à 4.');
    if (st.matched[i] || st.first === i) return io.say('🕸️ Cette carte est déjà retournée.');
    const me = s.players[idx];
    if (st.first === null) {
      st.first = i;
      return io.say(`${renderMemory(st, [i])}\n\n🃏 ${tag(me)} : première carte ${st.cards[i]}. Et la seconde ?`);
    }
    const a = st.first; st.first = null; st.tries++;
    if (st.cards[a] === st.cards[i]) {
      st.matched[a] = st.matched[i] = true;
      st.scores.set(me.id, (st.scores.get(me.id) || 0) + 1);
      if (st.matched.every(Boolean)) {
        const board = renderMemory(st);
        if (s.players.length === 1) await io.say(`${board}\n\n🏆 *Toutes les paires en ${st.tries} essais !* ${st.tries <= 10 ? '🧠 Mémoire de pieuvre.' : st.tries <= 16 ? '👍 Honnête.' : '🤡 Courage, le clown a déjà oublié.'}`);
        else { const rk = ranking(s.players, st.scores); await io.say(`${board}\n\n🏁 *Fin de partie !*\n\n${rankText(rk)}\n\n🏆 Bravo ${tag(rk[0].p)} !`); }
        return io.end();
      }
      return io.say(`${renderMemory(st)}\n\n✨ *Paire ${st.cards[i]} !* ${tag(me)} rejoue.`);
    }
    const shown = renderMemory(st, [a, i]);
    st.turn = (st.turn + 1) % s.players.length;
    const next = s.players[st.turn];
    await io.say(`${shown}\n\n❌ Raté (${st.cards[a]} ≠ ${st.cards[i]}).${s.players.length > 1 ? `\n👉 ${tag(next)}, à toi !` : `\n🔁 Essai ${st.tries}, continue !`}`);
  },
  async text(s, c, io, idx) { const p = parseCoord(c.text, MEM_N); if (!p) return false; await this.flip(s, io, idx, p[0], p[1]); return true; },
  cmds: { async carte(s, c, io, args) { const i = indexOf(s, c); const p = parseCoord(args.join(' '), MEM_N); if (i >= 0) { if (p) await memory.flip(s, io, i, p[0], p[1]); else await io.say('🕸️ Exemple : *.carte 2 3* (ligne 2, colonne 3).'); } } },
};

// ================================================================ 2048
export function slideRow(row) { // glisse vers la gauche
  const t = row.filter(Boolean), out = []; let gained = 0;
  for (let i = 0; i < t.length; i++) {
    if (t[i] === t[i + 1]) { out.push(t[i] * 2); gained += t[i] * 2; i++; } else out.push(t[i]);
  }
  while (out.length < row.length) out.push(0);
  return { row: out, gained };
}
// dir : 'g' gauche · 'd' droite · 'h' haut · 'b' bas
export function move2048(grid, dir) {
  const n = grid.length, g = grid.map((r) => r.slice());
  let gained = 0, moved = false;
  for (let k = 0; k < n; k++) {
    let line = dir === 'g' || dir === 'd' ? g[k].slice() : g.map((r) => r[k]);
    if (dir === 'd' || dir === 'b') line.reverse();
    const res = slideRow(line);
    gained += res.gained;
    line = res.row;
    if (dir === 'd' || dir === 'b') line.reverse();
    for (let j = 0; j < n; j++) {
      const [r, c] = dir === 'g' || dir === 'd' ? [k, j] : [j, k];
      if (g[r][c] !== line[j]) moved = true;
      g[r][c] = line[j];
    }
  }
  return { grid: g, gained, moved };
}
export const canMove2048 = (g) => ['g', 'd', 'h', 'b'].some((d) => move2048(g, d).moved);
export function spawn2048(g) {
  const free = []; g.forEach((row, r) => row.forEach((v, c) => { if (!v) free.push([r, c]); }));
  if (!free.length) return false;
  const [r, c] = pick(free); g[r][c] = Math.random() < 0.9 ? 2 : 4;
  return true;
}
const DIR_WORDS = { h: 'h', z: 'h', w: 'h', '⬆': 'h', haut: 'h', b: 'b', s: 'b', '⬇': 'b', bas: 'b', g: 'g', q: 'g', a: 'g', '⬅': 'g', gauche: 'g', d: 'd', '➡': 'd', droite: 'd' };
export const parseDir = (t) => DIR_WORDS[String(t || '').replace(/\uFE0F/g, '').trim().toLowerCase()] || null;
const render2048 = (st) => '```\n' + st.grid.map((r) => r.map((v) => (v ? String(v) : '·').padStart(5)).join('')).join('\n\n') + '\n```';

export const jeu2048 = {
  id: '2048', name: '2048', emoji: '🔢', min: 1, max: 1, aliases: ['deuxmille'],
  blurb: 'Fusionne les tuiles jusqu’à 2048. Solo.',
  rules: 'Glisse les tuiles : *h* (haut ⬆️) · *b* (bas ⬇️) · *g* (gauche ⬅️) · *d* (droite ➡️). Tu peux aussi envoyer les flèches ⬆️⬇️⬅️➡️, ou *.dir h*. Deux tuiles identiques fusionnent. Atteins 2048, puis continue pour battre ton score. La partie s’arrête quand plus rien ne bouge.',
  async start(s, io) {
    const grid = Array.from({ length: 4 }, () => Array(4).fill(0));
    spawn2048(grid); spawn2048(grid);
    s.state = { grid, score: 0, won: false, moves: 0 };
    await io.say(`🔢 *2048*\n${render2048(s.state)}\n⬆️ h · ⬇️ b · ⬅️ g · ➡️ d`);
  },
  async move(s, io, dir) {
    const st = s.state;
    if (ended(s)) return;
    const res = move2048(st.grid, dir);
    if (!res.moved) return io.say('🕸️ Ça ne bouge pas dans ce sens, essaie une autre direction.');
    st.grid = res.grid; st.score += res.gained; st.moves++;
    spawn2048(st.grid);
    const best = Math.max(...st.grid.flat());
    let extra = '';
    if (best >= 2048 && !st.won) { st.won = true; extra = '\n🏆 *2048 atteint !* Tu peux continuer pour battre ton score.'; }
    if (!canMove2048(st.grid)) {
      await io.say(`🔢 *2048*\n${render2048(st)}\n💀 *Plus de coups !* Score final : *${st.score}* · meilleure tuile : *${best}* · ${st.moves} coups.${extra}`);
      return io.end();
    }
    await io.say(`🔢 Score *${st.score}* · meilleure tuile *${best}*\n${render2048(st)}${extra}`);
  },
  async text(s, c, io) { const d = parseDir(c.text); if (!d) return false; await this.move(s, io, d); return true; },
  cmds: { async dir(s, c, io, args) { const i = indexOf(s, c); const d = parseDir(args[0]); if (i >= 0) { if (d) await jeu2048.move(s, io, d); else await io.say('🕸️ Direction : h, b, g ou d.'); } } },
};

// ================================================================ DÉMINEUR
export const MINE_N = 8, MINE_COUNT = 10;
export function neighbors(i, n = MINE_N) {
  const r = Math.floor(i / n), c = i % n, out = [];
  for (let dr = -1; dr <= 1; dr++) for (let dc = -1; dc <= 1; dc++) {
    if (!dr && !dc) continue;
    const rr = r + dr, cc = c + dc;
    if (rr >= 0 && rr < n && cc >= 0 && cc < n) out.push(rr * n + cc);
  }
  return out;
}
// Les mines sont posées au premier clic : la première case (et ses voisines) est toujours sûre.
export function layMines(first, n = MINE_N, count = MINE_COUNT) {
  const safe = new Set([first, ...neighbors(first, n)]);
  const pool = shuffle(Array.from({ length: n * n }, (_, i) => i).filter((i) => !safe.has(i)));
  const mines = new Set(pool.slice(0, count));
  const num = Array.from({ length: n * n }, (_, i) => (mines.has(i) ? -1 : neighbors(i, n).filter((j) => mines.has(j)).length));
  return { mines, num };
}
export function floodReveal(num, revealed, flags, start, n = MINE_N) {
  const stack = [start];
  while (stack.length) {
    const i = stack.pop();
    if (revealed[i] || flags[i]) continue;
    revealed[i] = true;
    if (num[i] === 0) for (const j of neighbors(i, n)) if (!revealed[j]) stack.push(j);
  }
}
export function renderMines(st, { reveal = false, boom = -1 } = {}) {
  const rows = [gridHead(MINE_N)];
  for (let r = 0; r < MINE_N; r++) {
    let line = numEmoji(r + 1);
    for (let c = 0; c < MINE_N; c++) {
      const i = r * MINE_N + c, isMine = st.mines?.has(i);
      if (reveal && isMine) line += i === boom ? '💥' : st.flags[i] ? '🚩' : '💣';
      else if (reveal && st.flags[i]) line += '❌';
      else if (st.flags[i]) line += '🚩';
      else if (!st.revealed[i]) line += '⬜';
      else line += st.num[i] === 0 ? '⬛' : numEmoji(st.num[i]);
    }
    rows.push(line);
  }
  return rows.join('\n');
}
export const demineur = {
  id: 'demineur', name: 'Démineur', emoji: '💣', min: 1, max: 6, aliases: ['mines', 'minesweeper'],
  blurb: 'Découvrez la grille 8×8 sans sauter sur une des 10 mines. En équipe.',
  rules: 'Grille 8×8 avec 10 mines. Envoie *ligne+colonne* (ex : *34*) pour découvrir une case. Le chiffre indique combien de mines touchent la case (8 voisines). *.drapeau 34* pose ou retire un drapeau 🚩. Le premier clic est toujours sûr. Tout le monde joue ensemble : découvrez toutes les cases sûres pour gagner !',
  async start(s, io) {
    s.state = { revealed: Array(MINE_N * MINE_N).fill(false), flags: Array(MINE_N * MINE_N).fill(false), mines: null, num: null, started: false };
    await io.say(`💣 *DÉMINEUR* — grille 8×8, ${MINE_COUNT} mines.\n\n${renderMines(s.state)}\n\n👉 Envoie *ligne+colonne* (ex : 34) pour creuser · *.drapeau 34* pour marquer.`);
  },
  async dig(s, io, who, r, c) {
    const st = s.state;
    if (ended(s)) return;
    if (!(r >= 0 && r < MINE_N && c >= 0 && c < MINE_N)) return io.say('🕸️ Ligne et colonne de 1 à 8.');
    const i = r * MINE_N + c;
    if (st.flags[i]) return io.say(`🚩 Case ${r + 1}${c + 1} marquée : retire d’abord le drapeau (*.drapeau ${r + 1}${c + 1}*).`);
    if (st.revealed[i]) return io.say('🕸️ Cette case est déjà découverte.');
    if (!st.started) { Object.assign(st, layMines(i), { started: true }); }
    if (st.mines.has(i)) {
      await io.say(`${renderMines(st, { reveal: true, boom: i })}\n\n💥 *BOUM !* ${tag(who)} a marché sur une mine en ${r + 1}${c + 1}. Le clown vole en morceaux (de confettis).`);
      return io.end();
    }
    floodReveal(st.num, st.revealed, st.flags, i);
    const safeLeft = st.revealed.filter((v, k) => !v && !st.mines.has(k)).length;
    if (safeLeft === 0) {
      st.mines.forEach((k) => { st.flags[k] = true; });
      await io.say(`${renderMines(st)}\n\n🏆 *Terrain déminé !* Bien joué, l’équipe.`);
      return io.end();
    }
    const flagged = st.flags.filter(Boolean).length;
    await io.say(`${renderMines(st)}\n\n💣 Mines restantes (selon les drapeaux) : *${MINE_COUNT - flagged}* · ⬜ cases sûres à trouver : *${safeLeft}*`);
  },
  async flag(s, io, r, c) {
    const st = s.state;
    if (ended(s)) return;
    if (!(r >= 0 && r < MINE_N && c >= 0 && c < MINE_N)) return io.say('🕸️ Ligne et colonne de 1 à 8.');
    const i = r * MINE_N + c;
    if (st.revealed[i]) return io.say('🕸️ Cette case est déjà découverte.');
    st.flags[i] = !st.flags[i];
    await io.say(`${renderMines(st)}\n\n${st.flags[i] ? '🚩 Drapeau posé' : '⬜ Drapeau retiré'} en ${r + 1}${c + 1}.`);
  },
  async text(s, c, io, idx) { const p = parseCoord(c.text, MINE_N); if (!p) return false; await this.dig(s, io, s.players[idx], p[0], p[1]); return true; },
  cmds: {
    async creuse(s, c, io, args) { const i = indexOf(s, c); const p = parseCoord(args.join(' '), MINE_N); if (i >= 0 && p) await demineur.dig(s, io, s.players[i], p[0], p[1]); },
    async drapeau(s, c, io, args) { const i = indexOf(s, c); const p = parseCoord(args.join(' '), MINE_N); if (i >= 0) { if (p) await demineur.flag(s, io, p[0], p[1]); else await io.say('🕸️ Exemple : *.drapeau 3 4* (ligne 3, colonne 4).'); } },
  },
};

// ================================================================ ANAGRAMME
export const ANA_WORDS = [...new Set(WORDS.map((w) => noAccents(w).toLowerCase()).filter((w) => /^[a-z]{5,11}$/.test(w)))];
const ANA_ORIG = new Map(WORDS.map((w) => [noAccents(w).toLowerCase(), w.toLowerCase()]));
export function scramble(word) {
  const letters = [...word];
  for (let t = 0; t < 30; t++) { const m = shuffle(letters).join(''); if (m !== word) return m; }
  return letters.reverse().join('');
}
export const ANA_ROUNDS = 8, ANA_HINT_MS = 15000, ANA_MS = 30000;
export const anagramme = {
  id: 'anagramme', name: 'Anagramme', emoji: '🔤', min: 1, max: 20, aliases: ['anagram', 'motmele'],
  blurb: 'Remets les lettres dans l’ordre : le plus rapide gagne le point.',
  rules: '8 manches. Je mélange les lettres d’un mot, tape simplement le mot (sans commande). Après 15 s je donne un indice (première lettre). *2 points* avant l’indice, *1 point* après. 30 s par mot.',
  async start(s, io) {
    s.state = { words: shuffle(ANA_WORDS).slice(0, ANA_ROUNDS), i: 0, scores: new Map(), token: 0, open: false, cur: null, timers: [] };
    await io.say(`🔤 *ANAGRAMME* — ${ANA_ROUNDS} manches. Tape directement le mot !`);
    io.later(1800, () => anagramme.round(s, io));
  },
  async round(s, io) {
    const st = s.state;
    if (ended(s)) return;
    if (st.i >= st.words.length) return anagramme.finish(s, io);
    const norm = st.words[st.i], token = ++st.token;
    st.cur = { norm, orig: ANA_ORIG.get(norm) || norm, hint: false };
    st.open = true;
    await io.say(`🔤 *Manche ${st.i + 1}/${st.words.length}* — ${norm.length} lettres\n\n*${[...scramble(norm)].join(' ').toUpperCase()}*`);
    st.timers = [
      io.later(ANA_HINT_MS, () => anagramme.hint(s, io, token)),
      io.later(ANA_MS, () => anagramme.timeout(s, io, token)),
    ];
  },
  async hint(s, io, token) {
    const st = s.state;
    if (ended(s) || token !== st.token || !st.open) return;
    st.cur.hint = true;
    await io.say(`💡 Indice : *${st.cur.norm[0].toUpperCase()}${' _'.repeat(st.cur.norm.length - 1)}*`);
  },
  async timeout(s, io, token) {
    const st = s.state;
    if (ended(s) || token !== st.token || !st.open) return;
    st.open = false; st.timers.forEach((t) => io.clear(t));
    st.i++;
    await io.say(`⌛ Temps écoulé ! C’était *${st.cur.orig.toUpperCase()}*.`);
    io.later(2000, () => anagramme.round(s, io));
  },
  async guess(s, io, idx, text) {
    const st = s.state;
    if (!st.open || noAccents(String(text).trim()).toLowerCase() !== st.cur.norm) return false;
    st.open = false; st.timers.forEach((t) => io.clear(t));
    const p = s.players[idx], pts = st.cur.hint ? 1 : 2;
    st.scores.set(p.id, (st.scores.get(p.id) || 0) + pts);
    st.i++;
    await io.say(`✅ *${st.cur.orig.toUpperCase()}* ! ${tag(p)} marque *+${pts}*${s.players.length > 1 ? `\n📊 ${ranking(s.players, st.scores).slice(0, 3).map((r) => `${tag(r.p)} ${r.pts}`).join(' · ')}` : ''}`);
    io.later(2000, () => anagramme.round(s, io));
    return true;
  },
  async finish(s, io) {
    const st = s.state, rk = ranking(s.players, st.scores);
    if (s.players.length === 1) await io.say(`🏁 *Anagramme terminé* — ${tag(s.players[0])} : *${rk[0].pts}/${ANA_ROUNDS * 2}* points.`);
    else await io.say(`🏁 *Anagramme terminé !*\n\n${rankText(rk)}\n\n👏 Bravo ${tag(rk[0].p)} !`);
    io.end();
  },
  async text(s, c, io, idx) { return /^[a-zà-ÿ'’-]{3,15}$/i.test(c.text.trim()) ? anagramme.guess(s, io, idx, c.text.trim()) : false; },
  cmds: { async mot(s, c, io, args) { const i = indexOf(s, c); if (i >= 0 && args[0]) await anagramme.guess(s, io, i, args[0]); } },
};

// ================================================================ PLUS OU MOINS
export const plusoumoins = {
  id: 'plusoumoins', name: 'Plus ou moins', emoji: '🎯', min: 1, max: 12, aliases: ['justeprix', 'devine'],
  blurb: 'Devine le nombre secret entre 1 et 100 avec « plus » et « moins ».',
  rules: 'Je pense à un nombre entre *1 et 100*. Envoie un nombre : je réponds « plus grand » ou « plus petit », avec chaud/froid. Le premier à trouver gagne. Solo : 10 essais. À plusieurs : 6 essais + 3 par joueur pour toute la salle. Tu peux aussi envoyer *.chiffre 42*.',
  async start(s, io) {
    const n = s.players.length;
    s.state = { secret: rand(1, 100), lo: 1, hi: 100, tries: 0, max: n === 1 ? 10 : 6 + 3 * n };
    await io.say(`🎯 *PLUS OU MOINS* — j’ai choisi un nombre entre *1 et 100*.\n⏳ ${s.state.max} essais. Envoie ton premier nombre !`);
  },
  async guess(s, io, idx, n) {
    const st = s.state, p = s.players[idx];
    if (ended(s)) return;
    if (!(n >= 1 && n <= 100)) return io.say('🕸️ Un nombre entre 1 et 100, mon grand.');
    if (n < st.lo || n > st.hi) return io.say(`🤡 Tu sais déjà que c’est entre *${st.lo}* et *${st.hi}*.`);
    st.tries++;
    if (n === st.secret) { await io.say(`🏆 *${n}* ! ${tag(p)} a trouvé en ${st.tries} essai${st.tries > 1 ? 's' : ''}.${st.tries <= 5 ? ' Voyant ou extralucide ?' : ''}`); return io.end(); }
    if (n < st.secret) st.lo = Math.max(st.lo, n + 1); else st.hi = Math.min(st.hi, n - 1);
    if (st.tries >= st.max) { await io.say(`💥 Perdu ! Le nombre était *${st.secret}*.`); return io.end(); }
    const d = Math.abs(n - st.secret);
    const heat = d <= 3 ? '🔥 Brûlant !' : d <= 10 ? '♨️ Chaud' : d <= 25 ? '🌡️ Tiède' : '🧊 Froid';
    await io.say(`${n < st.secret ? '🔼 *Plus grand*' : '🔽 *Plus petit*'} que ${n} — ${heat}\n🎯 Entre *${st.lo}* et *${st.hi}* · essai ${st.tries}/${st.max} (${tag(p)})`);
  },
  async text(s, c, io, idx) { if (!/^\d{1,3}$/.test(c.text.trim())) return false; await this.guess(s, io, idx, Number(c.text.trim())); return true; },
  cmds: { async chiffre(s, c, io, args) { const i = indexOf(s, c); if (i >= 0 && /^\d{1,3}$/.test(args[0] || '')) await plusoumoins.guess(s, io, i, Number(args[0])); } },
};

export const EXTRA_GAMES = [navale, quiz, memory, jeu2048, demineur, anagramme, plusoumoins];
