import { cmd } from '../lib/core.js';
import { analyse, numOf, jidOf } from '../lib/helpers.js';
import { MSG, err } from '../lib/theme.js';
import { card, kv } from '../lib/ui.js';

const M = (name, o) => cmd({ cat: 'meta', ...o, name });
const safe = (fn) => async (c) => { try { await fn(c); } catch (e) { await c.reply(`${err()}\n_${String(e.message).slice(0, 180)}_`); } };
const who = (c) => c.targets()[0] || c.sender;
const date = (s) => (s ? new Date(s * 1000).toLocaleString('fr-FR') : '?');

M('infomsg', { sub: 'Message', aliases: ['msginfo', 'analysemsg'], desc: 'Réponds à un message : type, auteur, transfert, vue unique, taille, mentions', run: safe(async (c) => {
  if (!c.info?.quoted) return c.reply('🛰️ Réponds au message à analyser.');
  const q = analyse(c.info.quoted); if (!q) return c.reply('🕸️ Message illisible.');
  const n = q.node || {};
  await c.reply(card('🛰️', 'Analyse du message', [
    kv('Type', q.type.replace('Message', '') || '?'), kv('Auteur', c.info.quotedParticipant ? '+' + numOf(c.info.quotedParticipant) : '?'), kv('Identifiant', c.info.quotedStanza || '?'),
    kv('Transféré', q.forwarded ? 'oui' : 'non'), kv('Vue unique', q.viewOnce ? 'oui' : 'non'), kv('Mentions', q.mentions.length),
    q.text ? kv('Texte', `${[...q.text].length} caractères`) : '', n.seconds ? kv('Durée', n.seconds + ' s') : '', n.fileLength ? kv('Poids', (Number(n.fileLength) / 1024).toFixed(0) + ' Ko') : '',
    n.mimetype ? kv('MIME', n.mimetype) : '', n.width ? kv('Dimensions', `${n.width}×${n.height}`) : '', n.fileName ? kv('Fichier', n.fileName) : '', n.ptt ? kv('Note vocale', 'oui') : '', n.gifPlayback ? kv('GIF', 'oui') : '',
  ].filter(Boolean)));
}) });
M('jid', { sub: 'Identité', aliases: ['monjid', 'idchat'], desc: 'Identifiant WhatsApp de la personne visée (ou le tien) + celui du chat', run: (c) => { const t = who(c); c.reply(card('🛰️', 'Identifiants', [kv('Personne', t), kv('Numéro', '+' + numOf(t)), kv('Chat', c.jid)])); } });
M('whois', { sub: 'Identité', aliases: ['fiche', 'qui'], desc: 'Fiche complète d’un contact : numéro, bio, WhatsApp, rôle, activité', usage: '@membre', run: safe(async (c) => {
  const t = who(c), n = numOf(t), rows = [kv('Numéro', '+' + n)];
  try { const r = await c.sock.onWhatsApp(jidOf(n)); rows.push(kv('Sur WhatsApp', r?.[0]?.exists ? 'oui' : 'non')); } catch {}
  try { const r = await c.sock.fetchStatus(t); const s = Array.isArray(r) ? r[0]?.status : r; rows.push(kv('Bio', s?.status || s || 'privée/vide')); if (s?.setAt) rows.push(kv('Bio modifiée', new Date(s.setAt).toLocaleDateString('fr-FR'))); } catch { rows.push(kv('Bio', 'inaccessible')); }
  try { await c.sock.profilePictureUrl(t, 'image'); rows.push(kv('Photo visible', 'oui')); } catch { rows.push(kv('Photo visible', 'non')); }
  try { const b = await c.sock.getBusinessProfile(t); if (b) rows.push(kv('Compte pro', b.description ? 'oui · ' + b.description.slice(0, 40) : 'oui')); } catch {}
  if (c.isGroup) { rows.push(kv('Admin ici', c.adminNums.has(n) ? 'oui' : 'non'), kv('Messages ici', c.chat.counts[n] || 0)); if (c.chat.lastSeen[n]) rows.push(kv('Dernier message', new Date(c.chat.lastSeen[n]).toLocaleString('fr-FR'))); }
  rows.push(kv('Premium bot', c.db.isPremium(n) ? 'oui' : 'non'), kv('Banni du bot', c.db.data.banned.includes(n) ? 'oui' : 'non'));
  await c.reply(card('🪪', `@${n}`, rows), { mentions: [t] });
}) });
M('pp', { sub: 'Identité', aliases: ['avatar', 'photoprofil'], desc: 'Photo de profil de la personne visée (ou la tienne)', usage: '@membre', run: async (c) => {
  const t = who(c);
  try { const url = await c.sock.profilePictureUrl(t, 'image'); await c.send({ image: { url }, caption: `🖼️ @${numOf(t)}`, mentions: [t] }); } catch { c.reply('🕸️ Pas de photo visible (profil privé ou aucune photo).'); }
} });
M('ppgroupe', { sub: 'Identité', group: true, desc: 'Photo du groupe', run: async (c) => { try { await c.send({ image: { url: await c.sock.profilePictureUrl(c.jid, 'image') }, caption: `🖼️ ${c.meta.subject}` }); } catch { c.reply('🕸️ Ce groupe n’a pas de photo.'); } } });
M('bio', { sub: 'Identité', aliases: ['statutwa'], desc: 'Bio WhatsApp de la personne visée', usage: '@membre', run: async (c) => {
  const t = who(c);
  try { const r = await c.sock.fetchStatus(t); const s = Array.isArray(r) ? r[0]?.status : r; c.reply(`📝 @${numOf(t)} : ${s?.status || s || 'pas de bio visible'}`, { mentions: [t] }); } catch { c.reply('🕸️ Bio inaccessible.'); }
} });
M('existe', { sub: 'Identité', aliases: ['surwhatsapp'], desc: 'Vérifie si des numéros ont WhatsApp (5 max)', usage: '33612345678', run: safe(async (c) => {
  const n = c.args.map(numOf).filter((x) => x.length >= 8).slice(0, 5); if (!n.length) return c.reply(MSG.args);
  const r = await c.sock.onWhatsApp(...n.map(jidOf)); c.reply(n.map((x) => `+${x} : ${r.find((y) => numOf(y.jid) === x)?.exists ? '✅' : '❌'}`).join('\n'));
}) });
M('profil', { sub: 'Identité', aliases: ['moi'], desc: 'Ta fiche : usage du bot, notes, premium', run: (c) => c.reply(card('🕷️', `@${c.num}`, [kv('Commandes utilisées', c.user.used), kv('Notes', c.user.notes.length), kv('Tâches', c.user.todos.length), kv('Premium', c.isPremium ? 'oui' : 'non'), kv('Première visite', new Date(c.user.first).toLocaleDateString('fr-FR'))]), { mentions: [c.sender] }) });

