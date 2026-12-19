import { cmd } from '../lib/core.js';
import { numOf, jidOf, parseNum } from '../lib/helpers.js';
import { ok, MSG } from '../lib/theme.js';
import { saveGroup, syncAllGroups, toVcf, namedCount, exportable } from '../lib/contacts.js';

const U = (name, o) => cmd({ cat: 'auto', premium: true, ...o, name });
const onOff = (v) => (v ? '✅ ON' : '❌ OFF');
const parse = (a) => (/^(on|oui|1)$/i.test(a || '') ? true : /^(off|non|0)$/i.test(a || '') ? false : null);
const toggle = (name, key, desc) =>
  U(name, { sub: 'Présence automatique', owner: true, desc, usage: 'on|off', run: (c) => {
    const g = c.db.data.global, v = parse(c.args[0]); if (v === null) return c.reply(`${desc}\nÉtat : ${onOff(g[key])}`);
    g[key] = v; c.db.save(); c.reply(`${ok()} ${onOff(v)}`);
  } });
toggle('autolire', 'autoread', 'Marque automatiquement les messages comme lus');
toggle('autoecrire', 'autotyping', 'Affiche « écrit… » avant chaque réponse');
toggle('autoenregistrer', 'autorecord', 'Affiche « enregistre un vocal… » avant chaque réponse');
toggle('toujoursenligne', 'alwaysonline', 'Reste affiché « en ligne » en permanence');

// ---------- Réponses automatiques ----------
U('autoreponse', { sub: 'Réponses automatiques', owner: true, desc: 'Réponse automatique quand un mot est écrit', usage: 'mot | réponse', run: (c) => {
  const [k, ...r] = c.text.split('|'); if (!k?.trim() || !r.length) return c.reply('🤡 Format : *.autoreponse salut | Yo, ça va ?*');
  c.db.data.autoreplies[k.trim().toLowerCase()] = r.join('|').trim(); c.db.save(); c.reply(ok());
} });
U('autoreponses', { sub: 'Réponses automatiques', owner: true, desc: 'Liste les réponses automatiques', run: (c) => { const e = Object.entries(c.db.data.autoreplies); c.reply(e.length ? '🤖 *Réponses automatiques*\n' + e.map(([k, v]) => `• ${k} → ${v.slice(0, 50)}`).join('\n') : '🕸️ Aucune.'); } });
U('autoreponsedel', { sub: 'Réponses automatiques', owner: true, desc: 'Supprime une réponse automatique', usage: 'mot', run: (c) => { delete c.db.data.autoreplies[c.text.toLowerCase()]; c.db.save(); c.reply(ok()); } });

// ---------- Macros : tes propres commandes ----------
U('macroajouter', { sub: 'Macros', owner: true, desc: 'Crée une commande personnalisée', usage: 'nom | texte', run: (c) => {
  const [n, ...t] = c.text.split('|'); const name = (n || '').trim().toLowerCase();
  if (!/^[a-z0-9]{2,20}$/.test(name) || !t.length) return c.reply('🤡 Format : *.macroajouter nom | texte* (lettres/chiffres, 2–20)');
  c.db.data.macros[name] = t.join('|').trim(); c.db.save(); c.reply(`${ok()} Tape *.${name}* pour la lancer.`);
} });
U('macrolister', { sub: 'Macros', desc: 'Liste tes commandes personnalisées', run: (c) => { const k = Object.keys(c.db.data.macros); c.reply(k.length ? '🧩 ' + k.map((x) => '.' + x).join('  ') : '🕸️ Aucune macro.'); } });
U('macrosupprimer', { sub: 'Macros', owner: true, desc: 'Supprime une commande personnalisée', usage: 'nom', run: (c) => { delete c.db.data.macros[c.text.toLowerCase()]; c.db.save(); c.reply(ok()); } });

