// ============================================================
//  Moteur : traitement des messages, discrétion, masquage, jeux
//  (aucune dépendance à Baileys : testable avec un faux socket)
// ============================================================
import config from '../config.js';
import { find } from './core.js';
import { saveGroup, rememberName } from './contacts.js';
import { db } from './db.js';
import { runGuards } from './guards.js';
import { analyse, isMediaInfo, numOf, jidOf } from './helpers.js';
import { rememberViewOnce, findQuotedViewOnce, hasKeys, bodyFor, kindFr, VV_KINDS, NOKEYS_HELP } from './viewonce.js';
import { download, downloadToFile } from './wa.js';
import { assertMediaSize, heavy, withTimeout } from './media.js';
import { count as countLog } from './log.js';
import fs from 'node:fs';
import { MSG, err, T } from './theme.js';
import { sessions, ioFor, indexOf, sweep } from './games/engine.js';

export const state = { selfJid: '', current: null, lastActivityAt: 0, conn: { attempts: 0, openedAt: 0, lastClose: null, baileys: '?' } };
const cache = new Map(); // id → { key, message } (anti suppression / modification)
export const chatLog = new Map(); // jid → derniers messages texte (pour .resumegroupe)
const metaCache = new Map();
const lastCmd = new Map();
const HEAVY_CATS = { audio: 'media', image: 'media', sticker: 'media', dl: 'net' }; // catégories qui lancent ffmpeg / sharp / yt-dlp
const botSent = new Set(); // ids des messages envoyés par le bot (pour ne jamais les prendre pour des ordres)

export const getMeta = async (sock, jid) => {
  const hit = metaCache.get(jid);
  if (hit && Date.now() - hit.t < 30000) return hit.m;
  const m = await sock.groupMetadata(jid);
  metaCache.set(jid, { m, t: Date.now() });
  return m;
};
export const dropMeta = (jid) => metaCache.delete(jid);
const idsOf = (p) => [p.id, p.jid, p.lid, p.phoneNumber].filter(Boolean).map(numOf);

// Métadonnées de groupe pour Baileys (option cachedGroupMetadata) : évite de redemander la liste des
// membres à WhatsApp à chaque envoi (limites de débit) tout en restant à jour (invalidée à chaque changement).
export const cachedMeta = (jid) => { const h = metaCache.get(jid); return h && Date.now() - h.t < 5 * 60000 ? h.m : undefined; };

// Délais maximum d'un envoi : un envoi qui ne finit jamais bloquerait la file de la conversation
const isMedia = (content) => !!(content && (content.image || content.video || content.audio || content.document || content.sticker));
const sendTimeout = (content) => (isMedia(content) ? 240000 : 60000);

// Enveloppe sendMessage :
//  • mémorise les messages envoyés (pour ne jamais les prendre pour des ordres, et pour les « retries » de WhatsApp) ;
//  • envoie UN média à la fois par conversation (deux envois lourds simultanés vers la même personne peuvent produire
//    un message que son téléphone ne sait pas déchiffrer → « en attente ») ;
//  • coupe les envois qui ne se terminent jamais (réseau mort) au lieu de rester bloqué.
export function wrapSocket(sock, hooks = {}) {
  if (sock.__wrapped) return sock;
  const orig = sock.sendMessage.bind(sock);
  const queues = new Map();
  sock.sendMessage = (jid, content, options) => {
    const run = async () => {
      let r;
      try { r = await withTimeout(orig(jid, content, options), sendTimeout(content), 'Envoi trop long (réseau instable ou fichier trop lourd) : abandonné.'); }
      catch (e) { countLog('sendFail'); throw e; }
      if (r?.key?.id) {
        botSent.add(r.key.id); if (botSent.size > 1500) botSent.delete(botSent.values().next().value);
        try { hooks.onSent?.(r); } catch {}
      }
      return r;
    };
    // Texte, réaction, suppression… : envoi immédiat. Médias (envois longs) : un seul à la fois par conversation.
    if (!isMedia(content)) return run();
    const tail = queues.get(jid);
    const p = tail ? tail.then(run, run) : run();
    queues.set(jid, p);
    const clean = () => { if (queues.get(jid) === p) queues.delete(jid); };
    p.then(clean, clean);
    return p;
  };
  sock.__wrapped = true;
  return sock;
}

