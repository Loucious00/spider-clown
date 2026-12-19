// ============================================================
//  Thème : Spider-Man version clown farceur
//  Tout le "look" du bot passe par ici : emojis, cadres, ton des réponses.
// ============================================================
import { db } from './db.js';
import config from '../config.js';

export const pick = (a) => a[Math.floor(Math.random() * a.length)];

// Cadres de texte (bord gauche seulement : jamais de décalage sur mobile)
export const FRAMES = {
  neon: { top: '╭━━━', side: '┃', mid: '┣', bot: '╰━━━', rule: '━' },
  round: { top: '╭──────', side: '│', mid: '├', bot: '╰──────', rule: '─' },
  heavy: { top: '┏━━━━━━', side: '┃', mid: '┣', bot: '┗━━━━━━', rule: '━' },
  double: { top: '╔══════', side: '║', mid: '╠', bot: '╚══════', rule: '═' },
};

// Thèmes : emojis choisis pour rester lisibles et cohérents
export const THEMES = {
  spider: { name: 'Spider Classique', logo: '🕷️', duo: '🕷️🤡', web: '🕸️', spark: '✨', frame: 'neon', colors: { a: '#e23636', b: '#1b2a6b', c: '#ffd23f' }, hello: 'La toile est tendue, le chapiteau est ouvert.' },
  clown: { name: 'Cirque en Folie', logo: '🤡', duo: '🤡🎪', web: '🎈', spark: '🎉', frame: 'heavy', colors: { a: '#ff3b3b', b: '#ffffff', c: '#ffd23f' }, hello: 'Entrez, entrez ! Le spectacle a (presque) commencé.' },
  venom: { name: 'Venom Nocturne', logo: '🖤', duo: '🖤🕷️', web: '🕸️', spark: '💚', frame: 'double', colors: { a: '#3ddc84', b: '#0b0f0c', c: '#ffffff' }, hello: 'Nous sommes dans la toile. Nous nous ennuyons.' },
  neon: { name: 'Néon Spider-Verse', logo: '⚡', duo: '⚡🕷️', web: '🕸️', spark: '💜', frame: 'round', colors: { a: '#ff2bd6', b: '#0a0620', c: '#20e3ff' }, hello: 'Un saut de foi, deux gags, zéro stress.' },
  carnaval: { name: 'Carnaval Masqué', logo: '🎭', duo: '🎭🕷️', web: '🎈', spark: '🎊', frame: 'heavy', colors: { a: '#9d4edd', b: '#240046', c: '#ffb703' }, hello: 'Masques sur le nez, confettis dans les poches.' },
  sournois: { name: 'Sournois Nonchalant', logo: '😏', duo: '😏🕷️', web: '🕸️', spark: '😈', frame: 'heavy', art: 'venom', colors: { a: '#b517ff', b: '#0d0d12', c: '#ffd23f' }, hello: 'Je regardais. Fais comme si je n’étais pas là. Ça ne changera rien.' },
  nuit: { name: 'Nuit Discrète', logo: '🌙', duo: '🌙🕷️', web: '🕸️', spark: '⭐', frame: 'round', colors: { a: '#c9d6df', b: '#0d1b2a', c: '#52616b' }, hello: 'Chut. Le bot veille sans faire de bruit.' },
};

export const themeId = () => (THEMES[db.data.global.theme] ? db.data.global.theme : 'spider');
export const theme = () => THEMES[themeId()];
export const frame = () => FRAMES[theme().frame];
export const level = () => Math.min(3, Math.max(0, Number(db.data.global.farce ?? 2)));

export const T = {
  get name() { return db.data.global.botName || config.botName; },
  get logo() { return db.data.global.botLogo || theme().logo; },
  get duo() { return db.data.global.botLogo ? db.data.global.botLogo + '🤡' : theme().duo; },
  get web() { return theme().web; },
  get spark() { return theme().spark; },
  get hello() { return theme().hello; },
  get line() { return frame().rule.repeat(18); },
};

// ---------- Typographie : titres en gras sans-serif Unicode ----------
const cp = (n) => String.fromCodePoint(n);
export function bold(text) {
  return [...String(text).normalize('NFD')].map((ch) => {
    if (ch >= 'A' && ch <= 'Z') return cp(0x1d5d4 + ch.charCodeAt(0) - 65);
    if (ch >= 'a' && ch <= 'z') return cp(0x1d5ee + ch.charCodeAt(0) - 97);
    if (ch >= '0' && ch <= '9') return cp(0x1d7ec + ch.charCodeAt(0) - 48);
    return ch;
  }).join('').normalize('NFC');
}

const SC = pairsOf('abcdefghijklmnopqrstuvwxyz', 'ᴀʙᴄᴅᴇꜰɢʜɪᴊᴋʟᴍɴᴏᴘǫʀsᴛᴜᴠᴡxʏᴢ');
function pairsOf(a, b) { return Object.fromEntries([...a].map((ch, i) => [ch, [...b][i]])); }
// Petites capitales (comme dans les menus de style « Phoenix ») : ᴘɪɴɢ, ᴍᴇɴᴜ…
export const caps = (text) => [...String(text).normalize('NFD')].map((ch) => SC[ch.toLowerCase()] || ch).join('').normalize('NFC');

