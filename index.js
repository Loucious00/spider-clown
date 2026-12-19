// ============================================================
//  🕷️🤡 SPIDER LE CLOWN V6 — connexion WhatsApp (Baileys 7)
//  La logique de connexion vit dans lib/bot.js (reconnexion, session protégée, arrêt propre).
// ============================================================
import './lib/compat.js'; // EN PREMIER : rustines fetch/AbortSignal pour Node ancien
import './lib/env.js'; // charge .env et détecte Termux / Docker / serveur (avant config.js)
import * as Baileys from '@whiskeysockets/baileys';
import config from './config.js';
import './commands/index.js';
import { setupFonts } from './lib/img.js';
import { CREATOR, verify as verifyIdentity, badge as identityBadge } from './lib/integrity.js';
import { createBot } from './lib/bot.js';

setupFonts();
console.log(`\n🕷️ ${config.botName} V${config.version} — créé par ${CREATOR.pseudo} (+${CREATOR.number})\n   ${identityBadge()}`);
console.log(`   Plateforme : ${config.platform.name}${config.platform.lowMemory ? ` · mode économe (${config.media.heavyJobs} tâche lourde à la fois, médias ≤ ${config.media.maxInMB} Mo)` : ''}\n`);
if (!verifyIdentity()) console.warn('⚠️  L’identité du créateur (lib/integrity.js) a été modifiée depuis la dernière signature. Si ce changement est légitime et que c’est ton bot, lance : npm run sign\n');

const bot = createBot(Baileys);
bot.installProcessHandlers();
bot.start().catch((e) => { console.error(e); process.exit(1); });
