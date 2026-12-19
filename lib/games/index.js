import { morpion, puissance4, mastermind, pendu } from './simple.js';
import { blackjack, uno } from './cartes.js';
import { yams } from './yams.js';
import { undercover } from './undercover.js';
import { loupgarou } from './loupgarou.js';
import { navale, quiz, memory, jeu2048, demineur, anagramme, plusoumoins } from './extra.js';
import { FUN_GAMES } from './fun.js';
import { wcg, motchrono } from './mots.js';

export const GAMES = [loupgarou, undercover, uno, yams, puissance4, morpion, mastermind, pendu, blackjack, navale, quiz, memory, jeu2048, demineur, anagramme, plusoumoins, ...FUN_GAMES, wcg, motchrono];
export const byId = (id) => GAMES.find((g) => g.id === id || (g.aliases || []).includes(String(id).toLowerCase()));
export * from './engine.js';