// ---------- Messages programmés ----------
U('programmer', { sub: 'Programmation', admin: true, desc: 'Message quotidien programmé dans ce chat', usage: 'HH:MM texte', run: (c) => {
  const [hm, ...t] = c.args; const m = /^(\d{1,2})[:h](\d{2})$/.exec(hm || ''); if (!m || !t.length || +m[1] > 23 || +m[2] > 59) return c.reply('🤡 Format : *.programmer 08:00 Bonjour la toile !*');
  c.db.data.scheduled.push({ type: 'text', jid: c.jid, h: +m[1], m: +m[2], text: t.join(' '), once: false, by: c.num }); c.db.save(); c.reply(`${ok()} Tous les jours à ${m[1].padStart(2, '0')}:${m[2]}.`);
} });
U('programmes', { sub: 'Programmation', desc: 'Messages programmés de ce chat', run: (c) => {
  const l = c.db.data.scheduled.filter((s) => s.type === 'text' && s.jid === c.jid);
  c.reply(l.length ? '⏰ *Programmés*\n' + l.map((s, i) => `${i + 1}. ${String(s.h).padStart(2, '0')}:${String(s.m).padStart(2, '0')} — ${s.text.slice(0, 40)}`).join('\n') : '🕸️ Rien de programmé.');
} });
U('programmerdel', { sub: 'Programmation', admin: true, desc: 'Supprime un message programmé', usage: 'numéro', run: (c) => {
  const t = c.db.data.scheduled.filter((s) => s.type === 'text' && s.jid === c.jid)[Number(c.args[0]) - 1]; if (!t) return c.reply(MSG.args);
  c.db.data.scheduled = c.db.data.scheduled.filter((s) => s !== t); c.db.save(); c.reply(ok());
} });

// ---------- Analyses de groupe ----------
const G = { group: true };
const rank = (c) => Object.entries(c.chat.counts).sort((a, b) => b[1] - a[1]);
U('activite', { ...G, sub: 'Analyses', desc: 'Résumé de l’activité du groupe', run: (c) => {
  const total = Object.values(c.chat.counts).reduce((a, b) => a + b, 0);
  c.reply(`📊 *Activité de ${c.meta.subject}*\n💬 ${total} messages comptés · 👥 ${Object.keys(c.chat.counts).length} membres actifs / ${c.meta.participants.length}`);
} });
U('classement', { ...G, sub: 'Analyses', desc: 'Top 10 des membres les plus bavards', run: (c) => {
  const r = rank(c).slice(0, 10); c.reply(r.length ? '🏆 *Les plus bavards*\n' + r.map(([n, v], i) => `${['🥇', '🥈', '🥉'][i] || i + 1 + '.'} @${n} — ${v}`).join('\n') : '🕸️ Pas encore de données.', { mentions: r.map(([n]) => jidOf(n)) });
} });
U('classementbas', { ...G, sub: 'Analyses', desc: 'Les 10 membres les plus discrets', run: (c) => {
  const r = rank(c).slice(-10).reverse(); c.reply(r.length ? '🤫 *Les plus discrets*\n' + r.map(([n, v], i) => `${i + 1}. @${n} — ${v}`).join('\n') : '🕸️ Pas encore de données.', { mentions: r.map(([n]) => jidOf(n)) });
} });
U('fantomes', { ...G, sub: 'Analyses', admin: true, desc: 'Membres qui n’ont jamais écrit depuis que le bot compte', run: (c) => {
  const f = c.meta.participants.filter((p) => !c.chat.counts[numOf(p.phoneNumber || p.id)] && numOf(p.id) !== c.botNum);
  c.reply(f.length ? `👻 *${f.length} fantômes*\n` + f.slice(0, 60).map((p) => '• @' + numOf(p.phoneNumber || p.id)).join('\n') : '🕷️ Tout le monde a déjà parlé.', { mentions: f.slice(0, 60).map((p) => p.id) });
} });
U('membresinactifs', { ...G, sub: 'Analyses', admin: true, desc: 'Membres sans message depuis N jours', usage: 'jours', run: (c) => {
  const d = parseNum(c.args[0]) || 30, lim = Date.now() - d * 864e5; const l = Object.entries(c.chat.lastSeen).filter(([, t]) => t < lim);
  c.reply(l.length ? `😴 *Inactifs depuis ${d} j*\n` + l.slice(0, 60).map(([n, t]) => `• @${n} (${new Date(t).toLocaleDateString('fr-FR')})`).join('\n') : '🕷️ Aucun inactif.', { mentions: l.slice(0, 60).map(([n]) => jidOf(n)) });
} });
U('heurespointe', { ...G, sub: 'Analyses', desc: 'Heures les plus actives du groupe', run: (c) => {
  const h = c.chat.hours, max = Math.max(...h, 1); const top = h.map((v, i) => [i, v]).sort((a, b) => b[1] - a[1]).slice(0, 5);
  c.reply('🕰️ *Heures de pointe*\n' + top.map(([i, v]) => `${String(i).padStart(2, '0')}h : ${'█'.repeat(Math.round((v / max) * 10))} ${v}`).join('\n'));
} });
U('messagestotal', { ...G, sub: 'Analyses', desc: 'Nombre total de messages comptés', run: (c) => c.reply(`💬 *${Object.values(c.chat.counts).reduce((a, b) => a + b, 0)}* messages`) });
U('statsmembre', { ...G, sub: 'Analyses', desc: 'Statistiques d’un membre', usage: '@membre', run: (c) => {
  const t = c.targets()[0] || c.sender, n = numOf(t), r = rank(c).findIndex(([x]) => x === n) + 1;
  c.reply(`📊 @${n}\n💬 ${c.chat.counts[n] || 0} messages · rang ${r || '—'}\n🕰️ Dernier message : ${c.chat.lastSeen[n] ? new Date(c.chat.lastSeen[n]).toLocaleString('fr-FR') : 'jamais vu'}`, { mentions: [t] });
} });
U('raz', { ...G, sub: 'Analyses', admin: true, desc: 'Remet à zéro les statistiques du groupe', run: (c) => { c.chat.counts = {}; c.chat.lastSeen = {}; c.chat.hours = Array(24).fill(0); c.db.save(); c.reply(ok()); } });

