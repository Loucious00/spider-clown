import crypto from 'node:crypto';
import { cmd } from '../lib/core.js';
import { noAccents, pick, rand, escapeXml } from '../lib/helpers.js';
import { MSG } from '../lib/theme.js';
import { card } from '../lib/ui.js';

const X = (name, o) => cmd({ cat: 'outils', ...o, name });
const input = (c) => c.text || c.quotedText || '';
const tool = (name, desc, fn, sub = 'Texte', extra = {}) => X(name, { sub, desc, usage: extra.usage || 'texte (ou réponse)', aliases: extra.aliases || [], premium: !!extra.premium, run: (c) => { const t = input(c); if (!t) return c.reply(MSG.args); let r; try { r = fn(t, c); } catch (e) { r = '🕸️ Entrée invalide : ' + e.message; } return c.reply(String(r)); } });

// ---------- Polices Unicode (réécrire son texte en style) ----------
const UP = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ', LO = 'abcdefghijklmnopqrstuvwxyz', DG = '0123456789', cp = (n) => String.fromCodePoint(n);
function font(upStart, loStart, dgStart, holes = {}) {
  const m = {};
  [...UP].forEach((ch, i) => (m[ch] = holes[ch] || (upStart ? cp(upStart + i) : ch)));
  [...LO].forEach((ch, i) => (m[ch] = holes[ch] || (loStart ? cp(loStart + i) : ch)));
  [...DG].forEach((ch, i) => (m[ch] = dgStart ? cp(dgStart + i) : ch));
  return m;
}
const pairs = (a, b) => Object.fromEntries([...a].map((ch, i) => [ch, [...b][i]]));
const FONTS = {
  gras: font(0x1d400, 0x1d41a, 0x1d7ce), italique: font(0x1d434, 0x1d44e, 0, { h: '\u210e' }), grasitalique: font(0x1d468, 0x1d482, 0x1d7ce),
  script: font(0x1d49c, 0x1d4b6, 0, { B: '\u212c', E: '\u2130', F: '\u2131', H: '\u210b', I: '\u2110', L: '\u2112', M: '\u2133', R: '\u211b', e: '\u212f', g: '\u210a', o: '\u2134' }),
  gothique: font(0x1d504, 0x1d51e, 0, { C: '\u212d', H: '\u210c', I: '\u2111', R: '\u211c', Z: '\u2128' }),
  doublebarre: font(0x1d538, 0x1d552, 0x1d7d8, { C: '\u2102', H: '\u210d', N: '\u2115', P: '\u2119', Q: '\u211a', R: '\u211d', Z: '\u2124' }),
  sans: font(0x1d5a0, 0x1d5ba, 0x1d7e2), sansgras: font(0x1d5d4, 0x1d5ee, 0x1d7ec), machine: font(0x1d670, 0x1d68a, 0x1d7f6),
  rond: { ...font(0x24b6, 0x24d0, 0), ...Object.fromEntries([...'123456789'].map((d, i) => [d, cp(0x2460 + i)])), 0: '\u24ea' },
  carre: font(0x1f130, 0x1f130, 0), largeur: { ...font(0xff21, 0xff41, 0xff10), ' ': '\u3000' },
  petitescaps: pairs(LO, 'ᴀʙᴄᴅᴇꜰɢʜɪᴊᴋʟᴍɴᴏᴘǫʀsᴛᴜᴠᴡxʏᴢ'), exposant: pairs(LO + DG, 'ᵃᵇᶜᵈᵉᶠᵍʰⁱʲᵏˡᵐⁿᵒᵖqʳˢᵗᵘᵛʷˣʸᶻ⁰¹²³⁴⁵⁶⁷⁸⁹'),
  renverse: pairs('abcdefghijklmnopqrstuvwxyz.,!?', 'ɐqɔpǝɟƃɥᴉɾʞlɯuodbɹsʇnʌʍxʎz˙\'¡¿'),
};
for (const k of ['carre']) for (const [i, ch] of [...LO].entries()) FONTS[k][ch] = FONTS[k][UP[i]];
const apply = (t, m) => [...t].map((ch) => m[ch] ?? ch).join('');
X('police', { sub: 'Polices', aliases: ['font', 'style'], desc: 'Réécrit ton texte dans une police fantaisie (sans nom : liste)', usage: 'nom texte', run: (c) => {
  const name = (c.args[0] || '').toLowerCase();
  if (!FONTS[name]) return c.reply(card('🔤', 'Polices', Object.keys(FONTS).map((k) => `▸ ${k} : ${apply('Spider', FONTS[k])}`), 'Ex : .police gras Salut'));
  const t = c.args.slice(1).join(' ') || c.quotedText; if (!t) return c.reply(MSG.args);
  c.reply(name === 'renverse' ? [...t.toLowerCase()].reverse().map((ch) => FONTS.renverse[ch] ?? ch).join('') : apply(t, FONTS[name]));
} });
X('toutespolices', { sub: 'Polices', aliases: ['polices'], desc: 'Affiche ton texte dans toutes les polices', usage: 'texte', run: (c) => { const t = input(c); if (!t) return c.reply(MSG.args); c.reply(Object.entries(FONTS).filter(([k]) => k !== 'renverse').map(([k, m]) => `*${k}* : ${apply(t, m)}`).join('\n')); } });