// Trouve le vrai numéro de téléphone derrière un identifiant (LID → numéro)
function resolveNum(m, sender, meta) {
  const alt = m.key.participantPn || m.key.participantAlt || m.key.senderPn || m.key.remoteJidAlt;
  if (sender.endsWith('@s.whatsapp.net')) return numOf(sender);
  if (alt && String(alt).endsWith('@s.whatsapp.net')) return numOf(alt);
  const p = meta?.participants?.find((x) => x.id === sender || x.lid === sender);
  if (p?.phoneNumber) return numOf(p.phoneNumber);
  return numOf(sender);
}

// ---------- Contexte transmis à chaque commande ----------
import { spiderTalk, gain as spiderGain } from './spider-brain.js';

import { styled, tickTransfert } from './extras.js';
import { packCollect } from './stickerpack.js';

export async function buildCtx(sock, m, info) {
  const jid = m.key.remoteJid, isGroup = jid.endsWith('@g.us'), self = state.selfJid;
  const sender = m.key.fromMe ? self : isGroup ? m.key.participant || m.participant : jid;
  const c = { sock, m, info, jid, isGroup, sender, botNum: numOf(self), db, ownerJid: self, pushName: m.pushName || '', args: [], text: '', def: null, masked: false, force: null };
  if (isGroup) {
    try {
      c.meta = await getMeta(sock, jid);
      if (db.data.global.autosavecontacts) { saveGroup(db, c.meta, c.botNum); if (m.pushName && !m.key.fromMe) rememberName(db, resolveNum(m, sender, c.meta), m.pushName, sender); }
      const admins = new Set(c.meta.participants.filter((p) => p.admin).flatMap(idsOf));
      c.adminNums = admins;
      c.num = resolveNum(m, sender, c.meta);
      c.isAdmin = admins.has(c.num) || admins.has(numOf(sender));
      c.isBotAdmin = admins.has(c.botNum);
    } catch { c.meta = { subject: '?', participants: [], desc: '' }; c.adminNums = new Set(); c.num = numOf(sender); c.isAdmin = false; c.isBotAdmin = false; }
  } else {
    c.meta = null; c.adminNums = new Set(); c.num = resolveNum(m, sender, null); c.isAdmin = false; c.isBotAdmin = false;
    if (db.data.global.autosavecontacts && m.pushName && !m.key.fromMe && !jid.endsWith('@newsletter') && jid !== 'status@broadcast') rememberName(db, c.num, m.pushName, sender);
  }

  c.chat = db.chat(jid);
  c.user = db.user(c.num);
  c.isOwner = !!m.key.fromMe || config.owners.includes(c.num);
  c.isMod = c.isOwner || db.data.mods.includes(c.num);
  c.isPremium = db.isPremium(c.num);
  c.level = c.isOwner ? 'owner' : c.isMod ? 'mod' : c.isPremium ? 'premium' : 'user';
  c.dm = m.key.fromMe ? self : isGroup ? jidOf(c.num) : jid; // où envoyer « en privé » à l'auteur
  c.quotedText = info?.quoted ? (info.quoted.conversation || info.quoted.extendedTextMessage?.text || info.quoted.imageMessage?.caption || info.quoted.videoMessage?.caption || '') : '';

  // Destination des réponses : dépend du mode discret, de la commande et des options -ici / -moi
  c.dest = () => {
    const g = db.data.global;
    if (!c.isOwner) return jid;
    if (c.force === 'ici') return jid;
    if (c.force === 'moi') return c.dm;
    if (g.reponses === 'chat') return jid;
    if (g.reponses === 'prive') return c.dm;
    return c.def && c.def.out === 'info' ? c.dm : jid;
  };
  const quoteOpt = (to) => (to === jid && !c.masked ? { quoted: m } : {});
  c.reply = (text, extra = {}) => { const to = c.dest(); return sock.sendMessage(to, styled(c.cat, { text, ...extra }), quoteOpt(to)); };
  c.send = (content, opts = {}) => { const to = c.dest(); return sock.sendMessage(to, styled(c.cat, content), { ...quoteOpt(to), ...opts }); };
  c.here = (text, extra = {}) => sock.sendMessage(jid, { text, ...extra }, quoteOpt(jid)); // toujours dans le chat
  c.react = (emoji) => sock.sendMessage(jid, { react: { text: emoji, key: m.key } }).catch(() => {});
  c.targets = () => {
    const out = new Set([...(info?.mentions || [])]);
    if (info?.quotedParticipant) out.add(info.quotedParticipant);
    for (const a of c.args || []) { const n = a.replace(/\D/g, ''); if (n.length >= 8 && n.length <= 15 && !a.startsWith('@')) out.add(jidOf(n)); }
    return [...out];
  };
  // Média du message courant, sinon du message cité (vues uniques comprises)
  const mediaSrc = (kinds) => {
    for (const src of [info, info?.quoted ? analyse(info.quoted) : null]) {
      if (isMediaInfo(src) && kinds.includes(src.kind)) {
        const quoted = src !== info;
        // contexte pour redemander un média expiré au téléphone (updateMediaMessage)
        const ctx = { sock, key: quoted ? { remoteJid: jid, id: info.quotedStanza || m.key.id, participant: info.quotedParticipant, fromMe: false } : m.key, message: quoted ? info.quoted : m.message };
        return { src, ctx };
      }
    }
    return null;
  };
  // En mémoire (petits médias : images, stickers). Refuse AVANT téléchargement ce qui est trop lourd pour la machine.
  c.media = async (kinds = ['image', 'video', 'audio', 'sticker', 'document'], opts = {}) => {
    if (!kinds.length) return null;
    const hit = mediaSrc(kinds); if (!hit) return null;
    assertMediaSize(hit.src.node, opts.maxMB || config.media.maxBufferMB, hit.src.kind === 'video' ? 'Cette vidéo' : 'Ce fichier');
    const buffer = await download(hit.src.node, hit.src.kind, hit.ctx);
    return { buffer, kind: hit.src.kind, node: hit.src.node, mime: hit.src.node.mimetype, viewOnce: hit.src.viewOnce };
  };
  // Sur le disque (audio/vidéo/gros fichiers) : rien ne passe par la mémoire. Penser à appeler .cleanup().
  c.mediaFile = async (kinds = ['video', 'audio'], opts = {}) => {
    if (!kinds.length) return null;
    const hit = mediaSrc(kinds); if (!hit) return null;
    const f = await downloadToFile(hit.src.node, hit.src.kind, { maxMB: opts.maxMB || config.media.maxInMB, ctx: hit.ctx });
    return { ...f, kind: hit.src.kind, node: hit.src.node, mime: hit.src.node.mimetype, viewOnce: hit.src.viewOnce };
  };
  return c;
}

