// ============================================================
//  🕷️🤡 SPIDER LE CLOWN V6 — configuration
// ============================================================
import path from 'node:path';
import { isTermux, lowMemory, tune, platformName } from './lib/env.js';

const env = process.env;
const list = (s) => String(s || '').split(',').map((x) => x.trim()).filter(Boolean);

// L'identité du créateur (crédit + signature d'intégrité) vit dans lib/integrity.js,
// pas ici : ce fichier-ci est celui que chaque déploiement personnalise librement
// (numéros, chemins, clés d'IA…). Ne modifie lib/integrity.js que si c'est TON
// bot et que tu changes légitimement d'identité (puis lance : npm run sign).
export default {
  botName: 'Spider le Clown',
  version: '15.0.0',
  prefixes: ['.', '!', '/'],

  // Numéros propriétaires (format international, sans + ni espaces).
  // Ce sont les SEULS qui voient les réponses du bot en mode discret, et les seuls
  // à pouvoir accorder le premium (.ajouterpremium) : c'est entièrement ta décision,
  // visible ici, pas un accès caché ailleurs dans le code.
  owners: env.OWNERS ? list(env.OWNERS) : ['22872882664'],

  // Connexion par code de jumelage : mets ton numéro (ex: '33600000000'). Vide = QR code.
  pairingNumber: env.PAIRING_NUMBER || '',

  sessionDir: env.SESSION_DIR || './session',
  dataFile: env.DATA_FILE || './data/db.json',
  // Journaux (logs/bot.log, logs/baileys.log) et magasin des messages envoyés (retries WhatsApp)
  logDir: env.LOG_DIR || path.join(path.dirname(env.SESSION_DIR || './session'), 'logs'),
  msgStoreFile: env.MSGSTORE_FILE || path.join(path.dirname(env.DATA_FILE || './data/db.json'), 'msgstore.json'),

  // Plateforme détectée (Termux / Docker / serveur) et réglages « prudents » associés.
  // Tout se règle aussi par variables d'environnement (voir .env.example).
  platform: { name: platformName, termux: isTermux, lowMemory },
  media: { ...tune },
  rssLimitMB: tune.rssLimitMB,
  // Messages plus vieux que ça (en secondes) ne déclenchent plus de commandes : évite de
  // rejouer en rafale, après une coupure, tout ce qui a été tapé pendant que le bot était éteint.
  staleSec: Number(env.STALE_SEC || 120),
  // sharp / wa-sticker-formatter ne se chargent pas sur Termux : le moteur ffmpeg les remplace.
  // 'auto' = ffmpeg si disponible, sinon wa-sticker-formatter ; 'ffmpeg' ou 'wa' pour forcer.
  stickerEngine: env.STICKER_ENGINE || 'auto',
  // WhatsApp a relevé la limite d'un groupe à 1 500 membres (novembre 2026)
  groupMax: 1500,
  // Messages planifiés (.planifier) — équivalent des « messages programmés » de WhatsApp (10 min – 14 j)
  schedule: { minSec: Number(env.SCHEDULE_MIN_SEC || 60), maxDays: Number(env.SCHEDULE_MAX_DAYS || 14), maxPerChat: 20 },

  // Protections de groupe
  warnLimit: 3,
  // Signalements : au-delà de ce nombre contre la même personne dans le même groupe en 24h,
  // le bot la musèle automatiquement (si admin) et prévient les admins.
  reportLimit: 3,
  reportWindowHours: 24,
  spamLimit: { messages: 6, seconds: 8 },
  floodRepeat: 4,

  timezone: 'Europe/Paris',
  toxicWords: ['connard', 'connasse', 'salope', 'pute', 'enculé', 'encule', 'fdp', 'ntm', 'batard', 'bâtard', 'pd', 'tg'],
  maxMediaSeconds: 600,

  // Stickers : pack et auteur par défaut (modifiables avec .stickerowner)
  sticker: { pack: 'Spider le Clown', author: '🕷️🤡' },

  // Téléchargeurs (nécessitent yt-dlp et ffmpeg installés)
  ytdlpPath: env.YTDLP_PATH || 'yt-dlp',
  maxDownloadMB: Number(env.MAX_DOWNLOAD_MB || (lowMemory ? 48 : 95)),
  downloadTimeoutSec: 240,

  // Intelligence artificielle : sans clé, le bot utilise Pollinations (gratuit).
  // Avec une clé, il l'utilise en priorité (ordre : Anthropic, OpenAI-compatible, Gemini).
  ai: {
    anthropicKey: env.ANTHROPIC_API_KEY || '',
    anthropicModel: env.ANTHROPIC_MODEL || 'claude-haiku-5-5',
    openaiKey: env.OPENAI_API_KEY || '',
    openaiBase: env.OPENAI_BASE_URL || 'https://api.openai.com/v1',
    openaiModel: env.OPENAI_MODEL || 'gpt-4o-mini',
    geminiKey: env.GEMINI_API_KEY || '',
    geminiModel: env.GEMINI_MODEL || 'gemini-2.0-flash',
    timeoutSec: 40,
    memoryTurns: 8,
  },
};
