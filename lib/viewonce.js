// ============================================================
//  Vues uniques : réception, recherche, téléchargement, envoi
// ============================================================
//  Ce qu'il faut savoir (et qui explique pourquoi « ça ne marchait guère ») :
//  • Le bot est un APPAREIL LIÉ. Pour beaucoup de comptes, WhatsApp n'envoie plus aux
//    appareils liés le contenu des vues uniques : le message arrive, mais SANS clé de
//    média (mediaKey / directPath). Télécharger est alors impossible : l'ancien code
//    essayait quand même et finissait sur « capture ratée ».
//  • En revanche, quand TU réponds à une vue unique depuis ton téléphone, ton téléphone
//    recopie la vue unique complète (avec ses clés) dans ta réponse. Le bot voit cette
//    réponse (c'est ton propre message) et peut alors récupérer le média.
//  Donc : on capture tout de suite quand les clés sont là ; sinon on prévient le proprio
//  et on lui indique la parade (.vv en réponse, ou .vvreponse on).
// ============================================================
import { analyse, numOf } from './helpers.js';

export const VV_KINDS = ['image', 'video', 'audio', 'ptv'];
export const hasKeys = (node) => !!(node && node.mediaKey && (node.directPath || node.url));

// ---- Mémoire des vues uniques reçues (le message d'origine, pas le média) ----
const store = new Map(); // id → { key, message, t }
const MAX = 500, TTL = 48 * 3600 * 1000;

export function rememberViewOnce(key, message) {
  if (!key?.id || !message) return;
  store.delete(key.id);
  store.set(key.id, { key, message, t: Date.now() });
  while (store.size > MAX) store.delete(store.keys().next().value);
}

export function recallViewOnce(id) {
  const e = id ? store.get(id) : null;
  if (!e) return null;
  if (Date.now() - e.t > TTL) { store.delete(id); return null; }
  return e;
}
export const clearViewOnceStore = () => store.clear();

// Description exploitable d'une vue unique (média ou texte)
function describe(info, key, message) {
  if (!info) return null;
  const media = VV_KINDS.includes(info.kind);
  return {
    kind: info.kind, media, node: info.node, text: media ? '' : info.text,
    caption: media ? info.node?.caption || '' : '',
    keys: media ? hasKeys(info.node) : !!info.text,
    viewOnce: info.viewOnce,
    ctx: { key, message }, // pour redemander au téléphone un média expiré
  };
}

// Trouve la vue unique visée par une commande (.vv en réponse à un message).
// Ordre : la copie citée dans ta réponse (souvent la seule complète), puis le message d'origine reçu par le bot.
// → { found, reason, kind, media, node, text, caption, ctx }
export function findQuotedViewOnce(c, info) {
  if (!info?.quoted) return { found: null, reason: 'noquote' };
  const self = numOf(c.ownerJid || '');
  const origKey = { remoteJid: c.jid, id: info.quotedStanza || '', participant: info.quotedParticipant || undefined, fromMe: !!info.quotedParticipant && numOf(info.quotedParticipant) === self };
  const fromQuote = describe(analyse(info.quoted), origKey, info.quoted);
  const stored = recallViewOnce(info.quotedStanza);
  const fromStore = stored ? describe(analyse(stored.message), stored.key, stored.message) : null;
  const usable = (d) => d && (d.media || d.viewOnce) && d.keys;
  const found = usable(fromQuote) ? fromQuote : usable(fromStore) ? fromStore : null;
  if (found) return { found, reason: '' };
  const any = fromQuote || fromStore;
  if (!any || (!any.media && !any.viewOnce)) return { found: null, reason: 'notmedia' };
  return { found: null, reason: 'nokeys', kind: any.kind };
}

// Message WhatsApp à envoyer pour un média récupéré
export function bodyFor(kind, buffer, node, caption) {
  if (kind === 'image') return { image: buffer, caption };
  if (kind === 'video' || kind === 'ptv') return { video: buffer, caption };
  return { audio: buffer, mimetype: node?.mimetype || 'audio/ogg; codecs=opus', ptt: !!node?.ptt };
}

export const KIND_FR = { image: 'photo', video: 'vidéo', ptv: 'vidéo ronde', audio: 'audio', extendedText: 'texte', conversation: 'texte' };
export const kindFr = (k) => KIND_FR[k] || k || 'message';

export const NOKEYS_HELP = 'WhatsApp n’a pas transmis le contenu au bot (il est connecté comme appareil lié).\n👉 Depuis ton *téléphone*, réponds à la vue unique avec *.vv* (ou *.vvmoi* pour la recevoir en privé), ou active *.vvreponse on* : toute réponse que tu y fais suffira.';
