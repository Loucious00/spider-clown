import { cmd } from '../lib/core.js';
import { numOf, jidOf } from '../lib/helpers.js';
import { ok, err, MSG } from '../lib/theme.js';

const S = (name, o) => cmd({ cat: 'statut', sub: o.sub || 'Statuts de groupe', ...o, name });
const onOff = (v) => (v ? '✅ ON' : '❌ OFF');
const parse = (a) => (/^(on|oui|1)$/i.test(a || '') ? true : /^(off|non|0)$/i.test(a || '') ? false : null);

const COLORS = {
  rouge: '#c0141b', bleu: '#1e50d8', vert: '#128c4a', jaune: '#e8b800', orange: '#e8620c', violet: '#6a2ec7',
  rose: '#e0449a', noir: '#0b0b0f', blanc: '#f2f2f2', gris: '#4a4f57', turquoise: '#10a5a0', marron: '#7a4a2a',
};
const DEFAULT_BG = '#14214f';

const phone = (p) => (p.phoneNumber && p.phoneNumber.includes('@') ? p.phoneNumber : p.id);
const memberJids = (c, filter = () => true) => c.meta.participants.filter(filter).map(phone);

// Qui verra le statut ?
function audience(c, scope = 'all') {
  if (c.isGroup) {
    if (scope === 'admins') return memberJids(c, (p) => p.admin);
    if (scope === 'members') return memberJids(c, (p) => !p.admin);
    return memberJids(c);
  }
  return [c.jid];
}
const knownContacts = (c) => Object.keys(c.db.data.chats).filter((j) => j.endsWith('@s.whatsapp.net'));

async function post(c, content, list, { bg = DEFAULT_BG, font = 2 } = {}) {
  const jids = [...new Set([...list, c.ownerJid])];
  if (!jids.length) throw new Error('Aucun destinataire');
  const sent = await c.sock.sendMessage('status@broadcast', content, { statusJidList: jids, backgroundColor: bg, font, broadcast: true });
  const store = (c.db.data.global.lastStatus ||= {});
  store[c.jid] = { key: sent.key, list: jids, t: Date.now() };
  c.db.save();
  return sent;
}

// Construit le contenu du statut : texte seul ou média (message courant / réponse)
async function build(c, kinds) {
  const m = await c.media(kinds || ['image', 'video', 'audio']);
  if (m) {
    if (m.kind === 'image') return { image: m.buffer, caption: c.text || m.node?.caption || '' };
    if (m.kind === 'video') return { video: m.buffer, caption: c.text || m.node?.caption || '' };
    if (m.kind === 'audio') return { audio: m.buffer, mimetype: 'audio/ogg; codecs=opus', ptt: true };
  }
  const quotedText = c.info?.quoted && (c.info.quoted.conversation || c.info.quoted.extendedTextMessage?.text);
  const text = c.text || quotedText;
  if (!text) return null;
  return { text };
}

function group(name, scope, desc, extra = {}) {
  S(name, {
    group: true, admin: true, premium: !!extra.premium, desc, usage: 'texte ou réponse à un média',
    run: async (c) => {
      const content = await build(c, extra.kinds);
      if (!content) return c.reply('📡 Écris un texte ou réponds à une image, vidéo ou note vocale.');
      const list = audience(c, scope);
      await post(c, content, list);
      c.reply(`${ok()}\n📡 Statut publié pour *${list.length}* personne(s) de ${c.isGroup ? 'ce groupe' : 'cette conversation'}.`);
    },
  });
}

// ---------- Statuts de groupe ----------
group('statutgroupe', 'all', 'Publie un statut vu par les membres du groupe (texte ou média)');
group('statutgroupetexte', 'all', 'Statut texte pour le groupe', { kinds: [] });
group('statutgroupeimage', 'all', 'Statut image pour le groupe', { kinds: ['image'] });
group('statutgroupevideo', 'all', 'Statut vidéo pour le groupe', { kinds: ['video'] });
group('statutgroupeaudio', 'all', 'Statut vocal pour le groupe', { kinds: ['audio'], premium: true });
group('statutadmins', 'admins', 'Statut visible seulement par les admins du groupe');
group('statutmembres', 'members', 'Statut visible seulement par les membres non-admins');

