import { cmd } from '../lib/core.js';
import config from '../config.js';
import { numOf, jidOf, parseNum, pick, sleep } from '../lib/helpers.js';
import { ok, err, MSG } from '../lib/theme.js';

import { transfert } from '../lib/extras.js';

const G = (name, o) => cmd({ cat: 'toile', group: true, sub: o.sub || 'Gestion', ...o, name });
const A = (name, o) => G(name, { admin: true, botAdmin: true, ...o });
const mentionList = (jids) => jids.map((j) => '@' + numOf(j)).join(', ');
const swap = (c, jids, action, label) =>
  c.sock.groupParticipantsUpdate(c.jid, jids, action).then(() => c.reply(`${ok()}\n${label} : ${mentionList(jids)}`, { mentions: jids }));

// ---------- Membres ----------
A('balancer', {
  aliases: ['kick', 'ejecter'], sub: 'Membres', desc: 'Éjecte un membre', usage: '@membre ou réponse',
  run: async (c) => {
    const t = c.targets().filter((j) => !c.adminNums.has(numOf(j)) && numOf(j) !== c.botNum);
    if (!t.length) return c.reply('🕸️ Personne à balancer (ou ce sont des admins).');
    await swap(c, t, 'remove', 'Balancé');
  },
});
// Purge totale : destructrice et irréversible → demande une confirmation explicite avant d'agir (jamais au premier appel).
// Épargne par défaut le bot, le créateur du groupe, les admins et la personne qui lance la commande ; « tous » inclut aussi les admins.
A('purger', {
  aliases: ['vidergroupe', 'kickall', 'clearmembres'], sub: 'Membres',
  desc: 'Éjecte tous les membres du groupe (épargne par défaut toi, les admins, le créateur et le bot). Irréversible : demande confirmation',
  usage: 'confirmer [tous]',
  run: async (c) => {
    const tous = /\btous\b/i.test(c.text || '');
    const keep = new Set([c.botNum, c.num, ...(c.meta.owner ? [numOf(c.meta.owner)] : []), ...(!tous ? [...c.adminNums] : [])]);
    const cibles = c.meta.participants.filter((p) => !keep.has(numOf(p.phoneNumber || p.id)));
    if (!cibles.length) return c.reply('🕸️ Personne à purger : il ne reste que toi, les admins, le créateur et le bot.');
    if (!/\bconfirmer\b/i.test(c.text || '')) {
      return c.reply(
        `⚠️ *Purge totale de « ${c.meta.subject} »*\n${cibles.length} membre(s) seraient éjectés sur ${c.meta.participants.length}.\n` +
        `Épargnés : toi, le bot, le créateur${tous ? '' : ', les admins'}.\nIrréversible — aucun moyen de les rajouter d’un coup après coup.\n\n` +
        `Pour confirmer : *${c.prefix}purger confirmer*${tous ? '' : `\nPour inclure aussi les admins : *${c.prefix}purger confirmer tous*`}`
      );
    }
    await c.reply(`🕸️ Purge de ${cibles.length} membre(s) en cours… (par petits groupes, pour ne pas faire flaguer le bot)`);
    const jids = cibles.map((p) => p.id);
    const SIZE = 25;
    let viré = 0, refusé = 0;
    for (let i = 0; i < jids.length; i += SIZE) {
      const lot = jids.slice(i, i + SIZE);
      try {
        const res = await c.sock.groupParticipantsUpdate(c.jid, lot, 'remove');
        viré += res.filter((r) => String(r.status) === '200').length;
        refusé += res.filter((r) => String(r.status) !== '200').length;
      } catch { refusé += lot.length; }
      if (i + SIZE < jids.length) await sleep(1200);
    }
    c.reply(`${ok()}\n🕸️ ${viré} membre(s) éjecté(s)${refusé ? `, ${refusé} resté(s) (admins protégés par WhatsApp ou erreur réseau)` : ''}. La toile est nettoyée.`);
  },
});
A('inviter', {
  aliases: ['add', 'ajouter'], sub: 'Membres', desc: 'Ajoute un numéro au groupe', usage: '33612345678',
  run: async (c) => {
    const nums = c.args.map(numOf).filter((n) => n.length >= 8);
    if (!nums.length) return c.reply('🤡 Donne-moi un numéro au format international.');
    const res = await c.sock.groupParticipantsUpdate(c.jid, nums.map(jidOf), 'add');
    const bad = res.filter((r) => String(r.status) !== '200').length;
    c.reply(bad ? `🕸️ ${nums.length - bad} ajouté(s), ${bad} refusé(s) (vie privée ou numéro invalide).` : ok());
  },
});
A('promouvoir', {
  aliases: ['promote', 'admin'], sub: 'Membres', desc: 'Passe un membre admin', usage: '@membre',
  run: async (c) => {
    const t = c.targets();
    if (!t.length) return c.reply(MSG.args);
    await swap(c, t, 'promote', 'Nouvel admin');
  },
});
A('destituer', {
  aliases: ['demote', 'retireradmin'], sub: 'Membres', desc: 'Retire le rôle admin', usage: '@admin',
  run: async (c) => {
    const t = c.targets();
    if (!t.length) return c.reply(MSG.args);
    await swap(c, t, 'demote', 'Plus admin');
  },
});
G('quisuisje', { sub: 'Membres', desc: 'Dit si tu es admin', run: (c) => c.reply(c.isAdmin ? '🕷️ Admin, oui. Respect.' : '🤡 Simple membre. C’est déjà pas mal.') });
G('membres', { aliases: ['members', 'listemembres'], sub: 'Membres', desc: 'Liste les membres (en plusieurs messages si le groupe est gros : jusqu’à 1 500 membres)', run: async (c) => {
  const ps = c.meta.participants, SIZE = 200;
  for (let i = 0; i < ps.length; i += SIZE) {
    const part = ps.slice(i, i + SIZE);
    await c.reply((i === 0 ? `👥 *${ps.length} membres*\n` : `👥 _suite (${i + 1}–${i + part.length})_\n`) + part.map((p, k) => `${i + k + 1}. @${numOf(p.phoneNumber || p.id)}`).join('\n'), { mentions: part.map((p) => p.id) });
  }
} });
G('admins', { aliases: ['listadmins', 'listeadmins'], sub: 'Membres', desc: 'Liste les admins', run: (c) => {
  const a = c.meta.participants.filter((p) => p.admin);
  c.reply(`🕷️ *${a.length} admins*\n` + a.map((p, i) => `${i + 1}. @${numOf(p.phoneNumber || p.id)} ${p.admin === 'superadmin' ? '👑' : ''}`).join('\n'), { mentions: a.map((p) => p.id) });
} });
G('nonadmins', { sub: 'Membres', desc: 'Liste les membres non admins', run: (c) => {
  const a = c.meta.participants.filter((p) => !p.admin);
  c.reply(`🤡 *${a.length} membres simples*\n` + a.map((p, i) => `${i + 1}. @${numOf(p.phoneNumber || p.id)}`).join('\n'), { mentions: a.map((p) => p.id) });
} });
G('nbmembres', { aliases: ['count'], sub: 'Membres', desc: 'Nombre de membres', run: (c) => c.reply(`👥 ${c.meta.participants.length} membres dont ${c.meta.participants.filter((p) => p.admin).length} admins.`) });
G('proprio', { aliases: ['creator'], sub: 'Membres', desc: 'Créateur du groupe', run: (c) => c.reply(c.meta.owner ? `👑 Créateur : @${numOf(c.meta.owner)}` : '🕸️ Créateur inconnu.', { mentions: c.meta.owner ? [c.meta.owner] : [] }) });