// Téléchargement en mémoire avec garde-fou de taille (anti vue unique, suppressions, statuts…)
const grab = (node, kind) => { assertMediaSize(node, config.media.maxBufferMB); return download(node, kind); };

// ---------- Anti vue unique ----------
// Télécharge (si besoin) et envoie une vue unique trouvée vers une ou plusieurs destinations.
// `found` vient de describe()/findQuotedViewOnce() dans viewonce.js.
export async function deliverViewOnce(sock, found, targets, { header = '', mentions = [] } = {}) {
  const sent = [];
  let body;
  if (!found.media) body = { text: `${header}${header ? '\n\n' : ''}🔒 Texte à vue unique :\n${found.text}` };
  else {
    assertMediaSize(found.node, config.media.maxBufferMB, found.kind === 'image' ? 'Cette photo' : 'Ce média');
    const buffer = await download(found.node, found.kind, { sock, ...found.ctx });
    const caption = [header, found.caption && `📝 ${found.caption}`].filter(Boolean).join('\n') || undefined;
    body = bodyFor(found.kind, buffer, found.node, caption);
  }
  for (const t of [...new Set(targets)]) {
    await sock.sendMessage(t, { ...body, mentions });
    if (found.media && found.kind === 'audio' && header) await sock.sendMessage(t, { text: header, mentions });
    sent.push(t);
  }
  return sent;
}

