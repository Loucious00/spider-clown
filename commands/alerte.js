// ============================================================
//  🚨 Alertes — signaler un bug du bot, ou signaler un utilisateur
//  qui harcèle, pour que les admins/le proprio puissent agir vite.
// ============================================================
import { cmd } from '../lib/core.js';
import config from '../config.js';
import { numOf, jidOf, duration, first } from '../lib/helpers.js';
import { ok, err, MSG } from '../lib/theme.js';
import { card, kv } from '../lib/ui.js';

const A = (name, o) => cmd({ cat: 'alerte', ...o, name });
const nextId = (c, key) => { const n = c.db.data[key]++; c.db.save(); return n; };
const age = (t) => duration(Date.now() - t) + ' plus tôt';

// ============================================================
//  🐞 Bugs — remonter un problème technique au proprio
// ============================================================
A('bug', { sub: 'Bugs', open: true, aliases: ['signalerbug', 'bugreport'], desc: 'Signale un bug du bot au proprio (reçois un numéro de ticket)', usage: 'description du problème', run: async (c) => {
  if (!c.text) return c.reply('🐞 Décris le problème : *.bug la commande .meteo ne répond pas*');
  const id = nextId(c, 'nextBugId');
  const ticket = { id, by: c.num, chat: c.jid, chatName: c.isGroup ? c.meta?.subject : 'privé', text: c.text, at: Date.now(), status: 'ouvert' };
  c.db.data.bugs.push(ticket); c.db.save();
  await c.sock.sendMessage(c.ownerJid, { text: card('🐞', `Bug #${id}`, [kv('De', '@' + c.num), kv('Chat', ticket.chatName), ticket.text], `.bugfermer ${id} pour clore`), mentions: [c.sender] }).catch(() => {});
  await c.reply(`${ok()}\n🐞 Ticket *#${id}* envoyé au proprio. Merci du signalement !`);
} });
A('bugs', { sub: 'Bugs', owner: true, aliases: ['bugsliste', 'bugsouverts'], desc: 'Liste les tickets de bug ouverts', run: (c) => {
  const l = c.db.data.bugs.filter((b) => b.status === 'ouvert');
  c.reply(l.length ? card('🐞', `${l.length} bug(s) ouvert(s)`, l.map((b) => `#${b.id} · ${age(b.at)} · @${b.by}\n   ${first(b.text, 60)}`), '.bugvoir <id> · .bugfermer <id>') : '🕸️ Aucun bug ouvert. La toile tient bon.');
} });
A('bugvoir', { sub: 'Bugs', owner: true, desc: 'Détail d’un ticket de bug', usage: 'numéro', run: (c) => {
  const b = c.db.data.bugs.find((x) => x.id === Number(c.args[0])); if (!b) return c.reply(MSG.args);
  c.reply(card('🐞', `Bug #${b.id}`, [kv('Statut', b.status), kv('De', '@' + b.by), kv('Chat', b.chatName), kv('Date', new Date(b.at).toLocaleString('fr-FR')), '', b.text]), { mentions: [jidOf(b.by)] });
} });
A('bugfermer', { sub: 'Bugs', owner: true, aliases: ['bugresolu', 'bugclose'], desc: 'Marque un ticket de bug comme résolu', usage: 'numéro', run: async (c) => {
  const b = c.db.data.bugs.find((x) => x.id === Number(c.args[0])); if (!b) return c.reply(MSG.args);
  b.status = 'fermé'; c.db.save();
  await c.sock.sendMessage(jidOf(b.by), { text: `${ok()}\n🐞 Ton signalement de bug *#${b.id}* a été corrigé ou traité. Merci !` }).catch(() => {});
  c.reply(ok());
} });
A('bugrouvrir', { sub: 'Bugs', owner: true, desc: 'Rouvre un ticket de bug fermé par erreur', usage: 'numéro', run: (c) => { const b = c.db.data.bugs.find((x) => x.id === Number(c.args[0])); if (!b) return c.reply(MSG.args); b.status = 'ouvert'; c.db.save(); c.reply(ok()); } });

