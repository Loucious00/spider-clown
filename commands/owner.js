import fs from 'node:fs';
import path from 'node:path';
import { cmd, find } from '../lib/core.js';
import config from '../config.js';
import { numOf, jidOf, parseDuration, duration, sleep, first } from '../lib/helpers.js';
import { ok, err, MSG } from '../lib/theme.js';
import { card, kv } from '../lib/ui.js';
import { state } from '../lib/engine.js';


const O = (name, o) => cmd({ cat: 'owner', owner: true, ...o, name });

// ============================================================
//  🛠️ Modérateurs (pairmod) et accès élevé temporaire (sudo)
// ============================================================
O('pairmod', { sub: 'Accès', aliases: ['addmod', 'ajoutermod'], desc: 'Jumelle un numéro comme modérateur du bot : servi en mode discret, peut utiliser .sudo', usage: '@membre', run: (c) => {
  const t = c.targets().map(numOf).filter(Boolean); if (!t.length) return c.reply(MSG.args);
  let n = 0; for (const u of t) if (!c.db.data.mods.includes(u)) { c.db.data.mods.push(u); n++; } c.db.save();
  c.reply(`${ok()}\n🛠️ ${n} modérateur(s) jumelé(s) : ${t.map((u) => '@' + u).join(', ')}`, { mentions: t.map(jidOf) });
} });
O('unpairmod', { sub: 'Accès', aliases: ['delmod', 'retirermod'], desc: 'Retire l’accès modérateur à un numéro', usage: '@membre', run: (c) => {
  const t = c.targets().map(numOf); c.db.data.mods = c.db.data.mods.filter((n) => !t.includes(n)); c.db.save(); c.reply(ok());
} });
O('listemods', { sub: 'Accès', aliases: ['mods', 'listmods'], desc: 'Liste les modérateurs jumelés', run: (c) => {
  const l = c.db.data.mods; c.reply(l.length ? card('🛠️', 'Modérateurs', l.map((n) => '• @' + n)) : '🕸️ Aucun modérateur jumelé. *.pairmod @membre* pour en ajouter.', { mentions: l.map(jidOf) });
} });
// Commandes trop sensibles pour être relayées par .sudo, même par un modérateur de confiance.
// Codes de sortie : 0 = arrêt voulu (ne pas relancer) · autre = redémarrage (run.sh / pm2 / docker relancent)
const quit = (code, why) => (state.exit ? state.exit(code, why) : process.exit(code));
const SUDO_FORBIDDEN = new Set(['eteindre', 'shutdown', 'redemarrer', 'restart', 'sudo', 'pairmod', 'unpairmod', 'listemods']);
O('sudo', { sub: 'Accès', mod: true, owner: false, desc: 'Exécute une commande réservée au proprio ou aux admins avec ton accès modérateur', usage: 'commande [arguments]', run: async (c) => {
  if (!(c.isOwner || c.isMod)) return; // filet de sécurité si jamais appelée hors du routage normal
  const name = (c.args[0] || '').toLowerCase().replace(/^[.!/]/, '');
  if (!name) return c.reply('🔧 Format : *.sudo <commande> [arguments]* — ex : *.sudo expulser @membre*');
  if (SUDO_FORBIDDEN.has(name)) return c.reply('🔧 Cette commande est trop sensible pour passer par *.sudo* (demande au proprio directement).');
  const def = find(name); if (!def) return c.reply('🤡 Commande inconnue : ' + name);
  if (!def.owner && !def.admin && !def.botAdmin) return c.reply('🔧 Cette commande ne demande pas d’accès élevé : tape-la directement, *.sudo* est inutile ici.');
  const sub = Object.create(c);
  sub.args = c.args.slice(1);
  sub.text = c.text.split(/\s+/).slice(1).join(' ');
  sub.isOwner = true; sub.isAdmin = true; // élévation pour cette seule exécution, jamais enregistrée
  try { await def.run(sub); c.db.data.stats.commands++; c.db.save(); }
  catch (e) { await c.reply(`${err()}\n_${String(e.message).slice(0, 160)}_`); }
} });