// ---------- Appels ----------
A('appelgeneral', {
  aliases: ['tagall', 'everyone'], sub: 'Appels', desc: 'Mentionne tout le monde', usage: '[message]', admin: true, botAdmin: false,
  run: async (c) => {
    const ps = c.meta.participants, SIZE = 200, head = `📣 *${c.text || 'Appel général de la toile'}*`;
    for (let i = 0; i < ps.length; i += SIZE) {
      const part = ps.slice(i, i + SIZE);
      await c.reply(`${i === 0 ? head : `📣 _suite (${i + 1}–${i + part.length} sur ${ps.length})_`}\n\n` + part.map((p) => '🕸️ @' + numOf(p.phoneNumber || p.id)).join('\n'), { mentions: part.map((p) => p.id) });
    }
  },
});
// Téléportation vers un AUTRE groupe : chaque membre reçoit le lien et clique lui-même.
// Volontairement PAS d'ajout en masse automatique : WhatsApp bannit les comptes qui ajoutent des gens de force,
// et ajouter quelqu'un sans son accord n'est de toute façon pas ce qu'on veut faire ici.
A('teleporter', {
  aliases: ['migrer', 'inviteautregroupe'], sub: 'Appels',
  desc: 'Invite tout le monde à rejoindre un autre groupe (lien WhatsApp) : chacun clique pour rejoindre, personne n’est ajouté de force',
  usage: 'lien chat.whatsapp.com/… [message]',
  run: async (c) => {
    if (/^(auto|stop|statut)\b/i.test(c.text || '')) return transfert(c);
    const m = /chat\.whatsapp\.com\/([\w-]{10,})/.exec(c.text || '');
    if (!m) return c.reply(`🕸️ Donne le lien du groupe de destination : *${c.prefix}teleporter https://chat.whatsapp.com/… [message]*`);
    let nom = '';
    try { nom = (await c.sock.groupGetInviteInfo(m[1])).subject; } catch { /* lien invalide/expiré : on le signale ci-dessous */ }
    if (!nom) return c.reply('🕸️ Ce lien est invalide, expiré, ou mène à un groupe introuvable.');
    const msg = c.text.slice(c.text.indexOf(m[0]) + m[0].length).trim();
    const ps = c.meta.participants.filter((p) => numOf(p.phoneNumber || p.id) !== c.botNum);
    const SIZE = 200, head = `🕸️ *Téléportation vers « ${nom} »*\n${msg || 'La toile s’étend : rejoignez-nous là-bas aussi !'}\n🔗 ${m[0]}`;
    for (let i = 0; i < ps.length; i += SIZE) {
      const part = ps.slice(i, i + SIZE);
      await c.reply(`${i === 0 ? head : `🕸️ _suite (${i + 1}–${i + part.length} sur ${ps.length})_`}\n\n` + part.map((p) => '🕷️ @' + numOf(p.phoneNumber || p.id)).join('\n'), { mentions: part.map((p) => p.id) });
    }
  },
});
G('chuchoter', {
  aliases: ['hidetag', 'notif'], sub: 'Appels', desc: 'Mentionne tout le monde sans les afficher', usage: 'message', admin: true,
  run: (c) => c.send({ text: c.text || '🕷️', mentions: c.meta.participants.map((p) => p.id) }),
});
G('appeladmins', { aliases: ['tagadmins'], sub: 'Appels', desc: 'Mentionne les admins', admin: true, run: (c) => {
  const a = c.meta.participants.filter((p) => p.admin);
  c.reply(`🕷️ *${c.text || 'Les admins sont convoqués'}*\n` + a.map((p) => '• @' + numOf(p.phoneNumber || p.id)).join('\n'), { mentions: a.map((p) => p.id) });
} });
G('appelmembres', { aliases: ['tagmembres'], sub: 'Appels', desc: 'Mentionne les non-admins', admin: true, run: (c) => {
  const a = c.meta.participants.filter((p) => !p.admin);
  c.reply(`🤡 *${c.text || 'Les membres sont convoqués'}*\n` + a.map((p) => '• @' + numOf(p.phoneNumber || p.id)).join('\n'), { mentions: a.map((p) => p.id) });
} });
G('taguer', { aliases: ['tag'], sub: 'Appels', desc: 'Mentionne la personne visée', usage: '@membre texte', run: (c) => {
  const t = c.targets();
  if (!t.length) return c.reply(MSG.args);
  c.reply(`${mentionList(t)} ${c.text.replace(/@\d+/g, '').trim()}`, { mentions: t });
} });
G('tirermembre', { aliases: ['randomtag'], sub: 'Appels', desc: 'Tire un membre au hasard', run: (c) => {
  const p = pick(c.meta.participants);
  c.reply(`🎲 La toile a choisi : @${numOf(p.phoneNumber || p.id)}`, { mentions: [p.id] });
} });