// ---------- Exports ----------
U('exportmembres', { ...G, sub: 'Exports', admin: true, desc: 'Exporte la liste des membres (CSV)', run: async (c) => {
  const csv = 'numero,role\n' + c.meta.participants.map((p) => `${numOf(p.phoneNumber || p.id)},${p.admin || 'membre'}`).join('\n');
  await c.send({ document: Buffer.from(csv), mimetype: 'text/csv', fileName: 'membres.csv' });
} });
U('exportstats', { ...G, sub: 'Exports', admin: true, desc: 'Exporte les statistiques de messages (CSV)', run: async (c) => {
  const csv = 'numero,messages,dernier_message\n' + rank(c).map(([n, v]) => `${n},${v},${c.chat.lastSeen[n] ? new Date(c.chat.lastSeen[n]).toISOString() : ''}`).join('\n');
  await c.send({ document: Buffer.from(csv), mimetype: 'text/csv', fileName: 'stats.csv' });
} });
U('sauvegarde', { sub: 'Exports', owner: true, desc: 'Envoie une copie de la base du bot (JSON)', run: async (c) => {
  await c.send({ document: Buffer.from(JSON.stringify(c.db.data, null, 1)), mimetype: 'application/json', fileName: 'spider-sauvegarde.json' });
} });
U('exportnotes', { sub: 'Exports', desc: 'Exporte tes notes (TXT)', run: async (c) => {
  if (!c.user.notes.length) return c.reply('🕸️ Aucune note.'); await c.send({ document: Buffer.from(c.user.notes.map((n, i) => `${i + 1}. ${n.t}`).join('\n')), mimetype: 'text/plain', fileName: 'notes.txt' });
} });