O('ajouterpremium', { sub: 'Premium', aliases: ['addprem'], desc: 'Donne l’accès premium (durée optionnelle : 7j, 1sem, 12h…)', usage: '@user [durée]', run: (c) => {
  const t = c.targets().map(numOf).filter(Boolean); if (!t.length) return c.reply(MSG.args);
  const d = parseDuration(c.args.find((a) => /^\d+\s*[a-z]+$/i.test(a)) || ''); for (const n of t) c.db.data.premium[n] = d ? Date.now() + d : 0; c.db.save();
  c.reply(`👑 ${t.map((n) => '@' + n).join(', ')} : premium ${d ? 'pour ' + duration(d) : 'illimité'}`, { mentions: t.map(jidOf) });
} });
O('retirerpremium', { sub: 'Premium', aliases: ['delprem'], desc: 'Retire l’accès premium', usage: '@user', run: (c) => { for (const n of c.targets().map(numOf)) delete c.db.data.premium[n]; c.db.save(); c.reply(ok()); } });
O('listepremium', { sub: 'Premium', desc: 'Liste des utilisateurs premium', run: (c) => {
  const e = Object.entries(c.db.data.premium);
  c.reply(e.length ? card('👑', 'Premium', e.map(([n, x]) => `• @${n} — ${x ? 'jusqu’au ' + new Date(x).toLocaleDateString('fr-FR') : 'illimité'}`)) : '🕸️ Personne.', { mentions: e.map(([n]) => jidOf(n)) });
} });
O('nettoyerpremium', { sub: 'Premium', desc: 'Supprime les premium expirés', run: (c) => { const n = Date.now(); let k = 0; for (const [u, x] of Object.entries(c.db.data.premium)) if (x && x < n) { delete c.db.data.premium[u]; k++; } c.db.save(); c.reply(`${ok()} ${k} expiré(s) retiré(s).`); } });

O('changernom', { sub: 'Compte', aliases: ['setbotname'], desc: 'Change le nom du profil WhatsApp du bot', usage: 'nom', run: async (c) => { if (!c.text) return c.reply(MSG.args); await c.sock.updateProfileName(c.text.slice(0, 25)); c.reply(ok()); } });
O('changerbio', { sub: 'Compte', aliases: ['setbotbio'], desc: 'Change la bio du bot', usage: 'texte', run: async (c) => { await c.sock.updateProfileStatus(c.text.slice(0, 139)); c.reply(ok()); } });
O('changerphoto', { sub: 'Compte', aliases: ['setbotpp'], desc: 'Change la photo du bot (réponds à une image)', run: async (c) => {
  const m = await c.media(['image']); if (!m) return c.reply(MSG.media);
  const { profileJpeg } = await import('../lib/img.js');
  await c.sock.updateProfilePicture(c.ownerJid, await profileJpeg(m.buffer));
  c.reply(ok());
} });
O('retirerphoto', { sub: 'Compte', desc: 'Retire la photo du bot', run: async (c) => { await c.sock.removeProfilePicture(c.ownerJid); c.reply(ok()); } });
O('enligne', { sub: 'Compte', desc: 'Passe en ligne', run: async (c) => { await c.sock.sendPresenceUpdate('available'); c.reply(ok()); } });
O('horsligne', { sub: 'Compte', desc: 'Passe hors ligne', run: async (c) => { await c.sock.sendPresenceUpdate('unavailable'); c.reply(ok()); } });
O('bloquer', { sub: 'Compte', desc: 'Bloque un contact WhatsApp', usage: '@user', run: async (c) => { const t = c.targets(); if (!t.length) return c.reply(MSG.args); for (const j of t) await c.sock.updateBlockStatus(j, 'block'); c.reply(ok()); } });
O('debloquer', { sub: 'Compte', desc: 'Débloque un contact WhatsApp', usage: '@user', run: async (c) => { const t = c.targets(); if (!t.length) return c.reply(MSG.args); for (const j of t) await c.sock.updateBlockStatus(j, 'unblock'); c.reply(ok()); } });
O('listebloques', { sub: 'Compte', desc: 'Contacts bloqués', run: async (c) => { const l = await c.sock.fetchBlocklist(); c.reply(l.length ? '🚫 ' + l.map((j) => '+' + numOf(j)).join('\n🚫 ') : '🕸️ Aucun contact bloqué.'); } });

