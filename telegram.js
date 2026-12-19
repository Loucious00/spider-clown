// ============================================================
//  🕷️🤡 SPIDER LE CLOWN V6 — passerelle Telegram (/pair)
//  Chaque numéro lié = un processus Spider isolé (session + réglages propres).
//
//  Variables d'environnement :
//    TELEGRAM_TOKEN  (obligatoire) jeton donné par @BotFather
//    ADMIN_IDS       identifiants Telegram admins, séparés par des virgules (/id les donne)
//    MAX_SESSIONS    nombre max de numéros liés en même temps (défaut 5)
// ============================================================
import './lib/compat.js'; // EN PREMIER : rustines fetch/AbortSignal pour Node ancien
import { fork } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const TOKEN = process.env.TELEGRAM_TOKEN;
if (!TOKEN) { console.error('Définis TELEGRAM_TOKEN (voir @BotFather sur Telegram).'); process.exit(1); }

// Filet de sécurité : une erreur isolée ne doit jamais tuer toute la passerelle en silence.
process.on('unhandledRejection', (e) => console.error('🕸️ Rejet non géré (la passerelle continue) :', e?.stack || e?.message || e));
process.on('uncaughtException', (e) => console.error('🕸️ Erreur non interceptée (la passerelle continue) :', e?.stack || e?.message || e));
const ADMINS = (process.env.ADMIN_IDS || '').split(',').map((s) => s.trim()).filter(Boolean);
const MAX = Number(process.env.MAX_SESSIONS || 5);
const PAIR_TIMEOUT = 4 * 60 * 1000;
const ROOT = path.resolve('sessions');
const STATE = path.resolve('data/telegram-sessions.json');
const API = `https://api.telegram.org/bot${TOKEN}`;

fs.mkdirSync(ROOT, { recursive: true });
fs.mkdirSync(path.dirname(STATE), { recursive: true });

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let registry = {}; // numéro -> { tg, since }
try { registry = JSON.parse(fs.readFileSync(STATE, 'utf8')); } catch {}
const save = () => fs.writeFileSync(STATE, JSON.stringify(registry, null, 1));
const running = new Map(); // numéro -> { child, linked, stopping, restarts, timer }
const attempts = new Map(); // tg id -> [timestamps]

