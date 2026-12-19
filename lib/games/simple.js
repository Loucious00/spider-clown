// Morpion, Puissance 4, Mastermind, Pendu
import { pick, shuffle, noAccents } from '../helpers.js';
import { tag, indexOf, numEmoji } from './engine.js';

// ---------------------------------------------------------------- MORPION
export const LINES = [[0, 1, 2], [3, 4, 5], [6, 7, 8], [0, 3, 6], [1, 4, 7], [2, 5, 8], [0, 4, 8], [2, 4, 6]];
export const winnerTTT = (b) => { for (const [x, y, z] of LINES) if (b[x] && b[x] === b[y] && b[y] === b[z]) return b[x]; return null; };
export const renderTTT = (b) => [0, 3, 6].map((r) => [0, 1, 2].map((i) => b[r + i] || numEmoji(r + i + 1)).join(' ')).join('\n');

const MARKS = ['❌', '⭕'];

// Minimax exact (9 cases : exploration complète instantanée) → l'IA ne perd jamais.
function ttMinimax(board, mark, other) {
  const w = winnerTTT(board);
  if (w === mark) return { score: 1 };
  if (w === other) return { score: -1 };
  if (board.every(Boolean)) return { score: 0 };
  let best = null;
  for (let i = 0; i < 9; i++) {
    if (board[i]) continue;
    board[i] = mark;
    const r = ttMinimax(board, other, mark);
    board[i] = null;
    if (!best || -r.score > best.score) best = { score: -r.score, move: i };
  }
  return best;
}
export function ttAiMove(board, aiMark) {
  const other = aiMark === '❌' ? '⭕' : '❌';
  return ttMinimax([...board], aiMark, other).move + 1;
}

export const morpion = {
  id: 'morpion', name: 'Morpion', emoji: '⭕', min: 1, max: 2, ai: true, aliases: ['tictactoe'],
  blurb: 'Alignez trois symboles. Le classique, en version clown. Jouable seul contre l’IA.',
  rules: 'À ton tour, envoie un chiffre de *1 à 9* (ou *.case 5*) pour poser ton symbole. Trois alignés = victoire. Ajoute *ia* en lançant la partie (*.morpion ia*) pour jouer seul contre le bot : vrai algorithme imbattable, pas un coup au hasard.',
  async start(s, io) {
    s.state = { board: Array(9).fill(null), turn: 0 };
    await io.say(`⭕❌ *MORPION* : ${tag(s.players[0])} (❌) contre ${tag(s.players[1])} (⭕)\n\n${renderTTT(s.state.board)}\n\n👉 ${tag(s.players[0])}, à toi ! Envoie un chiffre de 1 à 9.`);
    await maybeAiTurn(s, io);
  },
  async play(s, io, idx, n) {
    const st = s.state;
    if (idx !== st.turn) return io.say('🤡 Ce n’est pas ton tour, patience.');
    if (!(n >= 1 && n <= 9) || st.board[n - 1]) return io.say('🕸️ Case invalide ou déjà prise.');
    st.board[n - 1] = MARKS[idx];
    const w = winnerTTT(st.board);
    const grid = renderTTT(st.board);
    if (w) { await io.say(`${grid}\n\n🏆 *${tag(s.players[idx])} gagne !* (${w}) Bien joué, le clown s’incline.`); return io.end(); }
    if (st.board.every(Boolean)) { await io.say(`${grid}\n\n🤝 Égalité ! Personne ne mérite le nez rouge.`); return io.end(); }
    st.turn = 1 - st.turn;
    await io.say(`${grid}\n\n👉 ${tag(s.players[st.turn])} (${MARKS[st.turn]}), à toi !`);
    await maybeAiTurn(s, io);
  },
  async text(s, c, io, idx) { if (/^[1-9]$/.test(c.text.trim())) { await this.play(s, io, idx, Number(c.text.trim())); return true; } return false; },
  cmds: { async case(s, c, io, args) { const i = indexOf(s, c); if (i >= 0) await morpion.play(s, io, i, Number(args[0])); } },
};
// Si c'est au tour du joueur IA, elle calcule et joue son coup après un court délai (pour le rythme).
async function maybeAiTurn(s, io) {
  const p = s.players[s.state.turn];
  if (!p?.isAI || s.phase === 'end') return;
  io.later(900, () => morpion.play(s, io, s.state.turn, ttAiMove(s.state.board, MARKS[s.state.turn])));
}