// ---------- Carnet de contacts des groupes ----------
U('autosavecontacts', { sub: 'Contacts de groupe', owner: true, aliases: ['autoenregistrercontacts'], desc: 'Enregistre automatiquement les membres de tous tes groupes dans le carnet du bot, avec le nom de profil de leur compte', usage: 'on|off', run: async (c) => {
  const g = c.db.data.global, v = parse(c.args[0]);
  if (v === null) return c.reply(`Enregistrement auto des contacts de groupe : ${onOff(g.autosavecontacts)}\n📇 ${Object.keys(c.db.data.contacts).length} contact(s) dans le carnet, dont ${namedCount(c.db)} avec leur nom.\n_Export : *.contactsexport* (fichier .vcf à importer dans ton téléphone)._`);
  g.autosavecontacts = v; c.db.save();
  if (!v) return c.reply(`${ok()} ${onOff(v)} — le carnet existant est conservé (*.contactsvider* pour l’effacer).`);
  let n = 0; try { n = await syncAllGroups(c.sock, c.db, c.botNum); } catch {}
  c.reply(`${ok()} ${onOff(v)}\n📇 ${n} nouveau(x) contact(s) récupéré(s) · ${Object.keys(c.db.data.contacts).length} au total (${namedCount(c.db)} avec leur nom).\nChaque numéro est enregistré avec le nom de profil de son compte ; les noms manquants se complètent dès que la personne écrit ou que WhatsApp les envoie.`);
} });
const wantAll = (c) => /^(tout|all)$/i.test(c.args[0] || '');
const exportMsg = (x) => `📇 ${x.list.length} contact(s) à importer (nom = nom de profil WhatsApp).` + (x.noName ? `\n⏳ ${x.noName} sans nom connu : ignorés pour l’instant (les noms arrivent quand les gens écrivent ou postent un statut). *.contactsexport tout* les ajoute avec leur numéro.` : '');
U('contactsgroupe', { ...G, sub: 'Contacts de groupe', owner: true, aliases: ['vcfgroupe'], usage: '[tout]', desc: 'Enregistre les membres de ce groupe dans le carnet et envoie le .vcf (noms de profil WhatsApp)', run: async (c) => {
  const n = saveGroup(c.db, c.meta, c.botNum);
  const nums = c.meta.participants.map((p) => numOf(p.phoneNumber && String(p.phoneNumber).includes('@') ? p.phoneNumber : p.id)).filter((x) => x.length >= 8 && x.length <= 15 && x !== c.botNum);
  if (!nums.length) return c.reply('🕸️ Aucun numéro lisible dans ce groupe.');
  const x = exportable(nums.map((v) => [v, { name: c.db.data.contacts[v]?.name || '' }]), wantAll(c));
  if (!x.list.length) return c.reply(`🕸️ Rien à exporter pour l’instant.\n${exportMsg(x)}`);
  await c.send({ document: Buffer.from(toVcf(x.list)), mimetype: 'text/vcard', fileName: `contacts-${String(c.meta.subject || 'groupe').replace(/[^\w-]+/g, '_').slice(0, 30)}.vcf`, caption: `${exportMsg(x)}\n${n} nouveau(x) dans le carnet.` });
} });
U('contactsexport', { sub: 'Contacts de groupe', owner: true, aliases: ['vcfexport'], usage: '[tout]', desc: 'Envoie le carnet en .vcf : noms de profil WhatsApp, sans faux noms', run: async (c) => {
  const e = Object.entries(c.db.data.contacts); if (!e.length) return c.reply('🕸️ Carnet vide. Active *.autosavecontacts on* ou tape *.contactsgroupe* dans un groupe.');
  const x = exportable(e, wantAll(c));
  if (!x.list.length) return c.reply(`🕸️ Rien à exporter pour l’instant.\n${exportMsg(x)}`);
  await c.send({ document: Buffer.from(toVcf(x.list)), mimetype: 'text/vcard', fileName: 'contacts-spider.vcf', caption: `${exportMsg(x)}\nOuvre le fichier pour les importer.` });
} });
U('contactsvider', { sub: 'Contacts de groupe', owner: true, desc: 'Efface le carnet de contacts des groupes', run: (c) => { const n = Object.keys(c.db.data.contacts).length; c.db.data.contacts = {}; c.db.data.contactNames = {}; c.db.save(); c.reply(`${ok()} ${n} contact(s) effacé(s).`); } });