const logVv = (kind, from, chat) => {
  db.data.vvLog.push({ kind, from, chat, t: Date.now() });
  db.data.vvLog = db.data.vvLog.slice(-200);
  db.save();
};
const where = (c) => (c.isGroup ? c.meta?.subject || c.jid : 'conversation privée');
const vvHeader = (c, num) => `🕷️ *Vue unique capturée*\n👤 @${num}\n💬 ${where(c)}\n🕰️ ${new Date().toLocaleString('fr-FR')}`;

async function revealViewOnce(sock, m, info, c, { old = false } = {}) {
  const g = db.data.global, self = state.selfJid;
  rememberViewOnce(m.key, m.message); // gardé pour .vv plus tard, même si l'anti vue unique est coupé
  if (!(g.antivvAll || c.chat.antivv)) return;
  if (m.key.fromMe && !g.antivvMe) return;
  const media = VV_KINDS.includes(info.kind);
  const found = { kind: info.kind, media, node: info.node, text: media ? '' : info.text, caption: media ? info.node?.caption || '' : '', ctx: { key: m.key, message: m.message } };
  const header = vvHeader(c, c.num);
  // Contenu absent : WhatsApp ne l'a pas donné à l'appareil lié. Inutile d'essayer de télécharger.
  if (media ? !hasKeys(info.node) : !info.text) {
    countLog('vv_nokeys');
    if (!old) await sock.sendMessage(self, { text: `📵 *Vue unique reçue* (${kindFr(info.kind)})\n👤 @${c.num}\n💬 ${where(c)}\n\n${NOKEYS_HELP}`, mentions: [c.sender] }).catch(() => {});
    return;
  }
  const targets = g.antivvTarget === 'chat' ? [c.jid] : g.antivvTarget === 'both' ? [self, c.jid] : [self];
  try {
    await deliverViewOnce(sock, found, targets, { header, mentions: [c.sender] });
    logVv(info.kind, c.num, where(c));
  } catch (e) {
    console.error('Anti vue unique :', e.message);
    // Ne jamais échouer en silence : sinon la fonctionnalité semble "ne pas marcher" sans explication.
    await sock.sendMessage(self, { text: `⚠️ Anti vue unique : capture ratée (${kindFr(info.kind)} de @${c.num}).\n_${String(e.message).slice(0, 180)}_\n\n${NOKEYS_HELP}`, mentions: [c.sender] }).catch(() => {});
  }
}

// Le proprio répond (depuis son téléphone) à une vue unique : sa réponse contient la vue unique complète.
// Avec .vvreponse on, on l'envoie discrètement dans son privé, quelle que soit la réponse.
async function captureFromReply(sock, m, info, c) {
  if (!db.data.global.vvReply || !m.key.fromMe || !info?.quoted) return;
  const q = analyse(info.quoted);
  if (!q?.viewOnce) return;
  const { found } = findQuotedViewOnce(c, info);
  if (!found) return;
  const from = numOf(info.quotedParticipant || (c.isGroup ? '' : c.jid)) || '?';
  try {
    await deliverViewOnce(sock, found, [state.selfJid], { header: vvHeader(c, from), mentions: info.quotedParticipant ? [info.quotedParticipant] : [] });
    logVv(found.kind, from, where(c));
  } catch (e) { console.error('Vue unique (réponse) :', e.message); }
}