// ---------------------------------------------------------------- PUISSANCE 4
export const P4_ROWS = 6, P4_COLS = 7;
export const newGrid = () => Array.from({ length: P4_ROWS }, () => Array(P4_COLS).fill(0));
export function drop(grid, col, who) { for (let r = P4_ROWS - 1; r >= 0; r--) if (!grid[r][col]) { grid[r][col] = who; return r; } return -1; }
export function winnerP4(g) {
  const dirs = [[0, 1], [1, 0], [1, 1], [1, -1]];
  for (let r = 0; r < P4_ROWS; r++) for (let c = 0; c < P4_COLS; c++) {
    const v = g[r][c]; if (!v) continue;
    for (const [dr, dc] of dirs) {
      let k = 1;
      while (k < 4 && g[r + dr * k]?.[c + dc * k] === v) k++;
      if (k === 4) return v;
    }
  }
  return 0;
}
const DISC = ['⚪', '🔴', '🟡'];
export const renderP4 = (g) => ['1️⃣2️⃣3️⃣4️⃣5️⃣6️⃣7️⃣', ...g.map((row) => row.map((v) => DISC[v]).join(''))].join('\n');

// IA réelle pour Puissance 4 : minimax + élagage alpha-bêta (profondeur 4) sur une évaluation
// de toutes les fenêtres de 4 cases. Pas un coup au hasard, pas un appel à un modèle de langage
// (bien trop lent et peu fiable pour calculer un coup de jeu).
function p4Window(w, ai, opp) {
  const a = w.filter((v) => v === ai).length, o = w.filter((v) => v === opp).length, e = w.filter((v) => !v).length;
  if (a && o) return 0;
  if (a === 4) return 1e6; if (o === 4) return -1e6;
  if (a === 3 && e === 1) return 50; if (o === 3 && e === 1) return -60;
  if (a === 2 && e === 2) return 10; if (o === 2 && e === 2) return -8;
  return 0;
}
function p4Evaluate(g, ai, opp) {
  let score = 0;
  const cx = Math.floor(P4_COLS / 2);
  for (let r = 0; r < P4_ROWS; r++) if (g[r][cx] === ai) score += 6;
  for (let r = 0; r < P4_ROWS; r++) for (let c = 0; c <= P4_COLS - 4; c++) score += p4Window([g[r][c], g[r][c + 1], g[r][c + 2], g[r][c + 3]], ai, opp);
  for (let c = 0; c < P4_COLS; c++) for (let r = 0; r <= P4_ROWS - 4; r++) score += p4Window([g[r][c], g[r + 1][c], g[r + 2][c], g[r + 3][c]], ai, opp);
  for (let r = 0; r <= P4_ROWS - 4; r++) for (let c = 0; c <= P4_COLS - 4; c++) score += p4Window([g[r][c], g[r + 1][c + 1], g[r + 2][c + 2], g[r + 3][c + 3]], ai, opp);
  for (let r = 3; r < P4_ROWS; r++) for (let c = 0; c <= P4_COLS - 4; c++) score += p4Window([g[r][c], g[r - 1][c + 1], g[r - 2][c + 2], g[r - 3][c + 3]], ai, opp);
  return score;
}
const p4ValidCols = (g) => Array.from({ length: P4_COLS }, (_, c) => c).filter((c) => !g[0][c]);
function p4Minimax(g, depth, alpha, beta, maxing, ai, opp) {
  const w = winnerP4(g);
  if (w === ai) return { score: 1e6 + depth };
  if (w === opp) return { score: -1e6 - depth };
  const valid = p4ValidCols(g);
  if (!valid.length) return { score: 0 };
  if (depth === 0) return { score: p4Evaluate(g, ai, opp) };
  let best = { score: maxing ? -Infinity : Infinity, col: valid[0] };
  for (const c of valid) {
    const g2 = g.map((row) => row.slice());
    drop(g2, c, maxing ? ai : opp);
    const r = p4Minimax(g2, depth - 1, alpha, beta, !maxing, ai, opp);
    if (maxing ? r.score > best.score : r.score < best.score) best = { score: r.score, col: c };
    if (maxing) alpha = Math.max(alpha, r.score); else beta = Math.min(beta, r.score);
    if (alpha >= beta) break;
  }
  return best;
}
export function p4AiMove(grid, aiNum) {
  const opp = aiNum === 1 ? 2 : 1;
  return p4Minimax(grid, 4, -Infinity, Infinity, true, aiNum, opp).col + 1;
}

