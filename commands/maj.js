// ============================================================
//  🆕 Nouveautés WhatsApp (nov. 2026) prises en charge par le bot
//  • messages programmés  → .planifier / .planifies / .annulerplan
//  • groupes jusqu'à 1 500 membres → .capacite (+ listes découpées dans .membres / .tagall)
//  • vues uniques TEXTE → gérées par l'anti vue unique (voir .nouveautes)
//  • étiquettes de membre → .etiquettemoi
//  Le bot passe par une API non officielle (Baileys) : tout ce que WhatsApp réserve à ses applications
//  (Zaps, sauvegarde cloud…) n'est pas accessible — .nouveautes dit lequel est quoi.
//  • stickers sonores (déc. 2026) → .stickeraudio / .sticker son (voir lib/soundsticker.js)
// ============================================================
import fs from 'node:fs';
import path from 'node:path';
import { cmd } from '../lib/core.js';
import config from '../config.js';
import { duration, first } from '../lib/helpers.js';
import { ok, err, MSG } from '../lib/theme.js';
import { card, kv, bar } from '../lib/ui.js';

const M = (name, o) => cmd({ cat: 'maj', ...o, name });
const safe = (fn) => async (c) => { try { await fn(c); } catch (e) { await c.reply(`${err()}\n_${String(e.message).slice(0, 200)}_`); } };
const fmt = (t) => new Date(t).toLocaleString('fr-FR', { weekday: 'short', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });
const MIN = 60000, DAY = 86400000;

// ---------- Lecture de « quand » : durée (2h30m), heure (14:30), « demain 9h », date (25/12 08:00) ----------
export function parseWhen(args, now = Date.now()) {
  const a = [...args];
  if (!a.length) return null;
  const dur = /^((\d+\s*(sem|min|s|m|h|j|d|w))+)$/i;
  const hm = (tok) => { const m = /^(\d{1,2})\s*(?:h|:)\s*(\d{2})?$/i.exec(tok || ''); if (!m) return null; const h = +m[1], mi = m[2] ? +m[2] : 0; return h < 24 && mi < 60 ? [h, mi] : null; };
  const base = new Date(now);
  if (dur.test(a[0])) {
    const re = /(\d+)\s*(sem|min|s|m|h|j|d|w)/gi, mult = { s: 1e3, m: 6e4, min: 6e4, h: 36e5, j: DAY, d: DAY, sem: 7 * DAY, w: 7 * DAY };
    let t = 0, mt; while ((mt = re.exec(a[0]))) t += Number(mt[1]) * mult[mt[2].toLowerCase()];
    return t ? { at: now + t, rest: a.slice(1).join(' ') } : null;
  }
  const tomorrow = /^demain$/i.test(a[0]);
  if (tomorrow || /^aujourd.?hui$/i.test(a[0])) {
    const t = hm(a[1]); if (!t) return null;
    const d = new Date(base); d.setDate(d.getDate() + (tomorrow ? 1 : 0)); d.setHours(t[0], t[1], 0, 0);
    return { at: d.getTime(), rest: a.slice(2).join(' ') };
  }
  let t = hm(a[0]);
  if (t) { const d = new Date(base); d.setHours(t[0], t[1], 0, 0); if (d.getTime() <= now) d.setDate(d.getDate() + 1); return { at: d.getTime(), rest: a.slice(1).join(' ') }; }
  const dm = /^(\d{1,2})\/(\d{1,2})(?:\/(\d{2,4}))?$/.exec(a[0]);
  if (dm) {
    const day = +dm[1], mon = +dm[2] - 1; let year = dm[3] ? +dm[3] : base.getFullYear(); if (year < 100) year += 2000;
    const tt = hm(a[1]) || [9, 0], used = hm(a[1]) ? 2 : 1;
    const d = new Date(year, mon, day, tt[0], tt[1], 0, 0);
    if (d.getMonth() !== mon) return null; // 31/02…
    if (!dm[3] && d.getTime() <= now) d.setFullYear(year + 1);
    return { at: d.getTime(), rest: a.slice(used).join(' ') };
  }
  return null;
}