// ---------- Anti suppression / anti modification ----------
async function handleProtocol(sock, m, c) {
  const pm = m.message.protocolMessage;
  if (!pm) return false;
  const g = db.data.global, key = pm.key;
  if (pm.type === 0 && key && (g.antisupprAll || c.chat.antisuppr)) {
    const orig = cache.get(key.id);
    if (!orig || orig.key.fromMe) return true;
    const oi = analyse(orig.message), who = numOf(orig.key.participant || orig.key.remoteJid);
    const head = `🗑️ *Message supprimé* de @${who}${c.isGroup ? ` dans ${c.meta?.subject}` : ''}`;
    const to = g.antivvTarget === 'chat' ? c.jid : state.selfJid; // les messages supprimés vont chez le proprio
    try {
      if (isMediaInfo(oi) && oi.kind !== 'ptv') {
        const buffer = await grab(oi.node, oi.kind);
        const body = oi.kind === 'image' ? { image: buffer, caption: head } : oi.kind === 'video' ? { video: buffer, caption: head } : oi.kind === 'sticker' ? { sticker: buffer } : oi.kind === 'audio' ? { audio: buffer, mimetype: oi.node.mimetype } : { document: buffer, mimetype: oi.node.mimetype, fileName: oi.node.fileName || 'fichier' };
        await sock.sendMessage(to, { ...body, mentions: [jidOf(who)] });
      } else await sock.sendMessage(to, { text: `${head}\n\n${oi?.text || '(contenu non textuel)'}`, mentions: [jidOf(who)] });
    } catch {}
    return true;
  }
  if (pm.type === 14 && key && (g.antieditAll || c.chat.antiedit)) {
    const orig = cache.get(key.id); const ni = analyse(pm.editedMessage);
    if (orig && !orig.key.fromMe) {
      const oi = analyse(orig.message), who = numOf(orig.key.participant || orig.key.remoteJid);
      const to = g.antivvTarget === 'chat' ? c.jid : state.selfJid;
      await sock.sendMessage(to, { text: `✏️ *Message modifié* par @${who}${c.isGroup ? ` dans ${c.meta?.subject}` : ''}\n\n❌ Avant : ${oi?.text || '…'}\n✅ Après : ${ni?.text || '…'}`, mentions: [jidOf(who)] }).catch(() => {});
    }
    return true;
  }
  return true;
}

// ---------- Statuts reçus ----------
async function handleStatus(sock, m) {
  const g = db.data.global, self = state.selfJid;
  if (m.key.fromMe) return;
  try {
    if (g.autoviewstatus) await sock.readMessages([m.key]);
    if (g.autolikestatus && m.key.participant) await sock.sendMessage('status@broadcast', { react: { text: g.likeEmoji || '🕷️', key: m.key } }, { statusJidList: [m.key.participant, self] });
    if (g.autosavestatus) {
      const info = analyse(m.message);
      if (isMediaInfo(info) && ['image', 'video'].includes(info.kind)) {
        const buffer = await grab(info.node, info.kind);
        await sock.sendMessage(self, { [info.kind]: buffer, caption: `📡 Statut de @${numOf(m.key.participant)}${info.node.caption ? '\n' + info.node.caption : ''}`, mentions: [m.key.participant] });
      }
    }
  } catch {}
}

// ---------- Jeux : messages en clair des participants ----------
async function gameText(c, text) {
  const s = sessions.get(c.jid);
  if (s?.phase === 'lobby' && s.def.lobby) { c.text = text; return !!(await s.def.lobby(s, c, ioFor(s))); } // « join »
  if (!s || s.phase !== 'play' || !s.def.text) return false;
  const idx = indexOf(s, c);
  if (idx < 0) return false;
  c.text = text; c.args = text.split(/\s+/);
  const used = await s.def.text(s, c, ioFor(s), idx);
  if (used) s.touched = Date.now();
  return !!used;
}