export const puissance4 = {
  id: 'puissance4', name: 'Puissance 4', emoji: '🔴', min: 1, max: 2, ai: true, aliases: ['p4', 'connect4'],
  blurb: 'Alignez 4 jetons avant l’autre. Jouable seul contre l’IA.',
  rules: 'À ton tour, envoie un chiffre de *1 à 7* (ou *.col 4*) pour lâcher un jeton dans la colonne. Quatre alignés = victoire. Ajoute *ia* en lançant la partie (*.puissance4 ia*) pour jouer seul contre le bot : vrai algorithme (minimax), pas un coup au hasard.',
  async start(s, io) {
    s.state = { grid: newGrid(), turn: 0 };
    await io.say(`🔴🟡 *PUISSANCE 4* : ${tag(s.players[0])} (🔴) contre ${tag(s.players[1])} (🟡)\n\n${renderP4(s.state.grid)}\n\n👉 ${tag(s.players[0])}, choisis une colonne (1-7).`);
    await maybeAiTurnP4(s, io);
  },
  async play(s, io, idx, n) {
    const st = s.state;
    if (idx !== st.turn) return io.say('🤡 Ce n’est pas ton tour.');
    if (!(n >= 1 && n <= 7)) return io.say('🕸️ Colonne de 1 à 7, mon grand.');
    if (drop(st.grid, n - 1, idx + 1) < 0) return io.say('🕸️ Cette colonne est pleine.');
    const g = renderP4(st.grid);
    if (winnerP4(st.grid)) { await io.say(`${g}\n\n🏆 *${tag(s.players[idx])} aligne 4 !* Applaudissements 👏`); return io.end(); }
    if (st.grid[0].every(Boolean)) { await io.say(`${g}\n\n🤝 Grille pleine : égalité.`); return io.end(); }
    st.turn = 1 - st.turn;
    await io.say(`${g}\n\n👉 ${tag(s.players[st.turn])} (${DISC[st.turn + 1]}), à toi !`);
    await maybeAiTurnP4(s, io);
  },
  async text(s, c, io, idx) { if (/^[1-7]$/.test(c.text.trim())) { await this.play(s, io, idx, Number(c.text.trim())); return true; } return false; },
  cmds: { async col(s, c, io, args) { const i = indexOf(s, c); if (i >= 0) await puissance4.play(s, io, i, Number(args[0])); } },
};
async function maybeAiTurnP4(s, io) {
  const p = s.players[s.state.turn];
  if (!p?.isAI || s.phase === 'end') return;
  io.later(900, () => puissance4.play(s, io, s.state.turn, p4AiMove(s.state.grid, s.state.turn + 1)));
}