S('statutcouleur', { sub: 'Statuts colorés', desc: `Statut texte sur fond coloré : ${Object.keys(COLORS).join(', ')}`, usage: 'couleur texte', run: async (c) => {
  const nom = (c.args[0] || '').toLowerCase(), text = c.args.slice(1).join(' ');
  if (!COLORS[nom] || !text) return c.reply(`🎨 Format : *.statutcouleur rouge ton texte*\nCouleurs : ${Object.keys(COLORS).join(', ')}`);
  if (c.isGroup && !c.isAdmin && !c.isOwner) return c.reply(MSG.admin);
  await post(c, { text }, audience(c), { bg: COLORS[nom] });
  c.reply(`${ok()} 📡 Statut ${nom} publié.`);
} });
S('statutpolice', { sub: 'Statuts colorés', desc: 'Statut texte avec une des polices de statut (0 à 5)', usage: '0-5 texte', run: async (c) => {
  const f = Number(c.args[0]), text = c.args.slice(1).join(' ');
  if (!(f >= 0 && f <= 5) || !text) return c.reply('🔤 Format : *.statutpolice 3 ton texte* (polices 0 à 5)');
  if (c.isGroup && !c.isAdmin && !c.isOwner) return c.reply(MSG.admin);
  await post(c, { text }, audience(c), { font: f });
  c.reply(`${ok()} 📡 Statut police ${f} publié.`);
} });

// ---------- Statuts généraux (propriétaire) ----------
S('statutcontacts', { premium: true, sub: 'Statuts généraux', owner: true, desc: 'Statut texte ou média pour tous les contacts connus du bot', usage: 'texte ou média', run: async (c) => {
  const content = await build(c); if (!content) return c.reply(MSG.args);
  const list = knownContacts(c); if (!list.length) return c.reply('🕸️ Aucun contact connu pour l’instant.');
  await post(c, content, list); c.reply(`${ok()} 📡 Statut envoyé à ${list.length} contact(s).`);
} });
S('statutmoi', { sub: 'Statuts généraux', owner: true, desc: 'Statut visible uniquement par toi (test)', usage: 'texte ou média', run: async (c) => {
  const content = await build(c); if (!content) return c.reply(MSG.args);
  await post(c, content, [c.ownerJid]); c.reply(ok());
} });
S('statuttexte', { sub: 'Statuts généraux', owner: true, desc: 'Statut texte pour les contacts connus', usage: 'texte', run: async (c) => {
  if (!c.text) return c.reply(MSG.args); await post(c, { text: c.text }, knownContacts(c)); c.reply(ok());
} });
S('statutimage', { sub: 'Statuts généraux', owner: true, desc: 'Statut image pour les contacts connus', run: async (c) => {
  const m = await c.media(['image']); if (!m) return c.reply(MSG.media);
  await post(c, { image: m.buffer, caption: c.text }, knownContacts(c)); c.reply(ok());
} });
S('statutvideo', { sub: 'Statuts généraux', owner: true, desc: 'Statut vidéo pour les contacts connus', run: async (c) => {
  const m = await c.media(['video']); if (!m) return c.reply(MSG.media);
  await post(c, { video: m.buffer, caption: c.text }, knownContacts(c)); c.reply(ok());
} });
S('statutdel', { sub: 'Statuts généraux', admin: true, desc: 'Supprime le dernier statut publié depuis ce chat', run: async (c) => {
  const last = c.db.data.global.lastStatus?.[c.jid]; if (!last) return c.reply('🕸️ Je n’ai aucun statut récent publié depuis ce chat.');
  await c.sock.sendMessage('status@broadcast', { delete: last.key }, { statusJidList: last.list });
  delete c.db.data.global.lastStatus[c.jid]; c.db.save(); c.reply(ok());
} });
S('statutdernier', { sub: 'Statuts généraux', desc: 'Quand le dernier statut a-t-il été publié depuis ce chat ?', run: (c) => {
  const l = c.db.data.global.lastStatus?.[c.jid]; c.reply(l ? `📡 Dernier statut : ${new Date(l.t).toLocaleString('fr-FR')} (${l.list.length} destinataires)` : '🕸️ Aucun statut récent.');
} });