// ---------- Réglages du groupe ----------
A('nommergroupe', { aliases: ['setname'], sub: 'Réglages', desc: 'Change le nom du groupe', usage: 'nom', run: async (c) => {
  if (!c.text) return c.reply(MSG.args);
  await c.sock.groupUpdateSubject(c.jid, c.text.slice(0, 100)); c.reply(ok());
} });
A('decrire', { aliases: ['setdesc'], sub: 'Réglages', desc: 'Change la description', usage: 'texte', run: async (c) => {
  await c.sock.groupUpdateDescription(c.jid, c.text || ''); c.reply(ok());
} });
A('lientoile', { aliases: ['link', 'lien'], sub: 'Réglages', desc: 'Lien d’invitation du groupe', run: async (c) => c.reply('🔗 https://chat.whatsapp.com/' + (await c.sock.groupInviteCode(c.jid))) });
A('nouveaulien', { aliases: ['revoke', 'reinitlien'], sub: 'Réglages', desc: 'Révoque l’ancien lien', run: async (c) => { await c.sock.groupRevokeInvite(c.jid); c.reply(ok() + '\nLe vieux lien est mort.'); } });
A('verrouiller', { aliases: ['lock'], sub: 'Réglages', desc: 'Seuls les admins modifient le groupe', run: async (c) => { await c.sock.groupSettingUpdate(c.jid, 'locked'); c.reply(ok()); } });
A('deverrouiller', { aliases: ['unlock'], sub: 'Réglages', desc: 'Tous les membres modifient le groupe', run: async (c) => { await c.sock.groupSettingUpdate(c.jid, 'unlocked'); c.reply(ok()); } });
A('silence', { aliases: ['close', 'fermer'], sub: 'Réglages', desc: 'Seuls les admins écrivent', run: async (c) => { await c.sock.groupSettingUpdate(c.jid, 'announcement'); c.reply('🤫 Silence dans la toile.'); } });
A('parole', { aliases: ['open', 'ouvrir'], sub: 'Réglages', desc: 'Tout le monde écrit', run: async (c) => { await c.sock.groupSettingUpdate(c.jid, 'not_announcement'); c.reply('🎤 La parole est libre.'); } });
A('photogroupe', { aliases: ['setppgroup'], sub: 'Réglages', desc: 'Change la photo du groupe (réponds à une image)', run: async (c) => {
  const m = await c.media(['image']); if (!m) return c.reply(MSG.media);
  await c.sock.updateProfilePicture(c.jid, m.buffer); c.reply(ok());
} });
A('supprimerphoto', { aliases: ['removepp'], sub: 'Réglages', desc: 'Retire la photo du groupe', run: async (c) => { await c.sock.removeProfilePicture(c.jid); c.reply(ok()); } });
A('ephemere24h', { sub: 'Réglages', desc: 'Messages éphémères 24 h', run: async (c) => { await c.sock.groupToggleEphemeral(c.jid, 86400); c.reply(ok()); } });
A('ephemere7j', { sub: 'Réglages', desc: 'Messages éphémères 7 jours', run: async (c) => { await c.sock.groupToggleEphemeral(c.jid, 604800); c.reply(ok()); } });
A('ephemere90j', { sub: 'Réglages', desc: 'Messages éphémères 90 jours', run: async (c) => { await c.sock.groupToggleEphemeral(c.jid, 7776000); c.reply(ok()); } });
A('ephemereoff', { sub: 'Réglages', desc: 'Désactive les messages éphémères', run: async (c) => { await c.sock.groupToggleEphemeral(c.jid, 0); c.reply(ok()); } });
A('approbation', { sub: 'Réglages', desc: 'Approbation des demandes d’adhésion', usage: 'on|off', run: async (c) => {
  const on = /^(on|oui|1)$/i.test(c.args[0] || ''); await c.sock.groupJoinApprovalMode(c.jid, on ? 'on' : 'off'); c.reply(ok() + (on ? ' Approbation activée.' : ' Approbation coupée.'));
} });
A('modeajout', { sub: 'Réglages', desc: 'Qui peut ajouter des membres', usage: 'admins|tous', run: async (c) => {
  const all = /^(tous|all)$/i.test(c.args[0] || ''); await c.sock.groupMemberAddMode(c.jid, all ? 'all_member_add' : 'admin_add'); c.reply(ok());
} });
A('demandes', { sub: 'Réglages', desc: 'Liste les demandes d’adhésion', run: async (c) => {
  const l = await c.sock.groupRequestParticipantsList(c.jid);
  c.reply(l.length ? '📥 *Demandes en attente*\n' + l.map((r, i) => `${i + 1}. @${numOf(r.jid || r.phone_number)}`).join('\n') : '🕸️ Aucune demande.', { mentions: l.map((r) => r.jid).filter(Boolean) });
} });
A('accepterdemandes', { sub: 'Réglages', desc: 'Accepte toutes les demandes', run: async (c) => {
  const l = await c.sock.groupRequestParticipantsList(c.jid);
  if (!l.length) return c.reply('🕸️ Aucune demande.');
  await c.sock.groupRequestParticipantsUpdate(c.jid, l.map((r) => r.jid), 'approve'); c.reply(`${ok()} ${l.length} accepté(s).`);
} });
A('refuserdemandes', { sub: 'Réglages', desc: 'Refuse toutes les demandes', run: async (c) => {
  const l = await c.sock.groupRequestParticipantsList(c.jid);
  if (!l.length) return c.reply('🕸️ Aucune demande.');
  await c.sock.groupRequestParticipantsUpdate(c.jid, l.map((r) => r.jid), 'reject'); c.reply(`${ok()} ${l.length} refusé(s).`);
} });
G('infogroupe', { aliases: ['groupinfo', 'gcinfo'], sub: 'Infos', desc: 'Fiche du groupe', run: (c) => {
  const m = c.meta;
  c.reply(`🕸️ *${m.subject}*\n👥 ${m.participants.length} membres · 🕷️ ${m.participants.filter((p) => p.admin).length} admins\n📅 Créé : ${m.creation ? new Date(m.creation * 1000).toLocaleDateString('fr-FR') : '?'}\n🔒 Infos modifiables par : ${m.restrict ? 'admins' : 'tous'}\n💬 Écriture : ${m.announce ? 'admins' : 'tous'}\n\n📝 ${m.desc || 'Pas de description'}`);
} });
G('idgroupe', { aliases: ['gid'], sub: 'Infos', desc: 'Identifiant du groupe', run: (c) => c.reply(c.jid) });
G('descgroupe', { sub: 'Infos', desc: 'Affiche la description', run: (c) => c.reply(c.meta.desc || '🕸️ Pas de description.') });
G('creation', { sub: 'Infos', desc: 'Date de création du groupe', run: (c) => c.reply('📅 ' + (c.meta.creation ? new Date(c.meta.creation * 1000).toLocaleString('fr-FR') : 'inconnue')) });
G('quitter', { aliases: ['leave'], sub: 'Infos', desc: 'Le bot quitte le groupe', owner: true, run: async (c) => { await c.reply('🕷️ Je file, salut la compagnie.'); await c.sock.groupLeave(c.jid); } });