// ---------- Liens WhatsApp ----------
M('infoinvit', { sub: 'Liens', aliases: ['infogroupelien', 'espion'], desc: 'Infos d’un groupe depuis son lien d’invitation, sans le rejoindre', usage: 'lien chat.whatsapp.com/…', run: safe(async (c) => {
  const m = /chat\.whatsapp\.com\/([\w-]{10,})/.exec(c.text || c.quotedText); if (!m) return c.reply(MSG.args);
  const g = await c.sock.groupGetInviteInfo(m[1]);
  await c.reply(card('🔗', g.subject, [kv('Membres', g.size ?? g.participants?.length ?? '?'), kv('Créé', date(g.creation)), kv('Créateur', g.owner ? '+' + numOf(g.owner) : '?'), kv('Écriture', g.announce ? 'admins' : 'tous'), kv('Approbation', g.joinApprovalMode ? 'oui' : 'non'), kv('ID', g.id), '', g.desc ? g.desc.slice(0, 300) : '_Pas de description_']));
}) });
M('infocanal', { sub: 'Liens', aliases: ['canal', 'channelinfo'], desc: 'Infos d’une chaîne WhatsApp depuis son lien', usage: 'lien whatsapp.com/channel/…', run: safe(async (c) => {
  const m = /whatsapp\.com\/channel\/([\w-]+)/.exec(c.text || c.quotedText); if (!m) return c.reply(MSG.args);
  const j = await c.sock.newsletterMetadata('invite', m[1]);
  await c.reply(card('📣', j.name || 'Chaîne', [kv('ID', j.id), kv('Abonnés', j.subscribers ?? j.thread_metadata?.subscribers_count ?? '?'), kv('Créée', date(Number(j.creation_time || j.thread_metadata?.creation_time))), kv('Vérifiée', j.verification === 'VERIFIED' || j.thread_metadata?.verification === 'VERIFIED' ? 'oui' : 'non'), '', String(j.description || j.thread_metadata?.description?.text || '').slice(0, 300)]));
}) });
M('metagroupe', { sub: 'Liens', aliases: ['infogid'], group: true, desc: 'Identifiant, créateur et date de création du groupe', run: (c) => c.reply(card('🕸️', c.meta.subject, [kv('ID', c.jid), kv('Créateur', c.meta.owner ? '+' + numOf(c.meta.owner) : '?'), kv('Créé', date(c.meta.creation)), kv('Admins', c.meta.participants.filter((p) => p.admin).length), kv('Membres', c.meta.participants.length)])) });
M('confidentialite', { sub: 'Compte', owner: true, aliases: ['privacysettings'], desc: 'Tes réglages de confidentialité WhatsApp actuels', run: safe(async (c) => {
  const p = await c.sock.fetchPrivacySettings(true);
  await c.reply(card('🔒', 'Confidentialité', Object.entries(p).map(([k, v]) => kv(k, v))));
}) });
M('mesgroupes', { sub: 'Compte', owner: true, desc: 'Résumé de tes groupes : nombre, où tu es admin', run: safe(async (c) => {
  const g = Object.values(await c.sock.groupFetchAllParticipating()), me = numOf(c.ownerJid), adm = g.filter((x) => x.participants.some((p) => [p.id, p.phoneNumber, p.lid].filter(Boolean).map(numOf).includes(me) && p.admin));
  await c.reply(card('🕸️', 'Mes groupes', [kv('Total', g.length), kv('Admin dans', adm.length), kv('Le plus grand', g.sort((a, b) => b.participants.length - a.participants.length)[0]?.subject + ' (' + (g[0]?.participants.length || 0) + ')')]));
}) });