// ---------- Récupérer des statuts ----------
S('statutsave', { sub: 'Récupération', aliases: ['savestatus'], desc: 'Réponds à un statut : je l’envoie dans ton privé', run: async (c) => {
  const m = await c.media(['image', 'video', 'audio']); if (!m) return c.reply('📡 Réponds au statut que tu veux garder.');
  const body = m.kind === 'image' ? { image: m.buffer } : m.kind === 'video' ? { video: m.buffer } : { audio: m.buffer, mimetype: m.mime || 'audio/mpeg' };
  await c.sock.sendMessage(c.ownerJid, { ...body, caption: m.node?.caption || '📡 Statut sauvegardé' }); c.reply(ok());
} });
S('statutdl', { sub: 'Récupération', aliases: ['dlstatus'], desc: 'Réponds à un statut : je le renvoie ici', run: async (c) => {
  const m = await c.media(['image', 'video', 'audio']); if (!m) return c.reply('📡 Réponds au statut que tu veux récupérer.');
  const body = m.kind === 'image' ? { image: m.buffer } : m.kind === 'video' ? { video: m.buffer } : { audio: m.buffer, mimetype: m.mime || 'audio/mpeg' };
  await c.send({ ...body, caption: m.node?.caption || '' });
} });
S('statutlien', { sub: 'Récupération', desc: 'Génère le texte d’un statut mis en forme à copier', usage: 'texte', run: (c) => c.reply(`📡 ${c.text || ''}\n— ${c.pushName || 'Spider'} 🕷️`) });

// ---------- Automatisations de statuts (premium) ----------
const AUTO = 'Automatisations (premium)';
S('statutvoir', { sub: AUTO, premium: true, owner: true, aliases: ['autoviewstatus'], desc: 'Voir automatiquement tous les statuts', usage: 'on|off', run: (c) => {
  const v = parse(c.args[0]); const g = c.db.data.global; if (v === null) return c.reply(`👁️ Vue auto des statuts : ${onOff(g.autoviewstatus)}`);
  g.autoviewstatus = v; c.db.save(); c.reply(`${ok()} ${onOff(v)}`);
} });
S('statutlike', { sub: AUTO, premium: true, owner: true, aliases: ['autolikestatus'], desc: 'Réagir automatiquement aux statuts', usage: 'on|off', run: (c) => {
  const v = parse(c.args[0]); const g = c.db.data.global; if (v === null) return c.reply(`${g.likeEmoji} Like auto : ${onOff(g.autolikestatus)}`);
  g.autolikestatus = v; c.db.save(); c.reply(`${ok()} ${onOff(v)}`);
} });
S('statutemoji', { sub: AUTO, premium: true, owner: true, desc: 'Emoji utilisé pour les likes de statuts', usage: '🕷️', run: (c) => {
  if (!c.text) return c.reply(`Emoji actuel : ${c.db.data.global.likeEmoji}`); c.db.data.global.likeEmoji = c.text.trim().slice(0, 4); c.db.save(); c.reply(ok());
} });
S('statutauto', { sub: AUTO, premium: true, owner: true, aliases: ['autosavestatus'], desc: 'Sauvegarder automatiquement les statuts reçus dans ton privé', usage: 'on|off', run: (c) => {
  const v = parse(c.args[0]); const g = c.db.data.global; if (v === null) return c.reply(`💾 Sauvegarde auto : ${onOff(g.autosavestatus)}`);
  g.autosavestatus = v; c.db.save(); c.reply(`${ok()} ${onOff(v)}`);
} });
S('statutprog', { sub: AUTO, premium: true, group: true, admin: true, desc: 'Programme un statut texte pour ce groupe à une heure donnée (une fois)', usage: 'HH:MM texte', run: (c) => {
  const [hm, ...t] = c.args; const m = /^(\d{1,2})[:h](\d{2})$/.exec(hm || ''); if (!m || !t.length) return c.reply('🤡 Format : *.statutprog 18:30 texte du statut*');
  c.db.data.scheduled.push({ type: 'status', jid: c.jid, h: +m[1], m: +m[2], text: t.join(' '), once: true, by: c.num }); c.db.save();
  c.reply(`${ok()} Statut programmé à ${m[1].padStart(2, '0')}:${m[2]}.`);
} });
S('statutprogs', { sub: AUTO, premium: true, group: true, desc: 'Statuts programmés pour ce groupe', run: (c) => {
  const l = c.db.data.scheduled.filter((s) => s.type === 'status' && s.jid === c.jid);
  c.reply(l.length ? '📡 *Statuts programmés*\n' + l.map((s, i) => `${i + 1}. ${String(s.h).padStart(2, '0')}:${String(s.m).padStart(2, '0')} — ${s.text.slice(0, 40)}`).join('\n') : '🕸️ Rien de programmé.');
} });
S('statutprogdel', { sub: AUTO, premium: true, group: true, admin: true, desc: 'Supprime un statut programmé', usage: 'numéro', run: (c) => {
  const l = c.db.data.scheduled.filter((s) => s.type === 'status' && s.jid === c.jid); const t = l[Number(c.args[0]) - 1];
  if (!t) return c.reply(MSG.args); c.db.data.scheduled = c.db.data.scheduled.filter((s) => s !== t); c.db.save(); c.reply(ok());
} });