// ---------- Traitement d'un message ----------
export async function onMessage(sock, m) {
  if (!m.message || !m.key?.remoteJid) return;
  const jid = m.key.remoteJid;
  if (jid === 'status@broadcast') return handleStatus(sock, m);
  if (jid.endsWith('@broadcast') || jid.endsWith('@newsletter')) return;
  if (m.key.fromMe && botSent.has(m.key.id)) return; // jamais réagir à ses propres messages
  { const st = db.data.stats; st.messages = (st.messages || 0) + 1; state.lastActivityAt = Date.now(); } // compteurs du tableau de bord du site web

  const info = analyse(m.message);
  if (!info && !m.message.protocolMessage) return;
  const g = db.data.global;
  const c = await buildCtx(sock, m, info);

  if (await handleProtocol(sock, m, c)) return;

  if (m.key.id) { cache.set(m.key.id, { key: m.key, message: m.message, t: Date.now() }); if (cache.size > 4000) cache.delete(cache.keys().next().value); }

  if (!m.key.fromMe) {
    if (g.autoread) sock.readMessages([m.key]).catch(() => {});
    if (g.autotyping) sock.sendPresenceUpdate('composing', jid).catch(() => {});
    else if (g.autorecord) sock.sendPresenceUpdate('recording', jid).catch(() => {});
  }

  // Statistiques de groupe + journal récent
  if (c.isGroup && !m.key.fromMe) {
    c.chat.counts[c.num] = (c.chat.counts[c.num] || 0) + 1;
    c.chat.lastSeen[c.num] = Date.now();
    c.chat.hours[new Date().getHours()]++;
    db.save();
  }
  if (info?.text) {
    const log = chatLog.get(jid) || [];
    log.push({ who: c.num, name: c.pushName, text: info.text.slice(0, 400), t: Date.now(), me: !!m.key.fromMe });
    if (log.length > 300) log.shift();
    chatLog.set(jid, log);
  }

  const ts = Number(m.messageTimestamp?.toString?.() ?? m.messageTimestamp) || 0;
  if (info?.viewOnce) await revealViewOnce(sock, m, info, c, { old: !!ts && Date.now() / 1000 - ts > 600 });

  // Message ancien (livré tard après une coupure) : on l'a mémorisé et on a capturé les vues uniques,
  // mais on n'exécute plus ni commandes ni protections dessus.
  if (ts && !m.key.fromMe && Date.now() / 1000 - ts > config.staleSec) return;

  if (c.isGroup && c.chat.muted.includes(c.num) && !c.isAdmin && !c.isOwner && c.isBotAdmin) { await sock.sendMessage(jid, { delete: m.key }).catch(() => {}); return; }
  if (c.isGroup && (await runGuards(c))) return;

  // Absences
  if (!m.key.fromMe) {
    if (c.user.afk) { const d = Date.now() - c.user.afk.since; if (d > 15000) { c.user.afk = null; db.save(); await sock.sendMessage(jid, { text: `👋 Bon retour @${c.num} !`, mentions: [c.sender] }); } }
    for (const j of info?.mentions || []) { const u = db.data.users[numOf(j)]; if (u?.afk) await sock.sendMessage(jid, { text: `😴 @${numOf(j)} est en absence : ${u.afk.reason}`, mentions: [j] }); }
  }

  const text = info?.text || '';
  const active = g.prefix ? [g.prefix] : config.prefixes;
  let prefix = active.find((p) => text.startsWith(p));
  // Filet de sécurité : le proprio peut toujours retrouver .setprefix / .prefixe avec un ancien préfixe
  if (!prefix && c.isOwner) { const old = config.prefixes.find((p) => /^(setprefix|prefixe)\b/i.test(text.slice(p.length)) && text.startsWith(p)); if (old) prefix = old; }

  if (!prefix) {
    if (await packCollect(c).catch(() => false)) return; // .stickerspacks : photos/vidéos envoyées pour le pack
    await captureFromReply(sock, m, info, c); // .vvreponse : ta réponse à une vue unique la copie dans ton privé
    if (text && await gameText(c, text.trim())) return;
    // Réponses automatiques (premium) : jamais en mode discret envers les inconnus
    if (!m.key.fromMe && text) {
      const low = text.toLowerCase(), hit = Object.keys(db.data.autoreplies).find((k) => low.includes(k));
      if (hit) await sock.sendMessage(jid, { text: db.data.autoreplies[hit] }, { quoted: m });
      else await spiderTalk(c, text).catch((e) => console.error('[spider]', e.message));
    }
    return;
  }

  const rest = text.slice(prefix.length).trim();
  const name = (rest.split(/\s+/)[0] || '').toLowerCase();
  if (!name) return;
  c.name = name; c.prefix = prefix;
  let body = rest.slice(name.length).trim();
  // Options de destination : « -ici » (dans le chat) ou « -moi » (en privé)
  const fm = /(?:^|\s)-(ici|moi)$/i.exec(body);
  if (fm && c.isOwner) { c.force = fm[1].toLowerCase(); body = body.slice(0, fm.index).trim(); }
  c.text = body;
  c.args = body.split(/\s+/).filter(Boolean);

  if (db.data.banned.includes(c.num) && !c.isOwner) return;
  if (g.mode === 'groupes' && !c.isGroup && !c.isOwner) return;

  const def = find(name);
  const macro = !def && db.data.macros[name];
  if (!def && !macro) return;
  // Mode discret : aux inconnus le bot ne répond rien du tout (sauf commandes de jeu ouvertes)
  if (g.mode === 'discret' && c.level === 'user' && !(def && def.open)) return;
  c.def = def || { out: 'chat' };
  if (macro) return void (await c.reply(macro));

  const k = c.num + jid, now = Date.now();
  if (!c.isOwner && now - (lastCmd.get(k) || 0) < 1000) return;
  lastCmd.set(k, now);

  const deny = (txt) => (g.mode === 'public' || c.isOwner || c.isPremium || c.isMod ? c.reply(txt) : null);
  if (def.owner && !c.isOwner) return void (await deny(MSG.owner));
  if (def.mod && !c.isMod) return void (await deny(MSG.mod));
  if (def.premium && !(c.isPremium || c.isOwner)) return void (await deny(MSG.premium));
  if (def.group && !c.isGroup) return void (await deny(MSG.group));
  if (def.admin && !(c.isAdmin || c.isOwner)) return void (await deny(MSG.admin));
  if (def.botAdmin && !c.isBotAdmin) return void (await deny(MSG.botAdmin));

  // Masquage : on retire la commande une fois lue, seul le résultat reste (après exécution)
  const canHide = g.masquer && !def.noHide && (m.key.fromMe || (c.isGroup && c.isBotAdmin && c.isOwner));
  c.masked = !!canHide;
  try {
    const bucket = def.heavy === false ? null : def.heavy || HEAVY_CATS[def.cat];
    const lim = bucket && heavy[bucket];
    if (lim) {
      // 1 tâche lourde à la fois sur petite machine : les autres patientent (⏳) au lieu de tout faire planter
      await lim.run(() => def.run(c), { timeoutMs: 15 * 60000, onQueued: () => c.react('⏳') });
    } else await def.run(c);
    c.user.used++; db.data.stats.commands++; spiderGain(c.user); c.cat = def.cat; db.save();
  } catch (e) {
    console.error(`[${def.name}]`, e);
    const text = `${err()}\n_${String(e.message || e).slice(0, 160)}_`;
    // La commande qui a planté disparaît (si c'est la tienne) : l'erreur ne doit jamais s'étaler
    // dans un groupe. Elle part toujours en privé pour toi ; pour les autres, elle reste dans le chat.
    if (canHide) await sock.sendMessage(c.ownerJid, { text }).catch(() => {});
    else await c.reply(text).catch(() => {});
  } finally {
    if (canHide) sock.sendMessage(jid, { delete: m.key }).catch(() => {});
  }
}