// ---------------------------------------------------------------- MASTERMIND
export const PEGS = { r: '🔴', j: '🟡', v: '🟢', b: '🔵', m: '🟣', o: '🟠' };
export const feedback = (secret, guess) => {
  let exact = 0; const rs = [], rg = [];
  for (let i = 0; i < secret.length; i++) { if (secret[i] === guess[i]) exact++; else { rs.push(secret[i]); rg.push(guess[i]); } }
  let misplaced = 0;
  for (const g of rg) { const k = rs.indexOf(g); if (k >= 0) { misplaced++; rs.splice(k, 1); } }
  return { exact, misplaced };
};
export const mastermind = {
  id: 'mastermind', name: 'Mastermind', emoji: '🎯', min: 1, max: 8, aliases: [],
  blurb: 'Devinez le code secret de 4 couleurs en 10 essais (seul ou à plusieurs).',
  rules: 'Couleurs : 🔴r 🟡j 🟢v 🔵b 🟣m 🟠o. Envoie 4 lettres (ex : *rjvb*) ou *.essai rjvb*. ⚫ = bonne couleur bien placée, ⚪ = bonne couleur mal placée. 10 essais pour toute l’équipe.',
  async start(s, io) {
    const keys = Object.keys(PEGS);
    s.state = { secret: Array.from({ length: 4 }, () => pick(keys)), tries: [] };
    await io.say(`🎯 *MASTERMIND* — code secret de 4 couleurs, 10 essais.\n${Object.entries(PEGS).map(([k, e]) => `${e}=${k}`).join('  ')}\n\nEnvoie 4 lettres, par exemple *rjvb*.`);
  },
  async guess(s, io, who, str) {
    const st = s.state, g = str.toLowerCase().split('');
    if (g.length !== 4 || g.some((x) => !PEGS[x])) return io.say('🕸️ Il faut 4 lettres parmi r j v b m o.');
    const f = feedback(st.secret, g);
    st.tries.push({ g, f, by: who });
    const line = `${g.map((x) => PEGS[x]).join('')}  ${'⚫'.repeat(f.exact)}${'⚪'.repeat(f.misplaced)}${f.exact + f.misplaced === 0 ? '▫️' : ''}`;
    const hist = st.tries.map((t, i) => `${String(i + 1).padStart(2, '0')}. ${t.g.map((x) => PEGS[x]).join('')} ${'⚫'.repeat(t.f.exact)}${'⚪'.repeat(t.f.misplaced)}`).join('\n');
    if (f.exact === 4) { await io.say(`${hist}\n\n🏆 *${tag(who)} a craqué le code en ${st.tries.length} essai(s) !*`); return io.end(); }
    if (st.tries.length >= 10) { await io.say(`${hist}\n\n💥 Perdu ! Le code était ${st.secret.map((x) => PEGS[x]).join('')}`); return io.end(); }
    await io.say(`${line}\n(${st.tries.length}/10)`);
  },
  async text(s, c, io, idx) { if (/^[rjvbmo]{4}$/i.test(c.text.trim())) { await this.guess(s, io, s.players[idx], c.text.trim()); return true; } return false; },
  cmds: { async essai(s, c, io, args) { const i = indexOf(s, c); if (i >= 0) await mastermind.guess(s, io, s.players[i], (args[0] || '').trim()); } },
};