// ---------- Messages ----------
A('supprimermsg', { aliases: ['del', 'delete'], sub: 'Messages', desc: 'Supprime le message ciblé (réponse)', run: async (c) => {
  if (!c.info?.quotedStanza) return c.reply(MSG.args);
  await c.sock.sendMessage(c.jid, { delete: { remoteJid: c.jid, fromMe: false, id: c.info.quotedStanza, participant: c.info.quotedParticipant } });
} });
A('epingler', { aliases: ['pin'], sub: 'Messages', desc: 'Épingle le message ciblé 7 jours', run: async (c) => {
  if (!c.info?.quotedStanza) return c.reply(MSG.args);
  await c.sock.sendMessage(c.jid, { pin: { remoteJid: c.jid, fromMe: false, id: c.info.quotedStanza, participant: c.info.quotedParticipant }, type: 1, time: 604800 }); c.reply(ok());
} });
A('desepingler', { aliases: ['unpin'], sub: 'Messages', desc: 'Désépingle le message ciblé', run: async (c) => {
  if (!c.info?.quotedStanza) return c.reply(MSG.args);
  await c.sock.sendMessage(c.jid, { pin: { remoteJid: c.jid, fromMe: false, id: c.info.quotedStanza, participant: c.info.quotedParticipant }, type: 2 }); c.reply(ok());
} });
G('sondage', { aliases: ['poll'], sub: 'Messages', desc: 'Crée un sondage', usage: 'Question | option1 | option2', admin: true, run: async (c) => {
  const [q, ...o] = c.text.split('|').map((s) => s.trim()).filter(Boolean);
  if (!q || o.length < 2) return c.reply('🤡 Format : *.sondage Question | option1 | option2*');
  await c.send({ poll: { name: q, values: o.slice(0, 12), selectableCount: 1 } });
} });
G('annonce', { premium: true, aliases: ['announce'], sub: 'Messages', desc: 'Annonce mise en forme', usage: 'texte', admin: true, run: (c) => c.send({ text: `📢 *ANNONCE*\n━━━━━━━━━━\n${c.text}\n━━━━━━━━━━\n🕷️ ${c.meta.subject}`, mentions: c.meta.participants.map((p) => p.id) }) });

