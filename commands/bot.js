import os from 'node:os';
import fs from 'node:fs';
import path from 'node:path';
import { cmd, registry, CATS, find, summary } from '../lib/core.js';
import config from '../config.js';
import { duration, pick, noAccents, first, chunk } from '../lib/helpers.js';
import { T, ok, MSG, theme, themeId, level, bold, gag, caps } from '../lib/theme.js';
import { card, section, kv, onOff } from '../lib/ui.js';
import { ASSETS, sharp } from '../lib/img.js';
import { run } from '../lib/wa.js';
import { providers } from '../lib/ai.js';
import { CREATOR, verify as verifyIdentity, badge as identityBadge, creditLine } from '../lib/integrity.js';

import { mood, prof, levelOf } from '../lib/spider-brain.js';

import { frame } from '../lib/theme.js';
import { nouvellePhoto } from '../lib/photos.js';
const Q = (name, o) => cmd({ cat: 'bot', ...o, name });
const keys = Object.keys(CATS).filter((k) => k !== 'bot' || true);
const PAGE = 24;

const resolveCat = (q) => {
  q = noAccents(String(q || '')).toLowerCase().trim();
  if (!q) return null;
  if (/^\d+$/.test(q)) return keys[Number(q) - 1] || null;
  return keys.find((k) => k === q) || keys.find((k) => noAccents(CATS[k][1]).toLowerCase().includes(q)) || keys.find((k) => k.startsWith(q)) || null;
};

const hms = (sec) => { sec = Math.floor(sec); return [Math.floor(sec / 3600), Math.floor((sec % 3600) / 60), sec % 60].map((x) => String(x).padStart(2, '0')).join(':'); };

// Carte d'infos + index des catégories (style « Phoenix »)
function mainMenu(c) {
  const s = summary(), P = c.prefix;
  const info = card(T.logo, T.name, [
    '_« La légende est connectée. »_', '',
    kv('Utilisateur', c.pushName || 'Citoyen'), kv('Humeur', mood(c.chat)), kv('Niveau', levelOf(prof(c.user).xp)), '',
    kv('Owner', c.sock?.user?.name || '+' + config.owners[0]), kv('Prefix', P), kv('Platform', 'WhatsApp'), kv('Plugins', s.total), kv('Premium', s.premium), kv('Mode', c.db.data.global.mode), kv('Runtime', hms(process.uptime())),
  ]);
  const cats = card('📚', 'Catégories', [
    `Tape \`${P}menu\` + le mot après ➜`,
    ...keys.map((k, i) => `${CATS[k][0]} ${caps(CATS[k][1])} ➜ *${k}*`), '', `👑 ${P}menupremium · 🔎 ${P}rechercher · 🎲 ${P}jeux`, `📖 ${P}menutout : tous les noms de commandes`,
  ], `Créé par ${creditLine()}`);
  return '꧁༺ 𝕾𝕻𝕴𝕯𝕰𝕽 ༻꧂\n     🤡 𝙏𝙃𝙀 𝘾𝙇𝙊𝙒𝙉 🕷️\n          ✦ 𝚅𝟷𝟶 ✦\n\n' + info + '\n' + cats;
}

// Bloc d'une catégorie : seulement les noms, en petites capitales
function names(key) {
  const [emo, nom] = CATS[key];
  const list = [...registry.values()].filter((d) => d.cat === key && !d.hidden);
  return { emo, nom, list };
}
function catPage(key, page, P) {
  const { emo, nom, list } = names(key);
  const PER = 45, pages = Math.max(1, Math.ceil(list.length / PER)), p = Math.min(Math.max(1, page), pages);
  const lines = [];
  let sub = null;
  for (const d of list.slice((p - 1) * PER, p * PER)) {
    if ((d.sub || 'Divers') !== sub) { sub = d.sub || 'Divers'; lines.push(section(sub)); }
    lines.push(`${d.premium ? '👑' : '➤'} ${caps(d.name)}`);
  }
  return card(emo, nom, lines, `${list.length} · page ${p}/${pages}${p < pages ? ` · ${P}menu ${key} ${p + 1}` : ` · ${P}aide <commande>`}`);
}
const allNames = (P) => keys.map((k) => { const { emo, nom, list } = names(k); return card(emo, nom, list.map((d) => `${d.premium ? '👑' : '➤'} ${caps(d.name)}`), `${list.length}`); }).join('\n');

