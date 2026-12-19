// Compréhension, humeurs, mémoire (surnom + XP, jamais le contenu des messages)
import { db } from './db.js';
import { ask } from './ai.js';
import { numOf, pick } from './helpers.js';
import { P, MOODS, NICKS } from './spider-nouchi.js';

const recent = new Map(), lastTalk = new Map();
export function fresh(key, list) {
  const used = recent.get(key) || [];
  const pool = list.filter((x) => !used.includes(x));
  const v = pick(pool.length ? pool : list);
  recent.set(key, [...used, v].slice(1 - list.length));
  if (recent.size > 2000) recent.delete(recent.keys().next().value);
  return v;
}
export const cfg = (chat) => (chat.spider ||= { mode: 'off', react: false, ai: false, mood: 'normal', fixed: false, until: 0 });
export function mood(chat) {
  const s = cfg(chat);
  if (!s.fixed && Date.now() > s.until) { s.mood = pick(Object.keys(MOODS)); s.until = Date.now() + (20 + Math.random() * 20) * 60000; db.save(); }
  return s.mood;
}
export const prof = (u) => (u.sp ||= { xp: 0, n: 0, rep: 0, nick: '', last: 0 });
export const nick = (u) => (prof(u).nick ||= pick(NICKS));
export const levelOf = (xp) => Math.floor(Math.sqrt(xp / 50)) + 1;
export function gain(u) { // 1 gain par minute : le spam ne rapporte rien
  const p = prof(u); p.n++;
  if (Date.now() - p.last >= 60000) { p.last = Date.now(); p.xp += 5 + Math.floor(Math.random() * 6); }
  db.save();
}
const norm = (t) => t.toLowerCase().normalize('NFD').replace(/\p{M}/gu, '').replace(/’/g, "'");
const CRISE = /suicid|envie de mourir|veux mourir|en finir avec (la|ma) vie|me tuer/;
export function detect(text) {
  const t = norm(text).trim();
  if (/mort de rire|\b(mdr|ptdr|lol|haha)|😂|🤣/u.test(t) && !CRISE.test(t)) return 'blague';
  if (CRISE.test(t) || /\b(deces|decedee?|est morte?|deuil|hopital|malade|triste|deprime|enterrement|accident|je vais mal|aide[- ]moi)\b/.test(t)) return 'serieux';
  if (/\b(con|idiot|imbecile|nul|stupide|bete|gaou|ta gueule|tg|la ferme)\b/.test(t)) return 'insulte';
  if (/\b(merci|mrc)\b/.test(t)) return 'merci';
  if (/\b(bye|bonne nuit|au revoir|a demain|a plus)\b/.test(t)) return 'aurevoir';
  if (/^(salut|slt|bonjour|bjr|bonsoir|bsr|yo|hello|coucou|cc|wesh|weh|on dit quoi)\b/.test(t)) return 'salut';
  if (/\b(bravo|genial|fort|belle|beau|meilleur|magnifique|je t'aime|chef)\b/.test(t)) return 'compliment';
  if (/\?$|^(pourquoi|comment|est-ce|c'est quoi|qui|quand)\b/.test(t)) return 'question';
  if (/^[\p{Extended_Pictographic}\p{Emoji_Modifier}\u200d\ufe0f\s]+$/u.test(t)) return 'emoji';
  return 'autre';
}
export function compose(kind, m, key, who) {
  if (kind === 'serieux') return fresh(key + kind, P.serieux);
  const lazy = m === 'paresseux' && Math.random() < 0.6;
  let out = fresh(key + (lazy ? 'p' : kind), lazy ? P.paresse : P[kind]).replaceAll('{n}', who);
  if (!lazy && Math.random() < 0.45) out += ' ' + fresh(key + m, MOODS[m]);
  return out;
}
async function viaIA(text, m, who) {
  let timer;
  const system = `Tu es SPIDER THE CLOWN, personnage narcissique, nonchalant, moqueur, humeur ${m}, avec du nouchi ivoirien naturel. Interlocuteur : ${who}. Réponds en 1 à 2 phrases, sans propos haineux, sexuels ni dangereux. Si le sujet est grave, abandonne le personnage.`;
  try {
    const r = await Promise.race([ask([{ role: 'user', content: text.slice(0, 500) }], { system }), new Promise((_, no) => { timer = setTimeout(no, 12000); })]);
    return r?.text?.trim();
  } catch { return null; } finally { clearTimeout(timer); }
}
export async function spiderTalk(c, text) {
  const s = c.chat.spider;
  if (!s || db.data.banned.includes(c.num)) return false;
  const m = mood(c.chat), kind = detect(text);
  const ids = [c.botNum, numOf(c.sock.user?.id || ''), numOf(c.sock.user?.lid || '')].filter(Boolean);
  const msg = c.m?.message?.extendedTextMessage?.contextInfo;
  const direct = !c.isGroup || /\bspider\b/i.test(text) || [...(c.info?.mentions || []), msg?.participant || ''].some((j) => j && ids.includes(numOf(j)));
  if (s.react && Math.random() < 0.25 && kind !== 'serieux') {
    const e = { salut: '👋', insulte: '🥱', compliment: '👑', blague: '🤡', merci: '🕷️' }[kind];
    if (e) await c.react(e);
  }
  if (s.mode === 'off') return false;
  const chance = { mention: 0, rare: 0.05, souvent: 0.2 }[s.mode] || 0;
  if (!direct && (kind === 'serieux' || Math.random() >= chance)) return false;
  if (Date.now() - (lastTalk.get(c.jid) || 0) < 6000 && kind !== 'serieux') return false;
  lastTalk.set(c.jid, Date.now());
  if (direct) gain(c.user);
  let out = CRISE.test(norm(text))
    ? 'Là je laisse le clown de côté. Ce que tu dis compte vraiment. Si tu es en danger maintenant, appelle les urgences ou va voir quelqu’un près de toi, et ne reste pas seul(e). À qui peux-tu écrire tout de suite ?'
    : null;
  if (!out && s.ai && direct && kind !== 'serieux') out = await viaIA(text, m, nick(c.user));
  out ||= compose(kind, m, c.jid, nick(c.user));
  await c.sock.sendMessage(c.jid, { text: out }, { quoted: c.m });
  return true;
}
