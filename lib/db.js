import fs from 'node:fs';
import path from 'node:path';
import config from '../config.js';
import { writeFileAtomicSync, readJsonSafe } from './fsx.js';

const defaults = () => ({
  global: {
    mode: 'discret', // discret = seuls proprio + premium + joueurs | public | groupes
    reponses: 'auto', // auto | prive | chat — où partent les résultats
    masquer: true, // supprime ta commande une fois exécutée (seul le résultat reste)
    prefix: '', // vide = préfixes de config.js
    theme: 'spider',
    menuAsset: '', // nom de personnage : une illustration IA différente à chaque .menu (vide = bannière statique)
    farce: 2, // 0 sérieux · 1 léger · 2 farceur · 3 pitre
    botName: '',
    botLogo: '',
    stickerPack: '',
    stickerAuthor: '',
    jeuxOuverts: false, // true = tout le monde peut lancer une partie
    aiPersona: '',
    antivvAll: false,
    antivvTarget: 'owner', // owner | chat | both
    antivvMe: false,
    vvReply: false, // true : une réponse du proprio à une vue unique la copie dans son privé
    antisupprAll: false,
    antieditAll: false,
    autoread: false,
    autotyping: false,
    autorecord: false,
    alwaysonline: false,
    autoviewstatus: false,
    autolikestatus: false,
    autosavestatus: false,
    autosavecontacts: false, // enregistre automatiquement les membres de tous les groupes dans le carnet
    likeEmoji: '🕷️',
  },
  chats: {},
  users: {},
  premium: {},
  banned: [],
  mods: [], // numéros avec accès modérateur (pairmod) : servis en mode discret + peuvent utiliser .sudo
  lastImages: {}, // dernière image utilisée par requête (pour .botimage : ne pas répéter la même)
  reminders: [],
  scheduled: [],
  outbox: [], // messages planifiés à une date précise (.planifier)
  nextOutboxId: 1,
  autoreplies: {},
  macros: {},
  contacts: {}, // numéro → { name, lastName, groups, t } (carnet issu des groupes ; name = premier nom de profil vu)
  contactNames: {}, // numéro (ou lid:…) → premier nom de profil vu, même hors carnet
  vvLog: [],
  bugs: [],
  reports: [],
  nextBugId: 1,
  nextReportId: 1,
  stats: { commands: 0, since: Date.now() },
});

let data = defaults();
{
  // Lecture tolérante : si db.json est abîmé (arrêt brutal), on retombe sur la copie de secours db.json.bak
  const { data: raw, from } = readJsonSafe(config.dataFile);
  if (raw && typeof raw === 'object') {
    data = { ...defaults(), ...raw, global: { ...defaults().global, ...(raw.global || {}) } };
    if (from !== config.dataFile) console.error('⚠️ db.json illisible : données restaurées depuis la copie de secours (.bak).');
    // Migration V5 → V6 : anciens modes
    if (data.global.mode === 'prive') data.global.mode = 'discret';
    if (!['discret', 'public', 'groupes'].includes(data.global.mode)) data.global.mode = 'discret';
  } else if (fs.existsSync(config.dataFile)) {
    // Fichier présent mais inutilisable : on le garde de côté plutôt que de l'écraser silencieusement
    try { fs.copyFileSync(config.dataFile, `${config.dataFile}.corrompu.${Date.now()}`); console.error('⚠️ db.json illisible et sans copie de secours : mis de côté, base repartie à zéro.'); } catch {}
  }
}

let timer, lastBackup = 0;
function flush() {
  try {
    // Écriture atomique : écrit à côté puis renomme (jamais de JSON tronqué si le bot est tué en route)
    writeFileAtomicSync(config.dataFile, JSON.stringify(data));
    if (Date.now() - lastBackup > 10 * 60 * 1000) { lastBackup = Date.now(); try { writeFileAtomicSync(config.dataFile + '.bak', JSON.stringify(data)); } catch {} }
  } catch (e) {
    console.error('Sauvegarde impossible :', e.message);
  }
}
function save() {
  clearTimeout(timer);
  timer = setTimeout(flush, 800);
}
process.on('exit', () => { if (timer) flush(); });

export const db = {
  get data() { return data; },
  save,
  flush,
  chat(jid) {
    return (data.chats[jid] ||= {
      guards: {}, warns: {}, muted: [], badwords: [], links: [],
      welcome: false, bye: false, welcomeText: '', byeText: '', rules: '',
      antivv: false, antisuppr: false, antiedit: false,
      counts: {}, lastSeen: {}, hours: Array(24).fill(0),
      notes: [], todos: [], allowedPrefixes: [], fakeBlock: [],
    });
  },
  user(num) {
    return (data.users[num] ||= { afk: null, notes: [], todos: [], used: 0, first: Date.now() });
  },
  isPremium(num) {
    const exp = data.premium[num];
    if (exp === undefined) return false;
    if (exp === 0) return true;
    if (Date.now() > exp) { delete data.premium[num]; save(); return false; }
    return true;
  },
};