async function api(method, body = {}) {
  const r = await fetch(`${API}/${method}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body), signal: AbortSignal.timeout(65000) });
  return r.json();
}
const say = (chat, text) => api('sendMessage', { chat_id: chat, text, parse_mode: 'HTML', disable_web_page_preview: true }).catch(() => {});
const isAdmin = (id) => ADMINS.includes(String(id));
const mask = (n) => n.slice(0, 3) + '•••••' + n.slice(-3);
const dirOf = (n) => path.join(ROOT, n);

function isRegistered(n) {
  try { return JSON.parse(fs.readFileSync(path.join(dirOf(n), 'auth', 'creds.json'), 'utf8')).registered === true; } catch { return false; }
}

// ---------- Lancement d'une session Spider ----------
function launch(number, chat) {
  const dir = dirOf(number);
  fs.mkdirSync(dir, { recursive: true });
  const entry = running.get(number) || { linked: false, stopping: false, restarts: 0, codes: 0 };
  const child = fork(path.resolve('index.js'), [], {
    env: { ...process.env, OWNERS: number, PAIRING_NUMBER: number, SESSION_DIR: path.join(dir, 'auth'), DATA_FILE: path.join(dir, 'db.json') },
    stdio: ['ignore', 'ignore', 'inherit', 'ipc'],
  });
  entry.child = child;
  running.set(number, entry);
  if (!entry.linked && isRegistered(number)) entry.linked = true;

  if (!entry.linked) {
    clearTimeout(entry.timer);
    entry.timer = setTimeout(async () => {
      if (entry.linked) return;
      await stop(number, true);
      if (chat) say(chat, '⌛ Délai dépassé : le code n’a pas été saisi à temps. Relance <code>/pair</code> pour un nouveau code.');
    }, PAIR_TIMEOUT);
  }

  child.on('message', async (m) => {
    if (m.type === 'pairing-code' && chat && entry.codes < 2) {
      entry.codes++;
      const code = String(m.code).replace(/(.{4})(.{4})/, '$1-$2');
      await say(chat, `🕷️ <b>Ton code de jumelage :</b>\n\n<code>${code}</code>\n\nSur ton téléphone : WhatsApp → <b>Appareils connectés</b> → <b>Associer avec un numéro de téléphone</b> → saisis ce code.\n⏱️ Il expire vite, fais-le maintenant.`);
    }
    if (m.type === 'pairing-error' && chat) await say(chat, `🕸️ Impossible de générer le code : ${m.error}\nVérifie le numéro (format international, sans +).`);
    if (m.type === 'open' && !entry.linked) {
      entry.linked = true; clearTimeout(entry.timer);
      if (chat) await say(chat, '✅ <b>Connecté !</b> Spider le Clown V6 est actif sur ton numéro.\nEnvoie <code>.menu</code> depuis WhatsApp (à toi-même ou dans un groupe).\nPour te déconnecter : <code>/unpair</code>.');
    }
    if (m.type === 'logged-out') { await stop(number, true); if (chat || registry[number]) say(chat || registry[number].tg, '🔌 Ta session WhatsApp a été déconnectée depuis le téléphone. Utilise /pair pour te reconnecter.'); }
  });

  child.on('exit', async () => {
    const e = running.get(number);
    if (!e || e.stopping) return;
    if (!e.linked) return stop(number, true);
    if (e.restarts++ < 10) { await sleep(5000 + e.restarts * 2000); if (running.get(number) && !running.get(number).stopping) launch(number, null); }
  });
}

async function stop(number, wipe = false, logout = false) {
  const e = running.get(number);
  if (e) {
    e.stopping = true; clearTimeout(e.timer);
    if (logout) { e.child.send?.({ type: 'logout' }); await sleep(4000); }
    try { e.child.kill(); } catch {}
    running.delete(number);
  }
  if (wipe) { fs.rmSync(dirOf(number), { recursive: true, force: true }); delete registry[number]; save(); }
}

// ---------- Commandes Telegram ----------
const HELP = `🕷️🤡 <b>Spider le Clown V6</b>

<code>/pair 33612345678</code> : lie ton WhatsApp au bot (numéro en format international, sans + ni espaces)
<code>/status</code> : état de ta session
<code>/unpair</code> : déconnecte et supprime ta session
<code>/id</code> : ton identifiant Telegram

⚠️ Une fois lié, le bot agit comme un appareil connecté sur ton compte : ne le fais que pour <b>ton propre numéro</b>. Ne saisis jamais un code reçu d'un inconnu.`;

async function handle(msg) {
  if (!msg?.text || msg.chat.type !== 'private') return;
  const chat = msg.chat.id, uid = msg.from.id;
  const [raw, ...args] = msg.text.trim().split(/\s+/);
  const cmd = raw.split('@')[0].toLowerCase();
  const mine = Object.entries(registry).find(([, v]) => v.tg === uid)?.[0];

  if (cmd === '/start' || cmd === '/aide' || cmd === '/help') return say(chat, HELP);
  if (cmd === '/id') return say(chat, `Ton identifiant Telegram : <code>${uid}</code>`);

  if (cmd === '/pair') {
    const number = (args.join('') || '').replace(/\D/g, '');
    if (number.length < 8 || number.length > 15) return say(chat, '🤡 Format : <code>/pair 33612345678</code> (indicatif pays inclus, sans + ni 0 devant).');
    if (number.startsWith('0')) return say(chat, '🤡 Retire le 0 initial et mets l’indicatif du pays (ex : 33 pour la France).');
    if (registry[number] && registry[number].tg !== uid) return say(chat, '🚫 Ce numéro est déjà lié à un autre compte Telegram.');
    if (mine && mine !== number) return say(chat, `🚫 Tu as déjà un numéro lié (${mask(mine)}). Utilise /unpair d’abord.`);
    if (running.get(number)?.linked) return say(chat, '✅ Ce numéro est déjà connecté. Utilise /status ou /unpair.');
    if (!isAdmin(uid)) {
      const now = Date.now(), list = (attempts.get(uid) || []).filter((t) => now - t < 864e5);
      if (list.length >= 3) return say(chat, '⏳ Trop d’essais aujourd’hui (3 max). Réessaie demain.');
      list.push(now); attempts.set(uid, list);
    }
    if (!running.has(number) && running.size >= MAX) return say(chat, '🕸️ Le bot est complet pour le moment. Réessaie plus tard.');
    registry[number] = { tg: uid, since: Date.now() }; save();
    await say(chat, '🕸️ Je tisse ton code de jumelage, deux secondes…');
    if (running.has(number)) await stop(number);
    return launch(number, chat);
  }

  if (cmd === '/status') {
    if (!mine) return say(chat, '🕸️ Aucun numéro lié. Utilise <code>/pair 336…</code>.');
    const e = running.get(mine);
    return say(chat, `📱 ${mask(mine)} : ${e?.linked ? '✅ connecté' : e ? '⏳ en attente de saisie du code' : '❌ arrêté'}`);
  }

  if (cmd === '/unpair') {
    if (!mine) return say(chat, '🕸️ Aucun numéro lié.');
    await stop(mine, true, true);
    return say(chat, '👋 Session supprimée. Pense aussi à vérifier WhatsApp → Appareils connectés.');
  }

  if (isAdmin(uid)) {
    if (cmd === '/sessions') {
      const list = Object.entries(registry);
      return say(chat, list.length ? `📚 <b>${list.length} session(s)</b>\n` + list.map(([n, v]) => `• ${mask(n)} · tg ${v.tg} · ${running.get(n)?.linked ? '✅' : '⏳'}`).join('\n') : '🕸️ Aucune session.');
    }
    if (cmd === '/kick') {
      const n = (args[0] || '').replace(/\D/g, ''); if (!registry[n]) return say(chat, '🕸️ Numéro inconnu.');
      const tg = registry[n].tg; await stop(n, true, true); say(tg, '🚫 Ta session a été retirée par l’administrateur.');
      return say(chat, '✅ Retiré.');
    }
  }
}

// ---------- Démarrage ----------
for (const [number, v] of Object.entries(registry)) {
  if (isRegistered(number)) launch(number, null);
  else { fs.rmSync(dirOf(number), { recursive: true, force: true }); delete registry[number]; }
}
save();
console.log(`🕷️🤡 Passerelle Telegram active — ${running.size} session(s) restaurée(s), maximum ${MAX}.`);

process.on('SIGINT', async () => { for (const n of running.keys()) await stop(n); process.exit(0); });

let offset = 0;
for (;;) {
  try {
    const r = await api('getUpdates', { offset, timeout: 50, allowed_updates: ['message'] });
    if (!r.ok) { console.error('Telegram :', r.description); await sleep(5000); continue; }
    for (const u of r.result) { offset = u.update_id + 1; handle(u.message).catch((e) => console.error(e)); }
  } catch (e) { await sleep(3000); }
}
