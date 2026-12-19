import { cmd } from '../lib/core.js';
import { GUARDS, GUARD_PACK } from '../lib/guards.js';
import { numOf } from '../lib/helpers.js';
import { findQuotedViewOnce, kindFr, NOKEYS_HELP } from '../lib/viewonce.js';
import { deliverViewOnce } from '../lib/engine.js';
import { ok, MSG } from '../lib/theme.js';

const B = (name, o) => cmd({ cat: 'bouclier', sub: o.sub || 'Protections', ...o, name });
const onOff = (v) => (v ? '✅ ON' : '❌ OFF');
const parse = (a) => (/^(on|oui|1|active|activer)$/i.test(a || '') ? true : /^(off|non|0|desactive|desactiver)$/i.test(a || '') ? false : null);

// ---------- Une commande par protection ----------
for (const [name, [desc]] of Object.entries(GUARDS)) {
  B(name, {
    group: true, admin: true, sub: 'Protections de groupe', desc, usage: 'on|off', premium: ['antitoxic', 'antimotinterdit', 'antiblocvv'].includes(name),
    run: (c) => {
      const v = parse(c.args[0]);
      if (v === null) return c.reply(`🛡️ *${name}* : ${onOff(c.chat.guards[name])}\n${desc}\nUsage : *.${name} on|off*` + (c.isBotAdmin ? '' : '\n⚠️ Je ne suis pas admin : je préviendrai mais ne supprimerai pas.'));
      c.chat.guards[name] = v; c.db.save();
      c.reply(`${ok()}\n🛡️ *${name}* : ${onOff(v)}`);
    },
  });
}

B('bouclier', { group: true, sub: 'Contrôle', desc: 'État de toutes les protections du groupe', run: (c) => {
  const lines = Object.keys(GUARDS).map((k) => `${c.chat.guards[k] ? '✅' : '▫️'} ${k}`);
  c.reply('🛡️ *Sens d’Araignée — ce groupe*\n' + lines.join('\n') + `\n\n🕷️ Anti vue unique : ${onOff(c.chat.antivv || c.db.data.global.antivvAll)}\n🗑️ Anti suppression : ${onOff(c.chat.antisuppr || c.db.data.global.antisupprAll)}\n✏️ Anti modification : ${onOff(c.chat.antiedit || c.db.data.global.antieditAll)}`);
} });
B('activer', { group: true, admin: true, sub: 'Contrôle', desc: 'Active une protection par son nom', usage: 'antilink', run: (c) => {
  const k = (c.args[0] || '').toLowerCase(); if (!GUARDS[k]) return c.reply('🤡 Protection inconnue. Tape *.bouclier*.');
  c.chat.guards[k] = true; c.db.save(); c.reply(`${ok()} *${k}* activée.`);
} });
B('desactiver', { group: true, admin: true, sub: 'Contrôle', desc: 'Désactive une protection par son nom', usage: 'antilink', run: (c) => {
  const k = (c.args[0] || '').toLowerCase(); if (!GUARDS[k]) return c.reply('🤡 Protection inconnue. Tape *.bouclier*.');
  c.chat.guards[k] = false; c.db.save(); c.reply(`${ok()} *${k}* coupée.`);
} });
B('packsecurite', { group: true, admin: true, sub: 'Contrôle', desc: 'Active le pack de base : ' + GUARD_PACK.join(', '), run: (c) => {
  GUARD_PACK.forEach((k) => (c.chat.guards[k] = true)); c.db.save(); c.reply(`${ok()} Pack activé : ${GUARD_PACK.join(', ')}`);
} });
B('toutdesactiver', { group: true, admin: true, sub: 'Contrôle', desc: 'Coupe toutes les protections du groupe', run: (c) => { c.chat.guards = {}; c.db.save(); c.reply(ok()); } });
B('limitewarn', { owner: true, sub: 'Contrôle', desc: 'Rappelle la limite d’avertissements (config.js)', run: async (c) => c.reply(`⚠️ Limite actuelle : ${(await import('../config.js')).default.warnLimit} avertissements avant éjection. Modifie *warnLimit* dans config.js.`) });

