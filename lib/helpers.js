import crypto from 'node:crypto';

export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
export const pick = (a) => a[Math.floor(Math.random() * a.length)];
export const rand = (min, max) => Math.floor(Math.random() * (max - min + 1)) + min;
export const shuffle = (arr) => { const a = [...arr]; for (let i = a.length - 1; i > 0; i--) { const j = crypto.randomInt(i + 1); [a[i], a[j]] = [a[j], a[i]]; } return a; };
export const numOf = (jid) => String(jid || '').split('@')[0].split(':')[0].replace(/\D/g, '');
export const jidOf = (n) => numOf(n) + '@s.whatsapp.net';
export const parseNum = (s) => Number(String(s ?? '').trim().replace(/\s/g, '').replace(',', '.'));
export const md5 = (s) => crypto.createHash('md5').update(s).digest('hex');
export const clamp = (n, a, b) => Math.min(b, Math.max(a, n));

export function duration(ms) {
  const s = Math.max(0, Math.floor(ms / 1000));
  const d = Math.floor(s / 86400), h = Math.floor((s % 86400) / 3600), m = Math.floor((s % 3600) / 60), sec = s % 60;
  return [d && d + 'j', h && h + 'h', m && m + 'min', (sec || !(d || h || m)) && sec + 's'].filter(Boolean).join(' ');
}

// '10m', '2h', '1d', '1h30m', '45s' -> millisecondes (0 si invalide)
export function parseDuration(str) {
  const re = /(\d+)\s*(sem|min|s|m|h|j|d|w)/gi;
  const mult = { s: 1e3, m: 6e4, min: 6e4, h: 36e5, j: 864e5, d: 864e5, sem: 6048e5, w: 6048e5 };
  let t = 0, mt;
  while ((mt = re.exec(str || ''))) t += Number(mt[1]) * mult[mt[2].toLowerCase()];
  return t;
}

export function chunk(text, size = 3300) {
  const out = [];
  let cur = '';
  for (const line of String(text).split('\n')) {
    if ((cur + '\n' + line).length > size && cur) { out.push(cur); cur = line; }
    else cur = cur ? cur + '\n' + line : line;
  }
  if (cur) out.push(cur);
  return out;
}

// ---- Analyse d'un message WhatsApp (indépendante de Baileys) ----
const WRAPPERS = ['ephemeralMessage', 'viewOnceMessage', 'viewOnceMessageV2', 'viewOnceMessageV2Extension', 'deviceSentMessage', 'futureProofMessage', 'documentWithCaptionMessage', 'editedMessage'];

export function unwrap(msg) {
  let cur = msg, viewOnce = false;
  for (let i = 0; i < 8 && cur; i++) {
    const k = WRAPPERS.find((w) => cur[w]);
    if (!k) break;
    if (k.startsWith('viewOnce')) viewOnce = true;
    cur = cur[k].message;
  }
  if (cur) {
    const k = Object.keys(cur).find((x) => cur[x] && cur[x].viewOnce === true);
    if (k) viewOnce = true;
  }
  return { content: cur, viewOnce };
}

export function analyse(message) {
  const { content, viewOnce } = unwrap(message || {});
  if (!content) return null;
  const type = Object.keys(content).find((k) => k !== 'messageContextInfo' && k !== 'senderKeyDistributionMessage') || '';
  const node = content[type];
  const text =
    (typeof content.conversation === 'string' && content.conversation) ||
    node?.text || node?.caption || node?.selectedButtonId || node?.singleSelectReply?.selectedRowId || '';
  const ci = (node && typeof node === 'object' && node.contextInfo) || {};
  return {
    content, type, node, text, viewOnce,
    kind: type.replace('Message', ''),
    mentions: ci.mentionedJid || [],
    forwarded: !!ci.isForwarded,
    quoted: ci.quotedMessage || null,
    quotedParticipant: ci.participant || null,
    quotedStanza: ci.stanzaId || null,
  };
}

export const MEDIA_KINDS = ['image', 'video', 'audio', 'sticker', 'document', 'ptv'];
export const isMediaInfo = (i) => !!i && MEDIA_KINDS.includes(i.kind);
export const noAccents = (s) => String(s).normalize('NFD').replace(/[\u0300-\u036f]/g, '');
export const escapeXml = (t) => String(t).replace(/[&<>"']/g, (m) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[m]);
export const first = (s, n) => (String(s).length > n ? String(s).slice(0, n - 1) + '…' : String(s));
