// ============================================================
//  Moteur des jeux de société : sessions, joueurs, E/S, minuteries
// ============================================================
import { numOf, jidOf } from '../helpers.js';

export const sessions = new Map(); // jid du chat → session
export const NUM = ['0️⃣', '1️⃣', '2️⃣', '3️⃣', '4️⃣', '5️⃣', '6️⃣', '7️⃣', '8️⃣', '9️⃣', '🔟'];
export const numEmoji = (n) => (n >= 0 && n <= 10 ? NUM[n] : String(n));

// Un joueur est identifié par son numéro (résolu si possible) ; ids = toutes les formes connues (LID compris)
export function mkPlayer(c) {
  const parts = c.meta?.participants || [];
  const sender = c.sender;
  const entry = parts.find((p) => [p.id, p.lid, p.phoneNumber].filter(Boolean).some((x) => numOf(x) === numOf(sender) || numOf(x) === c.num));
  const ids = new Set([c.num, numOf(sender), entry && numOf(entry.id), entry && numOf(entry.lid), entry && numOf(entry.phoneNumber)].filter(Boolean));
  const phone = entry?.phoneNumber && String(entry.phoneNumber).includes('@') ? entry.phoneNumber : sender.endsWith('@s.whatsapp.net') ? sender : jidOf(c.num);
  return { id: c.num, jid: sender, dm: phone, name: c.pushName || '', ids };
}

// Joueur virtuel : l'adversaire IA (algorithme de jeu réel, pas un appel à un modèle de langage —
// trop lent et imprévisible pour un coup de jeu). Reconnu partout où un "vrai" joueur l'est.
export function mkAI(name = '🤖 IA') {
  return { id: 'ia', jid: 'ia@bot', dm: null, name, ids: new Set(['ia']), isAI: true };
}

export const tag = (p) => (p.isAI ? `🤖 *${p.name || 'IA'}*` : '@' + numOf(p.jid));
export const same = (p, q) => p.id === q.id;
export const indexOf = (s, c) => s.players.findIndex((p) => p.id === c.num || p.ids.has(c.num) || p.ids.has(numOf(c.sender)));

export function createSession({ sock, chat, def, host }) {
  const s = { id: def.id, def, sock, chat, host, players: [host], phase: 'lobby', state: {}, timers: new Set(), created: Date.now(), touched: Date.now() };
  sessions.set(chat, s);
  return s;
}

export function endSession(chatOrSession) {
  const s = typeof chatOrSession === 'string' ? sessions.get(chatOrSession) : chatOrSession;
  if (!s) return;
  s.phase = 'end';
  for (const t of s.timers) clearTimeout(t);
  s.timers.clear();
  if (sessions.get(s.chat) === s) sessions.delete(s.chat);
}

// Entrées/sorties d'une session (mockable dans les tests)
export function ioFor(s) {
  const mentionsIn = (text) => s.players.filter((p) => !p.isAI && text.includes(tag(p))).map((p) => p.jid);
  const io = {
    s,
    async say(text) { s.touched = Date.now(); try { await s.sock.sendMessage(s.chat, { text, mentions: mentionsIn(text) }); } catch (e) { console.error('Jeu :', e.message); } },
    async dm(p, text) {
      if (p.isAI) return true; // l'IA n'a pas besoin d'un message privé : elle "connaît" déjà l'état du jeu
      try { await s.sock.sendMessage(p.dm, { text, mentions: mentionsIn(text) }); return true; }
      catch { await io.say(`⚠️ Je n’arrive pas à écrire en privé à ${tag(p)}. Envoie-moi un message privé « salut » puis réessaie.`); return false; }
    },
    later(ms, fn) {
      const t = setTimeout(() => { s.timers.delete(t); if (s.phase !== 'end') Promise.resolve(fn()).catch((e) => console.error('Jeu (minuterie) :', e)); }, Math.max(1, ms * (s.speed || 1)));
      s.timers.add(t);
      return t;
    },
    clear(t) { clearTimeout(t); s.timers.delete(t); },
    end() { endSession(s); },
  };
  return io;
}

export function sessionForDM(c, gameId) {
  for (const s of sessions.values()) if ((!gameId || s.id === gameId) && s.phase !== 'end' && indexOf(s, c) >= 0) return s;
  return null;
}

export function lobbyText(s) {
  const d = s.def;
  return [
    `${d.emoji} *${d.name.toUpperCase()}* — salle d’attente`,
    `👑 Hôte : ${tag(s.host)}`,
    `👥 Joueurs (${s.players.length}/${d.max}, minimum ${d.min}) :`,
    ...s.players.map((p, i) => `${numEmoji(i + 1)} ${tag(p)}`),
    '',
    `➕ *.rejoindre* pour entrer · ▶️ *.lancerjeu* pour démarrer · ❌ *.stopjeu* pour annuler`,
  ].join('\n');
}

// Nettoyage des parties abandonnées (appelé chaque minute)
export function sweep(maxIdleMs = 45 * 60 * 1000) {
  const now = Date.now();
  for (const s of [...sessions.values()]) if (now - s.touched > maxIdleMs) { try { s.sock.sendMessage(s.chat, { text: `⌛ Partie de ${s.def.name} abandonnée : je range le chapiteau.` }).catch(() => {}); } catch {} endSession(s); }
}