// ---------- Accueil / départs / antifake ----------
export async function onParticipants(sock, { id, participants, action }) {
  const chat = db.chat(id);
  let meta; try { meta = await getMeta(sock, id); } catch { return; }
  metaCache.delete(id);
  if (db.data.global.autosavecontacts && action === 'add') saveGroup(db, meta, numOf(state.selfJid));
  for (const p of participants) {
    const jid = typeof p === 'string' ? p : p.phoneNumber || p.id, n = numOf(jid);
    if (action === 'add') {
      if (chat.fakeBlock.some((pre) => n.startsWith(pre))) { await sock.groupParticipantsUpdate(id, [jid], 'remove').catch(() => {}); continue; }
      if (chat.welcome) {
        const txt = (chat.welcomeText || `${T.logo} Tiens, @user vient d’arriver dans *#group*.\nTu es le #count-ième. Je t’ai déjà repéré 😏\nTape *.regles* avant de faire une bêtise.`)
          .replace(/@user/g, '@' + n).replace(/#group/g, meta.subject).replace(/#count/g, meta.participants.length).replace(/#desc/g, meta.desc || '');
        await sock.sendMessage(id, { text: txt, mentions: [jid] }).catch(() => {});
      }
    } else if (action === 'remove' && chat.bye) {
      const txt = (chat.byeText || `${T.web} @user est parti. Personne ne l’a retenu, et moi encore moins 🥱`).replace(/@user/g, '@' + n).replace(/#group/g, meta.subject).replace(/#count/g, meta.participants.length);
      await sock.sendMessage(id, { text: txt, mentions: [jid] }).catch(() => {});
    }
  }
}

// ---------- Tâches planifiées : rappels, messages et statuts programmés ----------
export function startScheduler(getSock) {
  db.data.global.police ??= 'on';
  setInterval(() => tickTransfert(getSock()).catch((e) => console.error('[transfert]', e.message)), 60000);
  let lastMinute = '';
  setInterval(async () => {
    const sock = getSock(); if (!sock) return;
    const now = Date.now();
    const due = db.data.reminders.filter((r) => r.at <= now);
    if (due.length) {
      db.data.reminders = db.data.reminders.filter((r) => r.at > now); db.save();
      for (const r of due) await sock.sendMessage(r.dm || r.jid, { text: `⏰ @${numOf(r.who)} rappel : ${r.text}`, mentions: [r.who] }).catch(() => {});
    }
    try { await runOutbox(sock); } catch (e) { console.error('Messages planifiés :', e.message); }
    sweep();
    const d = new Date(), key = `${d.getFullYear()}${d.getMonth()}${d.getDate()}${d.getHours()}${d.getMinutes()}`;
    if (key === lastMinute) return;
    lastMinute = key;
    for (const s of [...db.data.scheduled]) {
      if (s.h !== d.getHours() || s.m !== d.getMinutes()) continue;
      try {
        if (s.type === 'text') await sock.sendMessage(s.jid, { text: s.text });
        else if (s.type === 'status') {
          const meta = await sock.groupMetadata(s.jid);
          const list = [...new Set([...meta.participants.map((p) => (p.phoneNumber && p.phoneNumber.includes('@') ? p.phoneNumber : p.id)), state.selfJid])];
          await sock.sendMessage('status@broadcast', { text: s.text }, { statusJidList: list, backgroundColor: '#14214f', font: 2, broadcast: true });
        }
      } catch (e) { console.error('Programmation :', e.message); }
      if (s.once) db.data.scheduled = db.data.scheduled.filter((x) => x !== s);
      db.save();
    }
  }, 15000);
  setInterval(() => { const s = getSock(); if (db.data.global.alwaysonline && s) s.sendPresenceUpdate('available').catch(() => {}); }, 60000);
}

// ---------- Messages planifiés (.planifier) : équivalent des « messages programmés » de WhatsApp ----------
const OUTBOX_GRACE = 6 * 3600 * 1000; // bot éteint plus longtemps que ça : on ne poste plus un message périmé

async function sendOutbox(sock, o) {
  if (o.file && fs.existsSync(o.file)) {
    const kind = ['image', 'video'].includes(o.kind) ? o.kind : 'document';
    return sock.sendMessage(o.jid, { [kind]: { url: o.file }, caption: o.text || undefined, ...(kind === 'document' ? { mimetype: o.mime || 'application/octet-stream', fileName: o.name || 'fichier' } : {}) });
  }
  return sock.sendMessage(o.jid, { text: o.text });
}

const dropOutbox = (o) => {
  db.data.outbox = db.data.outbox.filter((x) => x !== o);
  if (o.file) { try { fs.rmSync(o.file, { force: true }); } catch {} }
  db.save();
};

// Envoie ce qui est échu. Exportée pour être testée avec un faux socket.
export async function runOutbox(sock, now = Date.now()) {
  const sent = [];
  for (const o of [...(db.data.outbox || [])]) {
    if (o.at > now) continue;
    if (now - o.at > OUTBOX_GRACE) {
      dropOutbox(o);
      await sock.sendMessage(state.selfJid, { text: `⏰ Message planifié #${o.id} manqué : le bot était éteint (prévu ${new Date(o.at).toLocaleString('fr-FR')}). Il n'a pas été envoyé.` }).catch(() => {});
      continue;
    }
    try { await sendOutbox(sock, o); dropOutbox(o); sent.push(o.id); }
    catch (e) {
      o.tries = (o.tries || 0) + 1; o.at = now + 60000; db.save();
      if (o.tries >= 3) { dropOutbox(o); await sock.sendMessage(state.selfJid, { text: `⚠️ Message planifié #${o.id} impossible à envoyer après 3 essais : ${String(e.message).slice(0, 120)}` }).catch(() => {}); }
    }
  }
  return sent;
}