// ============================================================
//  🚫 Signalements — un membre qui harcèle ou pose problème
// ============================================================
function reasonFrom(c, target) {
  const n = numOf(target);
  return c.args.filter((a) => a.replace('@', '') !== n && !/^\+?\d{8,15}$/.test(a.replace('@', ''))).join(' ').trim() || '(aucune raison précisée)';
}
function openReportsAgainst(c, chat, targetNum) {
  const windowMs = config.reportWindowHours * 3600 * 1000;
  return c.db.data.reports.filter((r) => r.chat === chat && r.target === targetNum && r.status === 'ouvert' && Date.now() - r.at < windowMs);
}
async function autoEscalate(c, target) {
  const n = numOf(target);
  if (!c.isGroup || c.adminNums.has(n)) return;
  const open = openReportsAgainst(c, c.jid, n);
  if (open.length < config.reportLimit) return;
  for (const r of open) r.status = 'auto-traité';
  c.db.save();
  if (c.isBotAdmin && !c.chat.muted.includes(n)) {
    c.chat.muted.push(n); c.db.save();
    await c.here(`🚨 @${n} a reçu *${open.length} signalements* en ${config.reportWindowHours} h : je le musèle automatiquement en attendant la décision d’un admin.\n_Lever avec *.demuseler @membre*._`, { mentions: [target] });
  } else {
    await c.here(`🚨 @${n} a reçu *${open.length} signalements* en ${config.reportWindowHours} h. Un admin devrait y jeter un œil : *.signalements*`, { mentions: [target] });
  }
}