// ---------- Anti vue unique ----------
const VV = 'Anti vue unique';
B('antivv', {
  sub: VV, desc: 'Capture les vues uniques de CE chat (groupe ou privé)', usage: 'on|off',
  run: (c) => {
    const v = parse(c.args[0]);
    if (v === null) return c.reply(`🕷️ Anti vue unique ici : ${onOff(c.chat.antivv)} · partout : ${onOff(c.db.data.global.antivvAll)}\nDestination : *${c.db.data.global.antivvTarget}*\nUsage : *.antivv on|off*`);
    if (c.isGroup && !c.isAdmin && !c.isOwner) return c.reply(MSG.admin);
    c.chat.antivv = v; c.db.save(); c.reply(`${ok()}\n🕷️ Anti vue unique : ${onOff(v)}`);
  },
});
B('antivvtout', { owner: true, sub: VV, desc: 'Anti vue unique PARTOUT : tous les groupes et conversations privées', usage: 'on|off', run: (c) => {
  const v = parse(c.args[0]); const g = c.db.data.global;
  if (v === null) return c.reply(`🕷️ Anti vue unique partout : ${onOff(g.antivvAll)}`);
  g.antivvAll = v; c.db.save(); c.reply(`${ok()}\n🕷️ Anti vue unique partout : ${onOff(v)}`);
} });
B('antivvcible', { owner: true, sub: VV, desc: 'Où envoyer les vues uniques capturées', usage: 'owner|chat|both', run: (c) => {
  const v = (c.args[0] || '').toLowerCase(); const map = { owner: 'owner', moi: 'owner', chat: 'chat', ici: 'chat', both: 'both', tout: 'both' };
  if (!map[v]) return c.reply(`🕷️ Cible actuelle : *${c.db.data.global.antivvTarget}*\nUsage : *.antivvcible owner|chat|both*\n• owner : dans ta conversation privée avec le bot\n• chat : dans la conversation d’origine\n• both : les deux`);
  c.db.data.global.antivvTarget = map[v]; c.db.save(); c.reply(ok());
} });
B('antivvmoi', { owner: true, sub: VV, desc: 'Capturer aussi tes propres vues uniques envoyées', usage: 'on|off', run: (c) => {
  const v = parse(c.args[0]); if (v === null) return c.reply(`Mes propres vues uniques : ${onOff(c.db.data.global.antivvMe)}`);
  c.db.data.global.antivvMe = v; c.db.save(); c.reply(ok());
} });
B('antivvgroupes', { premium: true, owner: true, sub: VV, desc: 'Active l’anti vue unique dans tous les groupes déjà connus', run: (c) => {
  let n = 0; for (const [jid, ch] of Object.entries(c.db.data.chats)) if (jid.endsWith('@g.us')) { ch.antivv = true; n++; }
  c.db.save(); c.reply(`${ok()} ${n} groupe(s) protégé(s).`);
} });
B('antivvprives', { premium: true, owner: true, sub: VV, desc: 'Active l’anti vue unique dans toutes les conversations privées connues', run: (c) => {
  let n = 0; for (const [jid, ch] of Object.entries(c.db.data.chats)) if (jid.endsWith('@s.whatsapp.net')) { ch.antivv = true; n++; }
  c.db.save(); c.reply(`${ok()} ${n} conversation(s) privée(s).`);
} });
// Récupère la vue unique visée par la commande (réponse à un message) et la renvoie vers `to`.
// Explique toujours pourquoi quand ça ne marche pas, au lieu de se taire.
async function revealQuoted(c, name, to) {
  const info = c.info;
  const { found, reason, kind } = findQuotedViewOnce(c, info);
  if (!found) {
    if (reason === 'noquote') return c.reply(`🕷️ Réponds à une vue unique avec *.${name}* (depuis ton téléphone).`);
    if (reason === 'notmedia') return c.reply('🕷️ Le message auquel tu réponds n’est ni une vue unique, ni un média.');
    return c.reply(`📵 Cette vue unique (${kindFr(kind)}) n’est pas lisible par le bot.\n${NOKEYS_HELP}`);
  }
  const from = numOf(info.quotedParticipant || (c.isGroup ? '' : c.jid)) || '?';
  try {
    const header = `🕷️ *Vue unique révélée*\n👤 @${from}\n💬 ${c.isGroup ? c.meta?.subject || c.jid : 'conversation privée'}`;
    await deliverViewOnce(c.sock, found, [to], { header, mentions: info.quotedParticipant ? [info.quotedParticipant] : [] });
    c.db.data.vvLog.push({ kind: found.kind, from, chat: c.isGroup ? c.meta?.subject || c.jid : 'privé', t: Date.now() });
    c.db.data.vvLog = c.db.data.vvLog.slice(-200); c.db.save();
    return true;
  } catch (e) {
    return c.reply(`⚠️ Impossible de récupérer cette vue unique : ${String(e.message).slice(0, 160)}\n\n${NOKEYS_HELP}`);
  }
}
B('vv', {
  aliases: ['reveler', 'readvo'], sub: VV, desc: 'Révèle la vue unique à laquelle tu réponds, dans ce chat',
  run: async (c) => { if (await revealQuoted(c, 'vv', c.dest()) && c.isGroup) await c.react('🕷️'); },
});
B('vvmoi', {
  aliases: ['vv2'], sub: VV, desc: 'Envoie la vue unique ciblée dans ton privé (discret)',
  run: async (c) => { if (await revealQuoted(c, 'vvmoi', c.ownerJid) && c.isGroup) await c.react('🕸️'); },
});
B('vvreponse', { owner: true, sub: VV, desc: 'Ta réponse à une vue unique (depuis ton téléphone) la copie dans ton privé', usage: 'on|off', run: (c) => {
  const v = parse(c.args[0]); const g = c.db.data.global;
  if (v === null) return c.reply(`🕷️ Capture par réponse : ${onOff(g.vvReply)}\nQuand c’est actif, répondre à une vue unique (n’importe quel message) la copie dans ton privé.\nUsage : *.vvreponse on|off*`);
  g.vvReply = v; c.db.save(); c.reply(`${ok()}\n🕷️ Capture par réponse : ${onOff(v)}`);
} });
B('vvhistorique', { owner: true, sub: VV, desc: 'Dernières vues uniques capturées', usage: '[nombre]', run: (c) => {
  const n = Math.min(Number(c.args[0]) || 10, 30), l = c.db.data.vvLog.slice(-n).reverse();
  c.reply(l.length ? '🕷️ *Vues uniques capturées*\n' + l.map((v, i) => `${i + 1}. ${v.kind} · @${v.from} · ${v.chat} · ${new Date(v.t).toLocaleString('fr-FR')}`).join('\n') : '🕸️ Rien capturé pour l’instant.', { mentions: l.map((v) => v.from + '@s.whatsapp.net') });
} });
B('vvvider', { owner: true, sub: VV, desc: 'Efface l’historique des vues uniques', run: (c) => { c.db.data.vvLog = []; c.db.save(); c.reply(ok()); } });
B('vvstats', { owner: true, sub: VV, desc: 'Nombre de vues uniques capturées', run: (c) => c.reply(`🕷️ ${c.db.data.vvLog.length} vue(s) unique(s) dans l’historique.`) });
B('vvstatut', { sub: VV, desc: 'État de l’anti vue unique', run: (c) => c.reply(`🕷️ *Anti vue unique*\nCe chat : ${onOff(c.chat.antivv)}\nPartout : ${onOff(c.db.data.global.antivvAll)}\nMes propres envois : ${onOff(c.db.data.global.antivvMe)}\nCapture par réponse : ${onOff(c.db.data.global.vvReply)}\nDestination : ${c.db.data.global.antivvTarget}`) });