// ---------- Texte ----------
tool('majuscule', 'EN MAJUSCULES', (t) => t.toUpperCase(), 'Texte', { aliases: ['upper'] });
tool('minuscule', 'en minuscules', (t) => t.toLowerCase(), 'Texte', { aliases: ['lower'] });
tool('titre', 'Chaque Mot En Majuscule', (t) => t.toLowerCase().replace(/(^|\s)\S/g, (m) => m.toUpperCase()));
tool('inverser', 'Inverse les caractères', (t) => [...t].reverse().join(''), 'Texte', { aliases: ['reverse'] });
tool('moqueur', 'Ton moqueur (sPoNgEbOb)', (t) => [...t.toLowerCase()].map((ch, i) => (i % 2 ? ch.toUpperCase() : ch)).join(''));
tool('zalgo', 'Texte glitché', (t) => [...t].map((ch) => ch + Array.from({ length: rand(3, 8) }, () => cp(rand(0x300, 0x36f))).join('')).join(''));
tool('leet', 'Écriture l33t', (t) => t.replace(/[aeolst]/gi, (m) => ({ a: '4', e: '3', o: '0', l: '1', s: '5', t: '7' })[m.toLowerCase()]));
tool('cadre', 'Met le texte dans un cadre', (t) => { const l = t.split('\n'), w = Math.max(...l.map((x) => x.length)); return ['┌' + '─'.repeat(w + 2) + '┐', ...l.map((x) => '│ ' + x.padEnd(w) + ' │'), '└' + '─'.repeat(w + 2) + '┘'].join('\n'); });
tool('sansaccents', 'Retire les accents', noAccents);
tool('slug', 'Transforme en slug d’URL', (t) => noAccents(t).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, ''));
tool('compter', 'Caractères, mots, lignes, temps de lecture', (t) => { const w = t.trim().split(/\s+/).filter(Boolean).length; return `📏 ${[...t].length} caractères · ${w} mots · ${t.split('\n').length} lignes · ~${Math.max(1, Math.round(w / 200))} min de lecture`; });
X('repeter', { sub: 'Texte', desc: 'Répète un texte N fois (max 50)', usage: 'N texte', run: (c) => { const n = Math.min(parseInt(c.args[0], 10), 50), t = c.args.slice(1).join(' '); if (!n || !t) return c.reply(MSG.args); c.reply(Array(n).fill(t).join(' ')); } });
X('remplacer', { sub: 'Texte', desc: 'Remplace dans un texte', usage: 'ancien|nouveau|texte', run: (c) => { const [a, b, ...t] = c.text.split('|'); if (a === undefined || b === undefined || !t.length) return c.reply('🤡 Format : *.remplacer ancien|nouveau|texte*'); c.reply(t.join('|').split(a).join(b)); } });
X('extraire', { sub: 'Texte', desc: 'Extrait liens, mails, nombres, hashtags ou numéros d’un texte', usage: 'liens|mails|nombres|hashtags|tel texte', run: (c) => {
  const R = { liens: /https?:\/\/[^\s]+/g, mails: /[\w.+-]+@[\w-]+\.[\w.-]+/g, nombres: /-?\d+(?:[.,]\d+)?/g, hashtags: /#[\p{L}\p{N}_]+/gu, tel: /\+?\d[\d\s.-]{7,}\d/g }, k = (c.args[0] || '').toLowerCase(), t = c.args.slice(1).join(' ') || c.quotedText;
  if (!R[k] || !t) return c.reply('🤡 Format : *.extraire liens* (en répondant à un message) ou *.extraire mails texte…*');
  c.reply((t.match(R[k]) || []).join('\n') || 'Rien trouvé.');
} });
X('lorem', { sub: 'Texte', desc: 'Génère du faux texte', usage: '[mots]', run: (c) => { const w = 'lorem ipsum dolor sit amet consectetur adipiscing elit sed do eiusmod tempor incididunt ut labore et dolore magna aliqua'.split(' '); c.reply(Array.from({ length: Math.min(parseInt(c.args[0], 10) || 30, 300) }, () => pick(w)).join(' ')); } });

// ---------- Encodages ----------
tool('base64', 'Encode en Base64', (t) => Buffer.from(t).toString('base64'), 'Encodages', { aliases: ['b64'] });
tool('unbase64', 'Décode du Base64', (t) => Buffer.from(t, 'base64').toString('utf8'), 'Encodages', { aliases: ['ub64'] });
tool('binaire', 'Texte → binaire', (t) => [...Buffer.from(t)].map((b) => b.toString(2).padStart(8, '0')).join(' '), 'Encodages');
tool('unbinaire', 'Binaire → texte', (t) => Buffer.from(t.replace(/[^01]/g, '').match(/.{8}/g).map((b) => parseInt(b, 2))).toString('utf8'), 'Encodages');
tool('hex', 'Texte → hexadécimal', (t) => Buffer.from(t).toString('hex'), 'Encodages');
tool('unhex', 'Hexadécimal → texte', (t) => Buffer.from(t.replace(/\s/g, ''), 'hex').toString('utf8'), 'Encodages');
tool('urlencode', 'Encode pour une URL', encodeURIComponent, 'Encodages');
tool('urldecode', 'Décode une URL', decodeURIComponent, 'Encodages');
tool('jsonbeau', 'Met en forme un JSON', (t) => JSON.stringify(JSON.parse(t), null, 2), 'Encodages');
tool('jwt', 'Lit le contenu d’un JWT (sans vérifier la signature)', (t) => t.split('.').slice(0, 2).map((p) => JSON.stringify(JSON.parse(Buffer.from(p, 'base64url').toString()), null, 2)).join('\n\n'), 'Encodages');
const MORSE = { a: '.-', b: '-...', c: '-.-.', d: '-..', e: '.', f: '..-.', g: '--.', h: '....', i: '..', j: '.---', k: '-.-', l: '.-..', m: '--', n: '-.', o: '---', p: '.--.', q: '--.-', r: '.-.', s: '...', t: '-', u: '..-', v: '...-', w: '.--', x: '-..-', y: '-.--', z: '--..', 0: '-----', 1: '.----', 2: '..---', 3: '...--', 4: '....-', 5: '.....', 6: '-....', 7: '--...', 8: '---..', 9: '----.' };
const UNMORSE = Object.fromEntries(Object.entries(MORSE).map(([k, v]) => [v, k]));
tool('morse', 'Texte → morse', (t) => noAccents(t).toLowerCase().split('').map((ch) => (ch === ' ' ? '/' : MORSE[ch] || '')).filter(Boolean).join(' '), 'Encodages');
tool('unmorse', 'Morse → texte', (t) => t.trim().split(/\s+/).map((m) => (m === '/' ? ' ' : UNMORSE[m] || '?')).join(''), 'Encodages');
tool('cesar', 'Chiffre de César (décalage 1-25, défaut 13) : « .cesar 5 texte »', (t, c) => { const n = /^\d+$/.test(c.args[0] || '') && c.args.length > 1 ? Number(c.args[0]) % 26 : 13, s = /^\d+$/.test(c.args[0] || '') && c.args.length > 1 ? c.args.slice(1).join(' ') : t; return s.replace(/[a-z]/gi, (ch) => { const b = ch <= 'Z' ? 65 : 97; return String.fromCharCode(((ch.charCodeAt(0) - b + n) % 26) + b); }); }, 'Encodages');
X('hash', { sub: 'Sécurité', desc: 'Empreinte d’un texte (md5, sha1, sha256, sha512…)', usage: 'algo texte', run: (c) => {
  const a = (c.args[0] || '').toLowerCase(), ok = ['md5', 'sha1', 'sha256', 'sha384', 'sha512'].includes(a), t = c.args.slice(1).join(' ') || c.quotedText;
  if (!ok || !t) return c.reply('🤡 Format : *.hash sha256 texte* (md5, sha1, sha256, sha384, sha512)'); c.reply(crypto.createHash(a).update(t).digest('hex'));
} });

// ---------- Sécurité ----------
const SET = 'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789!@#$%^&*()-_=+[]{};:,.?';
const gen = (len, chars) => Array.from({ length: len }, () => chars[crypto.randomInt(chars.length)]).join('');
X('mdp', { sub: 'Sécurité', aliases: ['motdepasse', 'password'], desc: 'Mot de passe aléatoire solide (6-128 caractères)', usage: '[longueur]', run: (c) => c.reply('🔐 `' + gen(Math.min(Math.max(parseInt(c.args[0], 10) || 18, 6), 128), SET) + '`') });
X('codepin', { sub: 'Sécurité', desc: 'Code PIN aléatoire', usage: '[chiffres]', run: (c) => c.reply('🔢 ' + gen(Math.min(Math.max(parseInt(c.args[0], 10) || 6, 3), 16), '0123456789')) });
X('phrasepasse', { sub: 'Sécurité', desc: 'Phrase de passe de 5 mots facile à retenir', run: (c) => { const w = 'toile araignee clown nuit toit ville masque rouge bleu vitesse ruelle ombre fil soie pluie metro lune ecran cafe rire saut mur cible sirene hero cirque piste trapeze confetti ballon'.split(' '); c.reply('🔐 ' + Array.from({ length: 5 }, () => w[crypto.randomInt(w.length)]).join('-') + '-' + crypto.randomInt(10, 99)); } });
X('uuid', { sub: 'Sécurité', desc: 'Identifiant UUID v4', run: (c) => c.reply(crypto.randomUUID()) });
X('forcemdp', { sub: 'Sécurité', desc: 'Évalue la solidité d’un mot de passe (ne donne jamais un vrai !)', usage: 'motdepasse', run: (c) => {
  const p = c.text; if (!p) return c.reply(MSG.args);
  let pool = 0; if (/[a-z]/.test(p)) pool += 26; if (/[A-Z]/.test(p)) pool += 26; if (/\d/.test(p)) pool += 10; if (/[^\w]/.test(p)) pool += 33;
  const bits = Math.round(p.length * Math.log2(pool || 1)); c.reply(`🔐 Entropie ≈ *${bits} bits* → ${bits < 40 ? '❌ faible' : bits < 60 ? '⚠️ moyen' : bits < 80 ? '✅ bon' : '💪 excellent'}`);
} });