A('signalermembre', { sub: 'Signalements', open: true, aliases: ['signaleruser', 'report', 'denoncer'], desc: 'Signale un membre qui harcèle ou pose problème (confidentiel : va aux admins et au proprio)', usage: '@membre [raison]', run: async (c) => {
  const target = c.targets()[0]; if (!target) return c.reply('🚨 Mentionne ou réponds à la personne à signaler : *.signalermembre @membre harcèlement*');
  if (numOf(target) === c.num) return c.reply('🤡 On ne peut pas se signaler soi-même (quoique, ça serait un sacré scoop).');
  const id = nextId(c, 'nextReportId');
  const report = { id, chat: c.jid, chatName: c.isGroup ? c.meta?.subject : 'privé', reporter: c.num, target: numOf(target), reason: reasonFrom(c, target), proof: c.quotedText || '', at: Date.now(), status: 'ouvert' };
  c.db.data.reports.push(report); c.db.save();
  const detail = card('🚨', `Signalement #${id}`, [kv('Contre', '@' + report.target), kv('Par', '@' + report.reporter), kv('Chat', report.chatName), kv('Raison', report.reason), report.proof ? kv('Message cité', first(report.proof, 200)) : ''].filter(Boolean), '.signaltraiter ' + id + ' avertir|museler|expulser|ignorer');
  await c.sock.sendMessage(c.ownerJid, { text: detail, mentions: [jidOf(report.target), jidOf(report.reporter)] }).catch(() => {});
  if (c.isGroup) for (const n of [...c.adminNums]) if (n !== c.botNum) await c.sock.sendMessage(jidOf(n), { text: detail, mentions: [jidOf(report.target), jidOf(report.reporter)] }).catch(() => {});
  await c.reply(`${ok()}\n🚨 Signalement enregistré discrètement (n°${id}). Les admins vont être prévenus.`);
  await autoEscalate(c, target);
} });
A('signalements', { sub: 'Signalements', admin: true, group: true, aliases: ['listesignalements', 'reports'], desc: 'Liste les signalements ouverts dans ce groupe', run: (c) => {
  const l = c.db.data.reports.filter((r) => r.chat === c.jid && r.status === 'ouvert');
  c.reply(l.length ? card('🚨', `${l.length} signalement(s) ouvert(s)`, l.map((r) => `#${r.id} · contre @${r.target} · par @${r.reporter}\n   ${first(r.reason, 50)}`), '.signalementvoir <id> · .signaltraiter <id> …') : '🕸️ Aucun signalement en attente ici.', { mentions: l.flatMap((r) => [jidOf(r.target), jidOf(r.reporter)]) });
} });
A('signalementvoir', { sub: 'Signalements', admin: true, group: true, desc: 'Détail d’un signalement', usage: 'numéro', run: (c) => {
  const r = c.db.data.reports.find((x) => x.id === Number(c.args[0]) && x.chat === c.jid); if (!r) return c.reply(MSG.args);
  c.reply(card('🚨', `Signalement #${r.id}`, [kv('Statut', r.status), kv('Contre', '@' + r.target), kv('Par', '@' + r.reporter), kv('Date', new Date(r.at).toLocaleString('fr-FR')), kv('Raison', r.reason), r.proof ? kv('Message cité', r.proof) : ''].filter(Boolean)), { mentions: [jidOf(r.target), jidOf(r.reporter)] });
} });
A('signaltraiter', { sub: 'Signalements', admin: true, group: true, aliases: ['traitersignalement'], desc: 'Traite un signalement : ignorer, avertir, museler ou expulser la personne visée', usage: 'numéro ignorer|avertir|museler|expulser', run: async (c) => {
  const r = c.db.data.reports.find((x) => x.id === Number(c.args[0]) && x.chat === c.jid); if (!r) return c.reply(MSG.args);
  const action = (c.args[1] || '').toLowerCase(); const jid = jidOf(r.target);
  if (!['ignorer', 'avertir', 'museler', 'expulser'].includes(action)) return c.reply('🤡 Choisis une action : *ignorer*, *avertir*, *museler* ou *expulser*.');
  if (c.adminNums.has(r.target) && action !== 'ignorer') return c.reply('🕸️ Cette personne est admin : retire-lui d’abord le rôle si tu veux agir.');
  if (action === 'avertir') { const w = (c.chat.warns[r.target] = (c.chat.warns[r.target] || 0) + 1); await c.here(`⚠️ @${r.target} avertissement *${w}/${config.warnLimit}* (signalement traité)`, { mentions: [jid] }); if (w >= config.warnLimit && c.isBotAdmin) { await c.sock.groupParticipantsUpdate(c.jid, [jid], 'remove').catch(() => {}); delete c.chat.warns[r.target]; } }
  else if (action === 'museler') { if (!c.isBotAdmin) return c.reply(MSG.botAdmin); if (!c.chat.muted.includes(r.target)) c.chat.muted.push(r.target); await c.here(`🤐 @${r.target} muselé (signalement traité).`, { mentions: [jid] }); }
  else if (action === 'expulser') { if (!c.isBotAdmin) return c.reply(MSG.botAdmin); await c.sock.groupParticipantsUpdate(c.jid, [jid], 'remove').catch(() => {}); await c.here(`🚪 @${r.target} expulsé (signalement traité).`, { mentions: [jid] }); }
  r.status = action === 'ignorer' ? 'ignoré' : 'traité'; r.action = action; c.db.save();
  await c.reply(ok());
} });
A('signalementsglobal', { sub: 'Signalements', owner: true, aliases: ['reportsglobal'], desc: 'Vue d’ensemble de tous les signalements (tous groupes)', run: (c) => {
  const l = c.db.data.reports.filter((r) => r.status === 'ouvert');
  c.reply(l.length ? card('🚨', `${l.length} signalement(s) ouvert(s) au total`, l.map((r) => `#${r.id} · ${r.chatName} · contre @${r.target}`)) : '🕸️ Aucun signalement en attente, nulle part.', { mentions: l.map((r) => jidOf(r.target)) });
} });