const usage = `🕷️ *Messages planifiés* (comme les « messages programmés » de WhatsApp)
▸ *.planifier 2h30m Bonne nuit !*
▸ *.planifier 14:30 Réunion maintenant*
▸ *.planifier demain 9h Bon courage*
▸ *.planifier 25/12 08:00 Joyeux Noël !*
Pour une photo/vidéo : réponds-y avec *.planifier …* (légende facultative).
Délai : de ${Math.round(config.schedule.minSec / 60)} min à ${config.schedule.maxDays} jours · le bot doit être allumé à l’heure dite.`;

M('planifier', { sub: 'Messages planifiés', premium: true, out: 'chat', aliases: ['programmermsg', 'schedule', 'plan'], desc: 'Envoie un message (texte, photo ou vidéo) plus tard, dans ce chat', usage: 'quand texte', run: safe(async (c) => {
  const w = parseWhen(c.args);
  if (!w) return c.reply(usage);
  const { minSec, maxDays, maxPerChat } = config.schedule, now = Date.now();
  if (w.at - now < minSec * 1000) return c.reply(`⏳ Trop proche : minimum ${Math.round(minSec / 60)} min.`);
  if (w.at - now > maxDays * DAY) return c.reply(`📅 Trop loin : maximum ${maxDays} jours (comme sur WhatsApp).`);
  const list = (c.db.data.outbox ||= []);
  if (list.filter((o) => o.jid === c.jid).length >= maxPerChat) return c.reply(`🕸️ Déjà ${maxPerChat} messages planifiés dans ce chat. Utilise *.planifies* puis *.annulerplan*.`);
  const id = c.db.data.nextOutboxId++;
  const item = { id, at: w.at, jid: c.jid, text: w.rest, by: c.sender, created: now };
  const media = await c.mediaFile(['image', 'video'], { maxMB: 16 }).catch((e) => { if (/trop lourd/i.test(e.message)) throw e; return null; });
  if (media) {
    try {
      const dir = path.join(path.dirname(config.dataFile), 'planifies'); fs.mkdirSync(dir, { recursive: true });
      item.file = path.join(dir, `${id}${path.extname(media.path) || (media.kind === 'video' ? '.mp4' : '.jpg')}`);
      fs.copyFileSync(media.path, item.file); item.kind = media.kind; item.mime = media.mime;
    } finally { media.cleanup(); }
  }
  if (!item.text && !item.file) { c.db.data.nextOutboxId--; return c.reply(usage); }
  list.push(item); c.db.save();
  c.reply(`⏰ *Planifié #${id}* — ${fmt(w.at)} (dans ${duration(w.at - now)})\n${item.file ? `${item.kind === 'video' ? '🎬 vidéo' : '🖼️ photo'}${item.text ? ' + ' : ''}` : ''}${first(item.text, 120)}`);
}) });

M('planifies', { sub: 'Messages planifiés', premium: true, aliases: ['plans'], desc: 'Liste les messages planifiés de ce chat (« tout » pour tous, propriétaire)', usage: '[tout]', run: safe(async (c) => {
  const all = c.isOwner && /^tout$/i.test(c.args[0] || '');
  const l = (c.db.data.outbox || []).filter((o) => all || o.jid === c.jid).sort((a, b) => a.at - b.at);
  if (!l.length) return c.reply('🕸️ Aucun message planifié.');
  c.reply(card('⏰', 'Messages planifiés', l.slice(0, 25).map((o) => `#${o.id} · ${fmt(o.at)} (dans ${duration(o.at - Date.now())})${all ? ` · ${o.jid.split('@')[0]}` : ''}\n   ${o.file ? (o.kind === 'video' ? '🎬 ' : '🖼️ ') : ''}${first(o.text || '(média)', 60)}`), 'Annuler : .annulerplan numéro'));
}) });

