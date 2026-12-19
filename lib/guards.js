import config from '../config.js';

// Chaque garde : [description, test(info, ctx, state) => boolean]
const URL_RE = /(https?:\/\/|www\.)[^\s]+/i;
const state = { spam: new Map(), flood: new Map() };

const domain = (re) => (i) => re.test(i.text || '');
const type = (...t) => (i) => t.includes(i.type);

export const GUARDS = {
  antilink: ['Supprime tous les liens', (i, c) => URL_RE.test(i.text) && !(c.chat.links || []).some((d) => i.text.toLowerCase().includes(d))],
  antilinkwa: ['Supprime les liens de groupes et chaînes WhatsApp', domain(/(chat\.whatsapp\.com|whatsapp\.com\/channel)/i)],
  antitelegram: ['Supprime les liens Telegram', domain(/(t\.me\/|telegram\.me\/)/i)],
  antiyoutube: ['Supprime les liens YouTube', domain(/(youtube\.com|youtu\.be)/i)],
  antiinstagram: ['Supprime les liens Instagram', domain(/instagram\.com/i)],
  antitiktok: ['Supprime les liens TikTok', domain(/tiktok\.com/i)],
  antifacebook: ['Supprime les liens Facebook', domain(/(facebook\.com|fb\.watch|fb\.com)/i)],
  antitwitter: ['Supprime les liens X/Twitter', domain(/(twitter\.com|\bx\.com)/i)],
  antidiscord: ['Supprime les liens Discord', domain(/discord\.(gg|com)/i)],
  antiimage: ['Interdit les images', type('imageMessage')],
  antivideo: ['Interdit les vidéos', (i) => i.type === 'videoMessage' && !i.node?.gifPlayback],
  antigif: ['Interdit les GIF', (i) => i.type === 'videoMessage' && !!i.node?.gifPlayback],
  antiaudio: ['Interdit les audios et notes vocales', type('audioMessage')],
  antiptv: ['Interdit les vidéos rondes', type('ptvMessage')],
  antisticker: ['Interdit les stickers', type('stickerMessage')],
  antidocument: ['Interdit les documents', type('documentMessage')],
  anticontact: ['Interdit les cartes de contact', type('contactMessage', 'contactsArrayMessage')],
  antilocation: ['Interdit les localisations', type('locationMessage', 'liveLocationMessage')],
  antipoll: ['Interdit les sondages', type('pollCreationMessage', 'pollCreationMessageV2', 'pollCreationMessageV3')],
  antiforward: ['Interdit les messages transférés', (i) => i.forwarded],
  antimention: ['Interdit les messages avec 6 mentions ou plus', (i) => i.mentions.length >= 6],
  antitagall: ['Interdit les mentions de masse (25+)', (i) => i.mentions.length >= 25],
  antilong: ['Interdit les pavés de plus de 1500 caractères', (i) => (i.text || '').length > 1500],
  antimajuscule: ['Interdit les messages criés en MAJUSCULES', (i) => {
    const l = (i.text || '').replace(/[^a-zA-ZÀ-ÿ]/g, '');
    return l.length >= 20 && l.replace(/[^A-ZÀ-Ý]/g, '').length / l.length > 0.8;
  }],
  antiemoji: ['Interdit les murs d’emojis (15+)', (i) => ((i.text || '').match(/\p{Extended_Pictographic}/gu) || []).length >= 15],
  antinumero: ['Interdit les numéros de téléphone dans les messages', domain(/(\+?\d[\s.-]?){9,}/)],
  antitoxic: ['Supprime les insultes (liste de config.js)', (i) => {
    const t = ' ' + (i.text || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '') + ' ';
    return config.toxicWords.some((w) => new RegExp(`[^a-z]${w.normalize('NFD').replace(/[\u0300-\u036f]/g, '')}[^a-z]`).test(t));
  }],
  antimotinterdit: ['Supprime les mots de la liste du groupe (motinterdit)', (i, c) => {
    const t = (i.text || '').toLowerCase();
    return (c.chat.badwords || []).some((w) => t.includes(w));
  }],
  antibot: ['Supprime les messages de bots (identifiants suspects)', (i, c) => /^(BAE5|3EB0|B1E|WA)/.test(c.m.key.id || '') && !c.m.key.fromMe],
  antispam: ['Supprime le spam (trop de messages en peu de temps)', (i, c) => {
    const k = c.jid + c.sender, now = Date.now();
    const arr = (state.spam.get(k) || []).filter((t) => now - t < config.spamLimit.seconds * 1000);
    arr.push(now);
    state.spam.set(k, arr);
    return arr.length > config.spamLimit.messages;
  }],
  antiflood: ['Supprime les messages identiques répétés', (i, c) => {
    if (!i.text) return false;
    const k = c.jid + c.sender;
    const s = state.flood.get(k) || { t: '', n: 0 };
    s.n = s.t === i.text ? s.n + 1 : 1;
    s.t = i.text;
    state.flood.set(k, s);
    return s.n >= config.floodRepeat;
  }],
  antiblocvv: ['Supprime les messages à vue unique du groupe', (i) => i.viewOnce],
};

export const GUARD_PACK = ['antilinkwa', 'antitoxic', 'antispam', 'antibot', 'antitagall', 'antiflood'];

export async function runGuards(c) {
  const g = c.chat.guards || {};
  const active = Object.keys(g).filter((k) => g[k] && GUARDS[k]);
  if (!active.length || !c.info) return false;
  if (c.m.key.fromMe || c.isOwner || c.isAdmin) return false;
  for (const name of active) {
    let hit = false;
    try { hit = GUARDS[name][1](c.info, c); } catch {}
    if (!hit) continue;
    if (c.isBotAdmin) {
      try { await c.sock.sendMessage(c.jid, { delete: c.m.key }); } catch {}
    }
    const w = (c.chat.warns[c.num] = (c.chat.warns[c.num] || 0) + 1);
    const lim = config.warnLimit;
    let txt = `🕷️ @${c.num} : ${GUARDS[name][0].toLowerCase()} (*${name}*)\n⚠️ Avertissement ${w}/${lim}`;
    if (w >= lim && c.isBotAdmin) {
      try {
        await c.sock.groupParticipantsUpdate(c.jid, [c.sender], 'remove');
        txt += '\n🕸️ Limite atteinte : balancé hors de la toile.';
        delete c.chat.warns[c.num];
      } catch {}
    }
    await c.sock.sendMessage(c.jid, { text: txt, mentions: [c.sender] });
    return true;
  }
  return false;
}