// ---------- Anti suppression / anti modification ----------
B('antisuppr', { sub: 'Anti suppression', desc: 'Révèle les messages supprimés de ce chat', usage: 'on|off', run: (c) => {
  const v = parse(c.args[0]); if (v === null) return c.reply(`🗑️ Anti suppression ici : ${onOff(c.chat.antisuppr)}`);
  if (c.isGroup && !c.isAdmin && !c.isOwner) return c.reply(MSG.admin);
  c.chat.antisuppr = v; c.db.save(); c.reply(`${ok()}\n🗑️ ${onOff(v)}`);
} });
B('antisupprtout', { owner: true, sub: 'Anti suppression', desc: 'Anti suppression partout', usage: 'on|off', run: (c) => {
  const v = parse(c.args[0]); if (v === null) return c.reply(`🗑️ Partout : ${onOff(c.db.data.global.antisupprAll)}`);
  c.db.data.global.antisupprAll = v; c.db.save(); c.reply(`${ok()}\n🗑️ ${onOff(v)}`);
} });
B('antiedit', { sub: 'Anti suppression', desc: 'Révèle le texte original des messages modifiés', usage: 'on|off', run: (c) => {
  const v = parse(c.args[0]); if (v === null) return c.reply(`✏️ Anti modification ici : ${onOff(c.chat.antiedit)}`);
  if (c.isGroup && !c.isAdmin && !c.isOwner) return c.reply(MSG.admin);
  c.chat.antiedit = v; c.db.save(); c.reply(`${ok()}\n✏️ ${onOff(v)}`);
} });
B('antiedittout', { owner: true, sub: 'Anti suppression', desc: 'Anti modification partout', usage: 'on|off', run: (c) => {
  const v = parse(c.args[0]); if (v === null) return c.reply(`✏️ Partout : ${onOff(c.db.data.global.antieditAll)}`);
  c.db.data.global.antieditAll = v; c.db.save(); c.reply(`${ok()}\n✏️ ${onOff(v)}`);
} });

// ---------- Liste noire / accès ----------
B('bannir', { owner: true, sub: 'Accès', desc: 'Interdit à un utilisateur d’utiliser le bot', usage: '@user', run: (c) => {
  const t = c.targets().map(numOf).filter(Boolean); if (!t.length) return c.reply(MSG.args);
  for (const n of t) if (!c.db.data.banned.includes(n)) c.db.data.banned.push(n); c.db.save(); c.reply(ok());
} });
B('debannir', { owner: true, sub: 'Accès', desc: 'Autorise de nouveau un utilisateur', usage: '@user', run: (c) => {
  const t = c.targets().map(numOf); c.db.data.banned = c.db.data.banned.filter((n) => !t.includes(n)); c.db.save(); c.reply(ok());
} });
B('listebannis', { owner: true, sub: 'Accès', desc: 'Utilisateurs bannis du bot', run: (c) => c.reply(c.db.data.banned.length ? '🚫 *Bannis*\n' + c.db.data.banned.map((n) => '• ' + n).join('\n') : '🕸️ Personne n’est banni.') });