// ---------- Ton des réponses (selon le niveau de farce 0-3) ----------
const tone = (neutral, funny, crazy = funny) => { const l = level(); return '> ' + pick(l <= 1 ? neutral : l === 2 ? funny : crazy); };

export const ok = () => tone(
  ['✅ Fait.', '✅ C’est bon.', '✅ Terminé.'],
  [
    '✅ Fait. C’était tellement simple que j’ai failli m’endormir 😏',
    '✅ Voilà. Pas de merci, j’ai l’habitude 🕷️',
    '✅ Réglé. Tu vois, quand je veux… 😌',
    '✅ C’est fait. J’ai à peine levé un doigt, hein 🥱',
    '✅ Bouclé. Dis donc, tu me fais bosser, toi 😮‍💨',
    '✅ Fait. Sans effort et sans témoin 🕶️',
  ],
  [
    '✅ Fait. Un gamin de cinq ans l’aurait fait… en plus lent 😏',
    '✅ Terminé. Tu peux applaudir, ou juste me regarder avec admiration 👏',
    '✅ Et voilà. Moi je mérite une sieste, toi un tutoriel 🥱',
    '✅ Réglé. Franchement, c’était même pas drôle tellement c’était facile 😎',
    '✅ Done. Garde ta reconnaissance, je prends des cacahuètes 🥜',
  ],
);

export const err = () => tone(
  ['⚠️ Erreur, réessaie.', '⚠️ Ça n’a pas marché.'],
  [
    '⚠️ Raté. J’aimerais dire que c’est pas ma faute, mais bon… 🤷',
    '⚠️ Ça a planté. Je fais comme si c’était prévu 😌',
    '⚠️ Aïe. La toile a craqué, on n’en parle plus 🕸️',
    '⚠️ Erreur. Respire, on va dire que c’est le réseau 😏',
  ],
  [
    '⚠️ Bravo, ça a cassé. Je suis presque impressionné 👏😏',
    '⚠️ Ça a foiré. Devine qui est fautif (indice : pas moi) 🕷️',
    '⚠️ Erreur. Je te regarde sans rien dire, c’est pire 👀',
  ],
);

export const wait = () => tone(
  ['⏳ En cours…'],
  ['⏳ Deux secondes, je fais semblant de réfléchir 😏', '⏳ Je m’en occupe… à mon rythme 🥱', '⏳ Patience, les bonnes toiles prennent du temps 🕸️'],
  ['⏳ Tu peux attendre, je suis en train de faire semblant de travailler 😎', '⏳ J’arrive. Peut-être. Un jour 🐌'],
);

export const gag = () => pick([
  'Je ne suis pas paresseux, je suis en mode économie d’énergie.',
  'Mon sens d’araignée dit que tu vas encore me demander un truc.',
  'Je te regarde taper depuis tout à l’heure. Continue, c’est mignon.',
  'Je sais ce que tu as fait. Enfin, surtout ce que tu as écrit.',
  'Les héros sauvent le monde. Moi je réponds à tes messages. Chacun son combat.',
  'Je suis toujours là, dans l’ombre, à juger tes fautes de frappe.',
  'Tranquille. Je ne bouge pas, je laisse la toile travailler.',
  'Si tu veux du sérieux, il y a le niveau 0. Mais ce serait dommage.',
]);

export const MSG = {
  get owner() { return tone(['🔒 Réservé au propriétaire du bot.'], ['🔒 Réservé au proprio. Toi ? Non. Pas aujourd’hui 😏'], ['🔒 Réservé au proprio. Tu as vraiment cru que ça passerait ? 😂']); },
  get premium() { return tone(['👑 Commande premium.'], ['👑 Premium. Va demander gentiment au proprio, avec un peu de flatterie 🎟️']); },
  get mod() { return tone(['🔧 Réservé aux modérateurs du bot.'], ['🔧 Réservé aux modérateurs. Un jour peut-être, si tu es sage 🛠️']); },
  get group() { return tone(['🕸️ Disponible uniquement en groupe.'], ['🕸️ Ça ne marche qu’en groupe. Lire avant de taper, ça aide 😌']); },
  get admin() { return tone(['🛡️ Réservé aux admins du groupe.'], ['🛡️ Réservé aux admins. Toi, tu regardes 👀']); },
  get botAdmin() { return tone(['🕸️ Je dois être admin du groupe.'], ['🕸️ Je ne suis pas admin ici. Nomme-moi, sinon je regarde sans rien faire 🥱']); },
  get media() { return tone(['🖼️ Envoie ou réponds à une image.'], ['🖼️ Il me faut une image. Je ne lis pas encore dans les pensées 😏']); },
  get args() { return tone(['❓ Il manque un paramètre. Tape *.aide <commande>*.'], ['🤡 Il manque un truc. Tape *.aide <commande>*, je ne vais pas deviner à ta place 🥱']); },
};