// Un seul message : l'image avec le menu en légende
async function envoi(c, text, banniere) {
  const asset = c.db.data.global.menuAsset;
  let image = null;
  if (asset) {
    image = await nouvellePhoto(asset, c.db).catch(() => null);
    if (!image) try { image = (await (await import('../lib/images.js')).characterImage(asset)).buffer; } catch {}
  }
  if (!image && banniere) { const f = path.join(ASSETS, 'banners', `${theme().art || themeId()}.jpg`); if (fs.existsSync(f)) image = fs.readFileSync(f); }
  return image ? c.send({ image, caption: text, mentions: [c.sender] }) : c.reply(text, { mentions: [c.sender] });
}
const sendMenu = (c) => envoi(c, mainMenu(c), true);

Q('menu', { sub: 'Menus', aliases: ['start', 'help', 'accueil'], desc: 'Menu principal (ou d’une catégorie)', usage: '[catégorie] [page]', run: async (c) => {
  if (!c.args.length) return sendMenu(c);
  const k = resolveCat(c.args[0]);
  if (!k) return c.reply(`🤡 Catégorie inconnue. Tape *${c.prefix}menu* pour la liste.`);
  await envoi(c, catPage(k, Number(c.args[1]) || 1, c.prefix));
} });
for (const k of keys) Q('menu' + k, { sub: 'Menus', desc: `Menu « ${CATS[k][1]} »`, usage: '[page]', run: (c) => envoi(c, catPage(k, Number(c.args[0]) || 1, c.prefix)) });

Q('menutout', { sub: 'Menus', aliases: ['allmenu', 'menucomplet'], desc: 'Tous les noms de commandes, catégorie par catégorie', run: async (c) => {
  for (const part of chunk(allNames(c.prefix), 3300)) await c.reply(part);
} });
Q('menupremium', { sub: 'Menus', aliases: ['premiummenu', 'vip'], desc: 'Toutes les commandes premium', run: async (c) => {
  const by = {}; for (const d of registry.values()) if (d.premium) (by[d.cat] ||= []).push(c.prefix + d.name);
  const lines = Object.entries(by).flatMap(([k, v]) => [section(`${CATS[k][0]} ${CATS[k][1]}`), v.join('  ')]);
  await c.reply(card('👑', 'Loge VIP', lines, c.isPremium || c.isOwner ? '✅ Tu as accès' : '🔒 Demande l’accès au proprio'));
} });
Q('aide', { sub: 'Menus', aliases: ['info', 'usage'], desc: 'Aide sur une commande', usage: 'commande', run: (c) => {
  const d = find((c.args[0] || '').replace(/^[.!/]/, '')); if (!d) return c.reply(`🤡 Introuvable. Essaie *${c.prefix}rechercher ${c.args[0] || 'mot'}*.`);
  const P = c.prefix;
  c.reply(card('❓', `${P}${d.name}`, [d.desc || 'Pas de description.', '', `📌 ${P}${d.name} ${d.usage || ''}`.trim(), `🗂️ ${CATS[d.cat][1]}${d.sub ? ' › ' + d.sub : ''}`, d.aliases?.length ? `🔁 ${d.aliases.map((a) => P + a).join(' ')}` : '', `🔐 ${[d.owner && 'proprio', d.admin && 'admin', d.group && 'groupe', d.premium && '👑 premium'].filter(Boolean).join(' · ') || 'libre'}`, `📬 Résultat : ${d.out === 'info' ? 'chez toi (mode discret)' : 'dans le chat'}`].filter((x) => x !== '')));
} });
Q('rechercher', { sub: 'Menus', aliases: ['search', 'cmd'], desc: 'Cherche une commande par mot-clé', usage: 'mot', run: (c) => {
  const q = noAccents(c.text).toLowerCase(); if (!q) return c.reply(MSG.args);
  const r = [...registry.values()].filter((d) => d.name.includes(q) || noAccents(d.desc).toLowerCase().includes(q) || (d.aliases || []).some((a) => a.includes(q)));
  c.reply(r.length ? card('🔎', `${r.length} résultat(s)`, [...r.slice(0, 20).map((d) => `${d.premium ? '👑' : '▸'} ${c.prefix}${d.name} — ${first(d.desc, 38)}`), r.length > 20 ? `… et ${r.length - 20} autres : précise.` : ''].filter(Boolean)) : '🕸️ Rien trouvé.');
} });
Q('commandes', { sub: 'Menus', desc: 'Nombre de commandes par catégorie', run: (c) => { const s = summary(); c.reply(card('📚', `${s.total} commandes`, [...keys.map((k) => `${CATS[k][0]} ${CATS[k][1]} : ${s.byCat[k] || 0}`)], `${s.premium} premium`)); } });
Q('hasard', { sub: 'Menus', aliases: ['aleatoire'], desc: 'Suggère une commande au hasard', run: (c) => { const d = pick([...registry.values()].filter((x) => !x.owner && !x.premium && x.cat !== 'jeux')); c.reply(`🎲 Essaie *${c.prefix}${d.name}* — ${d.desc}`); } });