// ---------------------------------------------------------------- PENDU
export const WORDS = ['araignée', 'toile', 'clown', 'chapiteau', 'trapèze', 'jongleur', 'funambule', 'acrobate', 'ballon', 'perruque', 'confetti', 'trompette', 'éléphant', 'girafe', 'crocodile', 'kangourou', 'perroquet', 'hippopotame', 'dauphin', 'papillon', 'escargot', 'hérisson', 'chameau', 'pingouin', 'renard', 'baguette', 'croissant', 'fromage', 'chocolat', 'framboise', 'ananas', 'citrouille', 'champignon', 'spaghetti', 'sandwich', 'pizza', 'crêpe', 'cerise', 'volcan', 'montagne', 'rivière', 'cascade', 'désert', 'jungle', 'archipel', 'tempête', 'arc-en-ciel', 'étoile', 'planète', 'fusée', 'astronaute', 'télescope', 'galaxie', 'ordinateur', 'clavier', 'téléphone', 'écouteurs', 'imprimante', 'logiciel', 'internet', 'bibliothèque', 'parapluie', 'valise', 'lunettes', 'horloge', 'miroir', 'fauteuil', 'frigo', 'bouilloire', 'aspirateur', 'pompier', 'boulanger', 'médecin', 'professeur', 'astronaute', 'cuisinier', 'magicien', 'détective', 'pirate', 'chevalier', 'dragon', 'sorcière', 'fantôme', 'vampire', 'licorne', 'robot', 'super-héros', 'masque', 'cape', 'bouclier', 'aventure', 'mystère', 'trésor', 'labyrinthe', 'guitare', 'violon', 'piano', 'tambour', 'saxophone', 'football', 'tennis', 'natation', 'escalade', 'skateboard', 'randonnée', 'marathon', 'badminton', 'France', 'Canada', 'Maroc', 'Sénégal', 'Belgique', 'Japon', 'Brésil', 'Italie', 'Égypte', 'Islande'];
export const maskWord = (w, guessed) => [...w].map((ch) => (/[a-z]/i.test(noAccents(ch)) ? (guessed.has(noAccents(ch).toLowerCase()) ? ch.toUpperCase() : '＿') : ch)).join(' ');
const GALLOWS = ['', '▫️ la base est posée', '🪵 le poteau se dresse', '🪵🪵 la potence est là', '😬 la corde arrive', '😰 la tête est prise', '😱 le corps pend', '💀 perdu !'];
export const pendu = {
  id: 'pendu', name: 'Pendu', emoji: '🪢', min: 1, max: 10, aliases: [],
  blurb: 'Devinez le mot lettre par lettre (équipe ou solo).',
  rules: 'Envoie une *lettre* (ex : *e*) ou *.lettre e*. Pour tenter le mot entier : *.motpendu toile*. 7 erreurs maximum.',
  async start(s, io) {
    const w = pick(WORDS);
    s.state = { word: w, guessed: new Set(), wrong: new Set() };
    await io.say(`🪢 *PENDU* — ${w.length} lettres, 7 erreurs maximum.\n\n${maskWord(w, s.state.guessed)}\n\nEnvoie une lettre !`);
  },
  async letter(s, io, who, raw) {
    const st = s.state, l = noAccents(String(raw || '')).toLowerCase();
    if (!/^[a-z]$/.test(l)) return io.say('🕸️ Une seule lettre, de a à z.');
    if (st.guessed.has(l) || st.wrong.has(l)) return io.say(`🤡 « ${l.toUpperCase()} » a déjà été essayée.`);
    const present = [...noAccents(st.word).toLowerCase()].includes(l);
    (present ? st.guessed : st.wrong).add(l);
    const masked = maskWord(st.word, st.guessed);
    const done = ![...st.word].some((ch) => /[a-z]/i.test(noAccents(ch)) && !st.guessed.has(noAccents(ch).toLowerCase()));
    if (done) { await io.say(`🏆 *${masked}*\nBravo ${tag(who)}, mot trouvé !`); return io.end(); }
    if (st.wrong.size >= 7) { await io.say(`${GALLOWS[7]}\nLe mot était *${st.word.toUpperCase()}*. Le clown est pendu (de rire).`); return io.end(); }
    await io.say(`${present ? '✅' : '❌'} ${l.toUpperCase()}\n\n${masked}\n${GALLOWS[st.wrong.size] || ''}\n🚫 Ratées : ${[...st.wrong].join(' ').toUpperCase() || '—'} (${st.wrong.size}/7)`);
  },
  async word(s, io, who, raw) {
    const st = s.state;
    if (noAccents(String(raw).trim()).toLowerCase() === noAccents(st.word).toLowerCase()) { await io.say(`🏆 *${st.word.toUpperCase()}* ! ${tag(who)} a trouvé le mot d’un coup. Insolent.`); return io.end(); }
    st.wrong.add('#' + st.wrong.size);
    if (st.wrong.size >= 7) { await io.say(`${GALLOWS[7]}\nLe mot était *${st.word.toUpperCase()}*.`); return io.end(); }
    await io.say(`❌ Ce n’est pas « ${raw} ». Erreur ${st.wrong.size}/7.`);
  },
  async text(s, c, io, idx) { if (/^[a-zà-ÿ]$/i.test(c.text.trim())) { await this.letter(s, io, s.players[idx], c.text.trim()); return true; } return false; },
  cmds: {
    async lettre(s, c, io, args) { const i = indexOf(s, c); if (i >= 0) await pendu.letter(s, io, s.players[i], args[0]); },
    async motpendu(s, c, io, args) { const i = indexOf(s, c); if (i >= 0 && args.length) await pendu.word(s, io, s.players[i], args.join(' ')); },
  },
};