M('annulerplan', { sub: 'Messages planifiés', premium: true, aliases: ['planannuler'], desc: 'Annule un message planifié (numéro, ou « tout » pour ce chat)', usage: 'numéro|tout', run: safe(async (c) => {
  const list = (c.db.data.outbox ||= []);
  const mine = (o) => c.isOwner || o.by === c.sender;
  const kill = (o) => { c.db.data.outbox = c.db.data.outbox.filter((x) => x !== o); if (o.file) { try { fs.rmSync(o.file, { force: true }); } catch {} } };
  if (/^tout$/i.test(c.args[0] || '')) { const t = list.filter((o) => o.jid === c.jid && mine(o)); t.forEach(kill); c.db.save(); return c.reply(`${ok()} ${t.length} annulé(s).`); }
  const o = list.find((x) => x.id === Number(c.args[0]));
  if (!o) return c.reply(MSG.args);
  if (!mine(o)) return c.reply('🕸️ Ce message a été planifié par quelqu’un d’autre.');
  kill(o); c.db.save(); c.reply(ok());
}) });

// ---------- Groupes jusqu'à 1 500 membres ----------
M('capacite', { sub: 'Groupes', group: true, out: 'chat', aliases: ['places', 'quota'], desc: 'Remplissage du groupe (la limite WhatsApp est passée à 1 500 membres)', run: safe(async (c) => {
  const n = c.meta.participants.length, max = config.groupMax, admins = c.meta.participants.filter((p) => p.admin).length;
  const lines = [kv('Membres', `${n} / ${max}`), `${bar(n, max, 12)} ${Math.round((n / max) * 100)} %`, kv('Places libres', max - n), kv('Admins', admins)];
  if (n > 256) lines.push('', 'ℹ️ Gros groupe : les listes (.membres, .tagall) sont envoyées en plusieurs messages pour rester lisibles et fiables.');
  c.reply(card('👥', c.meta.subject || 'Groupe', lines, 'Limite relevée à 1 500 membres (nov. 2026)'));
}) });

// ---------- Étiquette de membre (« member tags ») ----------
M('etiquettemoi', { sub: 'Groupes', owner: true, group: true, out: 'chat', aliases: ['membertag', 'montag'], desc: 'Définit TON étiquette de membre dans ce groupe (texte court affiché à côté de ton nom) — expérimental', usage: 'texte', run: safe(async (c) => {
  if (typeof c.sock.updateMemberLabel !== 'function') return c.reply('🕸️ Cette version de Baileys ne gère pas encore les étiquettes de membre. Mets à jour la bibliothèque (voir README).');
  const label = c.text.slice(0, 30);
  await c.sock.updateMemberLabel(c.jid, label);
  c.reply(label ? `${ok()} Étiquette : *${label}*` : `${ok()} Étiquette retirée.`);
}) });

// ---------- Ce qui est (et n'est pas) pris en charge ----------
export const NEWS = [
  ['✅', 'Messages programmés (10 min → 14 j)', 'Équivalent bot : *.planifier* (texte, photo, vidéo) · *.planifies* · *.annulerplan*. Le bot doit être allumé à l’heure dite.'],
  ['✅', 'Groupes jusqu’à 1 500 membres', '*.capacite* ; *.membres* et *.tagall* découpent les listes en plusieurs messages.'],
  ['🟡', 'Messages texte à vue unique', 'L’anti vue unique tente de les capturer. WhatsApp les protège (pas de copie/transfert) : si l’appareil lié ne reçoit pas le texte, rien à capturer.'],
  ['🟡', 'Étiquettes de membre', '*.etiquettemoi* (expérimental, selon la version de Baileys).'],
  ['✅', 'Réactions-stickers', 'Reçues sans erreur (ignorées par le bot).'],
  ['🟡', 'Stickers sonores (déc. 2026)', '*.stickeraudio* (ou *.sticker son*) : une vidéo devient un sticker animé qui joue son son. Envoi expérimental (format non publié par WhatsApp) : s’il est refusé, le sticker et son son partent séparément.'],
  ['❌', 'Zaps · sauvegarde cloud · thèmes partagés', 'Réservés aux applications officielles : l’API utilisée par le bot ne les expose pas (pour l’instant).'],
];
M('nouveautes', { sub: 'Infos', open: false, aliases: ['majwhatsapp', 'whatsappnews'], desc: 'Les nouveautés WhatsApp (nov. 2026) : lesquelles le bot gère', run: safe(async (c) => {
  c.reply(card('🆕', 'WhatsApp — nouveautés', NEWS.flatMap(([i, t, d]) => [`${i} *${t}*`, `   ${d}`, '']).slice(0, -1), 'Mise à jour : déc. 2026'));
}) });