// ---------- Accueil / règles ----------
G('bienvenue', { aliases: ['welcome'], sub: 'Accueil', desc: 'Active/coupe le message de bienvenue', usage: 'on|off', admin: true, run: (c) => {
  c.chat.welcome = /^(on|oui|1)$/i.test(c.args[0] || ''); c.db.save(); c.reply(`${ok()} Bienvenue : *${c.chat.welcome ? 'ON' : 'OFF'}*`);
} });
G('aurevoir', { aliases: ['goodbye'], sub: 'Accueil', desc: 'Active/coupe le message d’au revoir', usage: 'on|off', admin: true, run: (c) => {
  c.chat.bye = /^(on|oui|1)$/i.test(c.args[0] || ''); c.db.save(); c.reply(`${ok()} Au revoir : *${c.chat.bye ? 'ON' : 'OFF'}*`);
} });
G('textebienvenue', { aliases: ['setwelcome'], sub: 'Accueil', desc: 'Texte de bienvenue (@user #group #count #desc)', usage: 'texte', admin: true, run: (c) => {
  c.chat.welcomeText = c.text; c.db.save(); c.reply(ok());
} });
G('texteaurevoir', { aliases: ['setbye'], sub: 'Accueil', desc: 'Texte d’au revoir (@user #group #count)', usage: 'texte', admin: true, run: (c) => {
  c.chat.byeText = c.text; c.db.save(); c.reply(ok());
} });
G('regles', { aliases: ['rules'], sub: 'Accueil', desc: 'Affiche les règles du groupe', run: (c) => c.reply(c.chat.rules ? `📜 *Règles de ${c.meta.subject}*\n\n${c.chat.rules}` : '🕸️ Aucune règle définie. Un admin peut utiliser *.definirregles*.') });
G('definirregles', { aliases: ['setrules'], sub: 'Accueil', desc: 'Définit les règles', usage: 'texte', admin: true, run: (c) => { c.chat.rules = c.text; c.db.save(); c.reply(ok()); } });