O('listegroupes', { sub: 'Groupes', desc: 'Groupes où se trouve le bot', run: async (c) => {
  const g = Object.values(await c.sock.groupFetchAllParticipating()); c.reply(card('🕸️', `${g.length} groupes`, g.map((x, i) => `${i + 1}. ${x.subject} (${x.participants.length})`)));
} });
O('entrergroupe', { sub: 'Groupes', aliases: ['joingroup'], desc: 'Rejoint un groupe via son lien', usage: 'lien', run: async (c) => {
  const m = /chat\.whatsapp\.com\/([\w-]+)/.exec(c.text); if (!m) return c.reply(MSG.args); await c.sock.groupAcceptInvite(m[1]); c.reply(ok());
} });
O('quittergroupe', { sub: 'Groupes', desc: 'Quitte un groupe par son numéro dans listegroupes', usage: 'numéro', run: async (c) => {
  const g = Object.values(await c.sock.groupFetchAllParticipating())[Number(c.args[0]) - 1]; if (!g) return c.reply(MSG.args); await c.sock.groupLeave(g.id); c.reply(`${ok()} Parti de ${g.subject}.`);
} });
O('diffusiongroupes', { sub: 'Groupes', aliases: ['bcgroup'], desc: 'Envoie un message à tous les groupes (pause de 5 s entre chaque)', usage: 'message', run: async (c) => {
  if (!c.text) return c.reply(MSG.args); const g = Object.keys(await c.sock.groupFetchAllParticipating());
  if (g.length > 40) return c.reply('🕸️ Plus de 40 groupes : je refuse pour protéger ton compte de la suspension.');
  await c.reply(`📣 Diffusion vers ${g.length} groupe(s)… (~${g.length * 5} s)`); let n = 0;
  for (const j of g) { try { await c.sock.sendMessage(j, { text: `📣 *Annonce*\n\n${c.text}` }); n++; } catch {} await sleep(5000); }
  c.reply(`${ok()} ${n}/${g.length} envoyé(s).`);
} });

O('redemarrer', { sub: 'Système', aliases: ['restart'], desc: 'Redémarre le bot proprement (nécessite run.sh, pm2, docker ou un autre superviseur)', run: async (c) => { await c.reply('🔄 Je redémarre, ne bouge pas…'); c.db.flush(); setTimeout(() => quit(2, 'redémarrage demandé'), 800); } });
O('eteindre', { sub: 'Système', aliases: ['shutdown'], desc: 'Arrête le bot (et empêche run.sh / pm2 / docker de le relancer)', run: async (c) => { await c.reply('😴 Dodo.'); c.db.flush(); try { fs.writeFileSync(path.join(path.dirname(config.dataFile), '.stop'), String(Date.now())); } catch {} setTimeout(() => quit(0, 'arrêt demandé'), 800); } });
O('sauverbase', { sub: 'Système', desc: 'Force l’écriture de la base sur le disque', run: (c) => { c.db.flush(); c.reply(ok()); } });
O('viderhistorique', { sub: 'Système', desc: 'Vide les historiques (vues uniques, stats)', run: (c) => { c.db.data.vvLog = []; c.db.data.stats.commands = 0; c.db.save(); c.reply(ok()); } });
O('listeproprios', { sub: 'Système', desc: 'Numéros propriétaires (config.js)', run: (c) => c.reply('🔧 ' + config.owners.map((n) => '+' + n).join(', ')) });