Q('ping', { sub: 'État', desc: 'Test de réactivité', run: async (c) => { const t = Date.now(); const m = await c.reply('🏓 …'); const ms = Date.now() - t; await c.sock.sendMessage(m.key.remoteJid, { text: `🏓 Pong : *${ms} ms*`, edit: m.key }).catch(() => c.reply(`🏓 Pong : ${ms} ms`)); } });
Q('uptime', { sub: 'État', desc: 'Temps de fonctionnement', run: (c) => c.reply('⏱️ Debout depuis ' + duration(process.uptime() * 1000) + '. ' + gag()) });
Q('infos', { sub: 'État', aliases: ['botinfo'], desc: 'Fiche du bot', run: (c) => {
  const s = summary(), g = c.db.data.global;
  c.reply(card(T.logo, T.name, [kv('Version', config.version), kv('Commandes', `${s.total} (👑 ${s.premium})`), kv('Actif depuis', duration(process.uptime() * 1000)), kv('Mémoire', `${(process.memoryUsage().rss / 1048576).toFixed(0)} Mo`), kv('Exécutées', c.db.data.stats.commands), kv('Mode', g.mode), kv('Thème', theme().name), kv('Farce', level()), kv('Masquage', onOff(g.masquer).slice(2)), kv('Résultats', g.reponses)]));
} });
Q('systeme', { sub: 'État', aliases: ['sys'], desc: 'Informations système', run: (c) => c.reply(card('💻', 'Système', [`${os.type()} ${os.release()} (${os.arch()})`, `RAM : ${((os.totalmem() - os.freemem()) / 1073741824).toFixed(2)} / ${(os.totalmem() / 1073741824).toFixed(2)} Go`, `CPU : ${os.cpus()[0]?.model} × ${os.cpus().length}`, `Node ${process.version}`])) });
Q('diagnostic', { sub: 'État', aliases: ['diag', 'sante'], owner: true, desc: 'Vérifie Node, ffmpeg, yt-dlp, sharp, polices, IA : à lancer si quelque chose ne marche pas', run: async (c) => {
  const lines = [];
  const { nodeVersion, nodeMajor, warnings } = await import('../lib/compat.js');
  const { state: st } = await import('../lib/engine.js'), L = await import('../lib/log.js'), { heavy } = await import('../lib/media.js'), SS = await import('../lib/session.js');
  lines.push(nodeMajor >= 20 ? `✅ Node ${nodeVersion}` : `⚠️ Node ${nodeVersion} : Baileys 7 demande Node 20 ou plus (mets Node à jour)`);
  lines.push(`🖥️ ${config.platform.name}${config.platform.lowMemory ? ' · mode économe (1 tâche lourde à la fois)' : ''}`);
  const up = st.conn.openedAt ? duration(Date.now() - st.conn.openedAt) : 'non connecté';
  lines.push(`🔌 Baileys ${st.conn.baileys} · connecté depuis ${up}${st.conn.attempts ? ` · ${st.conn.attempts} reconnexion(s) récente(s)` : ''}`);
  if (st.conn.lastClose) lines.push(`↩️ Dernière coupure : ${st.conn.lastClose.code ?? '?'} — ${st.conn.lastClose.reason}`);
  const rss = process.memoryUsage().rss / 1048576;
  lines.push(`${rss > config.rssLimitMB * 0.85 ? '⚠️' : '🧠'} Mémoire du bot : ${rss.toFixed(0)} Mo (redémarrage propre à ${config.rssLimitMB} Mo) · files : ${heavy.media.active}+${heavy.media.queued} médias, ${heavy.net.active}+${heavy.net.queued} téléchargements`);
  lines.push(SS.stats.installed ? `✅ Session protégée (${SS.stats.atomicWrites} écriture(s) atomique(s))` : '⚠️ Écriture atomique de la session non active');
  const k = L.counters; const bad = k.badMac + k.noSession + k.decryptFail + k.undecryptable;
  lines.push(bad ? `⚠️ Chiffrement : ${k.undecryptable} message(s) illisible(s), ${k.badMac} Bad MAC, ${k.noSession} session(s) absente(s) → essaie .reparer, voir .logs baileys` : '✅ Aucun problème de déchiffrement depuis le démarrage');
  if (k.rateLimit || k.restricted) lines.push(`⚠️ WhatsApp ralentit/limite le compte (${k.rateLimit + k.restricted} alerte(s)) : espace les envois`);
  for (const w of warnings) lines.push('⚠️ ' + w);
  lines.push(typeof fetch === 'function' ? '✅ fetch disponible (réseau)' : '❌ fetch indisponible : aucune commande réseau ne fonctionnera');
  try { const s = await sharp(); const out = await s({ create: { width: 8, height: 8, channels: 3, background: '#e23636' } }).jpeg().toBuffer(); lines.push(`✅ sharp (images) v${s.versions?.sharp || '?'} · ${out.length} o`); } catch (e) { lines.push('⚠️ sharp (effets sur images) indisponible' + (config.platform.termux ? ' — normal sur Termux, les stickers marchent sans' : '') + ' : ' + String(e.message).slice(0, 90)); }
  try { const { textSvg } = await import('../lib/img.js'); const s = await sharp(); const b = await s({ create: { width: 200, height: 60, channels: 3, background: '#fff' } }).composite([{ input: textSvg({ width: 200, height: 60, lines: ['Texte'], size: 36, x: 100, y: 42 }) }]).raw().toBuffer(); const dark = [...b].filter((v) => v < 128).length; lines.push(dark > 200 ? '✅ polices (texte dans les images)' : '❌ polices : le texte ne s’affiche pas'); } catch (e) { lines.push('❌ polices : ' + String(e.message).slice(0, 100)); }
  for (const [n, bin, args] of [['ffmpeg (audio/vidéo/stickers animés)', 'ffmpeg', ['-version']], ['yt-dlp (téléchargeurs)', config.ytdlpPath, ['--version']]]) { const r = await run(bin, args); lines.push(r.ok ? `✅ ${n} : ${r.out.split('\n')[0].slice(0, 40)}` : `❌ ${n} : ${r.out.slice(0, 60)}`); }
  lines.push(`🎭 Stickers : moteur ${config.stickerEngine === 'auto' ? 'ffmpeg (sans sharp)' : config.stickerEngine}`);
  try { const { soundStickerStatus } = await import('../lib/soundsticker.js'); const st = await soundStickerStatus(); lines.push(st.ok ? '✅ Stickers sonores : format natif prêt (.stickeraudio)' : `⚠️ Stickers sonores : envoi natif indisponible (${st.reason}) → .stickeraudio enverra sticker + son séparés`); } catch {}
  lines.push(`🧠 IA : ${providers().join(' → ')}`);
  lines.push(`📬 Mode ${c.db.data.global.mode} · résultats ${c.db.data.global.reponses} · masquage ${c.db.data.global.masquer ? 'on' : 'off'}`);
  c.reply(card('🩺', 'Diagnostic', lines));
} });
Q('proprietaire', { sub: 'État', aliases: ['owner'], desc: 'Contact du proprio de CE déploiement (config.js → owners)', run: async (c) => {
  const n = config.owners[0]; await c.send({ contacts: { displayName: 'Proprio de Spider', contacts: [{ vcard: `BEGIN:VCARD\nVERSION:3.0\nFN:Proprio de Spider\nTEL;type=CELL;waid=${n}:+${n}\nEND:VCARD` }] } });
} });
Q('createur', { sub: 'État', open: true, noHide: true, aliases: ['credit', 'auteur', 'createurdubot'], desc: 'Identité du créateur de ce bot et état de la signature d’intégrité', run: (c) => c.reply(card('🕷️', 'Créateur de ce bot', [
  kv('Pseudo', CREATOR.pseudo), kv('Numéro', '+' + CREATOR.number), kv('Signature', identityBadge()), '',
  'Le proprio de CE déploiement (qui peut donner le premium et administrer le bot) se gère séparément avec *config.js → owners* — tape *.proprietaire*.',
])) });
Q('premium', { sub: 'État', desc: 'Ton statut premium', run: (c) => {
  const e = c.db.data.premium[c.num]; c.reply(c.isOwner ? '👑 Tu es le proprio : tout est ouvert.' : e === undefined ? `🔒 Pas premium. *${c.prefix}menupremium* pour voir ce que tu rates.` : e === 0 ? '👑 Premium illimité.' : `👑 Premium jusqu’au ${new Date(e).toLocaleString('fr-FR')}`);
} });
Q('statsbot', { sub: 'État', desc: 'Statistiques d’usage du bot', run: (c) => { const d = c.db.data; c.reply(card('📊', 'Statistiques', [kv('Commandes exécutées', d.stats.commands), kv('Utilisateurs connus', Object.keys(d.users).length), kv('Chats connus', Object.keys(d.chats).length), kv('Premium actifs', Object.keys(d.premium).length), kv('Vues uniques capturées', d.vvLog.length)])); } });
Q('prefixe', { sub: 'État', desc: 'Préfixe actuel', run: (c) => c.reply('🔧 Préfixe : ' + (c.db.data.global.prefix || config.prefixes.join('  ')) + '  (change avec .setprefix)') });
Q('vieprivee', { sub: 'Infos', aliases: ['privacy'], desc: 'Ce que le bot stocke et ce que font les protections', run: (c) => c.reply(card('🔐', 'Vie privée', ['• Le bot garde en local (data/db.json) : réglages, avertissements, compteurs de messages, notes, rappels.', '• L’anti vue unique, l’anti suppression et l’anti modification copient des messages vers le proprio : à n’utiliser que si les membres des chats concernés en sont informés.', '• Rien n’est envoyé à des tiers, hors commandes web, IA et téléchargeurs qui contactent leurs services.', '• *.antivvtout off* coupe la capture à tout moment.', '• *.autosavecontacts on* garde en local les numéros et noms des membres de tes groupes (carnet) : *.contactsvider* l’efface.'])) });
Q('signaler', { sub: 'Infos', aliases: ['suggestion'], desc: 'Envoie une suggestion ou un message au proprio (pas pour un bug : .bug, ni pour signaler quelqu’un : .signalermembre)', usage: 'message', run: async (c) => {
  if (!c.text) return c.reply(MSG.args); await c.sock.sendMessage(c.ownerJid, { text: `📩 Message de @${c.num} :\n${c.text}`, mentions: [c.sender] }); await c.reply(ok());
} });