// ---------- Avertissements ----------
G('avertir', { aliases: ['warn'], sub: 'Avertissements', desc: 'Avertit un membre', usage: '@membre [raison]', admin: true, run: async (c) => {
  const t = c.targets()[0]; if (!t) return c.reply(MSG.args);
  const n = numOf(t), w = (c.chat.warns[n] = (c.chat.warns[n] || 0) + 1); c.db.save();
  await c.reply(`⚠️ @${n} avertissement *${w}/${config.warnLimit}*`, { mentions: [t] });
  if (w >= config.warnLimit && c.isBotAdmin) { await c.sock.groupParticipantsUpdate(c.jid, [t], 'remove'); delete c.chat.warns[n]; c.db.save(); }
} });
G('avertissements', { aliases: ['warns'], sub: 'Avertissements', desc: 'Liste les avertissements', run: (c) => {
  const e = Object.entries(c.chat.warns); c.reply(e.length ? '⚠️ *Avertissements*\n' + e.map(([n, v]) => `• @${n} : ${v}`).join('\n') : '🕸️ Personne n’a été averti. Beau groupe.', { mentions: e.map(([n]) => jidOf(n)) });
} });
G('effacerwarn', { aliases: ['resetwarn', 'pardon'], sub: 'Avertissements', desc: 'Efface les avertissements d’un membre', usage: '@membre', admin: true, run: (c) => {
  const t = c.targets()[0]; if (!t) return c.reply(MSG.args); delete c.chat.warns[numOf(t)]; c.db.save(); c.reply(ok());
} });
G('effacertouswarn', { sub: 'Avertissements', desc: 'Efface tous les avertissements', admin: true, run: (c) => { c.chat.warns = {}; c.db.save(); c.reply(ok()); } });
G('museler', { aliases: ['mute'], sub: 'Avertissements', desc: 'Supprime tous les messages d’un membre', usage: '@membre', admin: true, botAdmin: true, run: (c) => {
  const t = c.targets().filter((j) => !c.adminNums.has(numOf(j))); if (!t.length) return c.reply(MSG.args);
  for (const j of t) if (!c.chat.muted.includes(numOf(j))) c.chat.muted.push(numOf(j)); c.db.save(); c.reply(`🤐 Muselé : ${mentionList(t)}`, { mentions: t });
} });
G('demuseler', { aliases: ['unmute'], sub: 'Avertissements', desc: 'Rend la parole à un membre', usage: '@membre', admin: true, run: (c) => {
  const t = c.targets(); c.chat.muted = c.chat.muted.filter((n) => !t.map(numOf).includes(n)); c.db.save(); c.reply(ok());
} });
G('listemuets', { sub: 'Avertissements', desc: 'Liste les membres mutés', run: (c) => c.reply(c.chat.muted.length ? '🤐 *Mutés*\n' + c.chat.muted.map((n) => '• @' + n).join('\n') : '🕸️ Personne n’est muselé.', { mentions: c.chat.muted.map(jidOf) }) });
G('motinterdit', { sub: 'Avertissements', desc: 'Gère les mots interdits du groupe', usage: 'add|del|liste mot', admin: true, run: (c) => {
  const [a, ...w] = c.args, word = w.join(' ').toLowerCase();
  if (a === 'add' && word) { c.chat.badwords.push(word); c.db.save(); return c.reply(ok()); }
  if (a === 'del' && word) { c.chat.badwords = c.chat.badwords.filter((x) => x !== word); c.db.save(); return c.reply(ok()); }
  c.reply('🚫 Mots interdits : ' + (c.chat.badwords.join(', ') || 'aucun') + '\nUsage : *.motinterdit add|del mot*');
} });
G('lienautorise', { sub: 'Avertissements', desc: 'Domaines autorisés malgré antilink', usage: 'add|del|liste domaine', admin: true, run: (c) => {
  const [a, d] = c.args;
  if (a === 'add' && d) { c.chat.links.push(d.toLowerCase()); c.db.save(); return c.reply(ok()); }
  if (a === 'del' && d) { c.chat.links = c.chat.links.filter((x) => x !== d.toLowerCase()); c.db.save(); return c.reply(ok()); }
  c.reply('🔗 Autorisés : ' + (c.chat.links.join(', ') || 'aucun'));
} });
G('blocpays', { sub: 'Avertissements', desc: 'Bloque les arrivants d’un indicatif (antifake)', usage: 'add|del|liste 212', admin: true, run: (c) => {
  const [a, p] = c.args;
  if (a === 'add' && p) { c.chat.fakeBlock.push(p.replace(/\D/g, '')); c.db.save(); return c.reply(ok()); }
  if (a === 'del' && p) { c.chat.fakeBlock = c.chat.fakeBlock.filter((x) => x !== p.replace(/\D/g, '')); c.db.save(); return c.reply(ok()); }
  c.reply('🌍 Indicatifs bloqués : ' + (c.chat.fakeBlock.join(', ') || 'aucun'));
} });

