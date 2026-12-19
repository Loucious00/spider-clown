// Police stylée + transfert progressif (10 membres par heure)
import { db } from './db.js';
import { numOf, sleep } from './helpers.js';

const SC = 'ᴀʙᴄᴅᴇꜰɢʜɪᴊᴋʟᴍɴᴏᴘǫʀsᴛᴜᴠᴡxʏᴢ';
const KEEP = /(```[\s\S]*?```|`[^`\n]*`|https?:\/\/\S+|\S+@\S+|@\d+|(?<!\p{L})\.[a-z0-9]+|\S*\d\S*)/u;
export const fancy = (t) => String(t).split(KEEP).map((p, i) => (i % 2 ? p : p.normalize('NFD').replace(/[a-z]/g, (l) => SC[l.charCodeAt(0) - 97]).normalize('NFC'))).join('');
export function styled(cat, content) { // les résultats « à copier » restent normaux
  if (db.data.global.police !== 'on' || ['outils', 'web', 'ia', 'dl'].includes(cat)) return content;
  const out = { ...content };
  for (const k of ['text', 'caption']) if (typeof out[k] === 'string') out[k] = fancy(out[k]);
  return out;
}

export async function transfert(c) {
  if (!c.isOwner) return c.reply('🔒 Réservé au propriétaire du bot.');
  const mode = c.text.split(/\s+/)[0].toLowerCase(), t = db.data.global.transfert;
  if (mode === 'stop') { delete db.data.global.transfert; db.save(); return c.reply('🛑 Transfert arrêté.'); }
  if (mode === 'statut') return c.reply(t ? `📦 Restants : ${t.queue.length} · ajoutés : ${t.ok} · refusés : ${t.ko}` : '📭 Aucun transfert en cours.');
  if (t) return c.reply(`⏳ Un transfert est déjà en cours. ${c.prefix}teleporter stop`);
  const code = /chat\.whatsapp\.com\/([\w-]{10,})/.exec(c.text)?.[1];
  if (!code) return c.reply(`🕸️ ${c.prefix}teleporter auto <lien du groupe de destination>`);
  let dst, meta;
  try { dst = (await c.sock.groupGetInviteInfo(code)).id; meta = await c.sock.groupMetadata(dst); } catch { return c.reply('🕸️ Lien invalide, ou le bot n’est pas dans ce groupe.'); }
  const mine = [c.sock.user?.id, c.sock.user?.lid].filter(Boolean).map(numOf);
  if (!meta.participants.some((p) => p.admin && [p.id, p.phoneNumber].some((j) => j && mine.includes(numOf(j))))) return c.reply('🕸️ Le bot doit être admin du groupe de destination.');
  const there = new Set(meta.participants.flatMap((p) => [p.id, p.phoneNumber].filter(Boolean).map(numOf)));
  const queue = c.meta.participants.filter((p) => ![p.id, p.phoneNumber].some((j) => j && (there.has(numOf(j)) || mine.includes(numOf(j))))).map((p) => p.phoneNumber || p.id);
  if (!queue.length) return c.reply('🕸️ Tout le monde y est déjà.');
  db.data.global.transfert = { src: c.jid, dst, queue, ok: 0, ko: 0, next: 0 }; db.save();
  return c.reply(`📦 Transfert lancé : ${queue.length} membres, 10 par heure.\n${c.prefix}teleporter statut | stop`);
}

let busy = false;
export async function tickTransfert(sock, pause = () => sleep(15000 + Math.random() * 15000)) {
  const t = db.data.global.transfert;
  if (busy || !sock || !t || Date.now() < t.next) return;
  busy = true;
  try {
    t.next = Date.now() + 3600000;
    const lot = t.queue.splice(0, 10); db.save();
    for (const jid of lot) {
      if (db.data.global.transfert !== t) return; // .teleporter stop
      try { const [r] = await sock.groupParticipantsUpdate(t.dst, [jid], 'add'); r?.status === '200' ? t.ok++ : t.ko++; } catch { t.ko++; }
      db.save(); await pause();
    }
    if (!t.queue.length) { delete db.data.global.transfert; db.save(); await sock.sendMessage(t.src, { text: `✅ Transfert terminé : ${t.ok} ajoutés, ${t.ko} refusés.` }); }
  } finally { busy = false; }
}