// ---------- Clan : bots & gestion des membres inactifs ----------
G('exclureinactifs', { premium: true, sub: 'Ménage', desc: 'Éjecte les membres sans message depuis N jours', usage: 'jours', admin: true, botAdmin: true, run: async (c) => {
  const d = parseNum(c.args[0]); if (!d || d < 7) return c.reply('🤡 Donne un nombre de jours (minimum 7).');
  const lim = Date.now() - d * 864e5;
  const t = c.meta.participants.filter((p) => !p.admin && numOf(p.id) !== c.botNum && (c.chat.lastSeen[numOf(p.id)] || 0) < lim && (c.chat.lastSeen[numOf(p.id)] !== undefined)).map((p) => p.id);
  if (!t.length) return c.reply('🕸️ Personne à exclure (je ne compte que les membres déjà vus par le bot).');
  await c.sock.groupParticipantsUpdate(c.jid, t, 'remove'); c.reply(`${ok()} ${t.length} inactif(s) évacué(s).`);
} });
G('verifiernumeros', { premium: true, sub: 'Ménage', desc: 'Compte les membres par indicatif pays', admin: true, run: (c) => {
  const m = {}; for (const p of c.meta.participants) { const n = numOf(p.phoneNumber || p.id); const k = n.slice(0, 2); m[k] = (m[k] || 0) + 1; }
  c.reply('🌍 *Indicatifs (2 chiffres)*\n' + Object.entries(m).sort((a, b) => b[1] - a[1]).map(([k, v]) => `+${k} : ${v}`).join('\n'));
} });
