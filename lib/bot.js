// ============================================================
//  Connexion WhatsApp robuste (Baileys 7) : reconnexion propre, session protégée,
//  messages de retry, arrêt propre. Baileys est « injecté » (paramètre B) : testable avec un faux Baileys.
// ============================================================
import fs from 'node:fs';
import path from 'node:path';
import config from '../config.js';
import { db } from './db.js';
import { onMessage, onParticipants, startScheduler, state, wrapSocket, dropMeta, cachedMeta } from './engine.js';
import { numOf, jidOf } from './helpers.js';
import { syncAllGroups, learnContacts } from './contacts.js';
import { summary } from './core.js';
import { createMsgStore } from './msgstore.js';
import { decide } from './reconnect.js';
import { installAtomicWrites, repairSessionDir, backupCreds, flushWrites, acquireLock, releaseLock, lockInfo } from './session.js';
import { baileysLogStream, note, count as countLog, initLog, flushLogs } from './log.js';
import { heavyBusy, cleanTmp } from './media.js';
import { killChildren } from './wa.js';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const CIPHERTEXT = 2; // proto.WebMessageInfo.StubType.CIPHERTEXT : message que Baileys n'a pas pu déchiffrer (« En attente de ce message »)

export const pickMake = (B) => {
  const d = B.default;
  return typeof d === 'function' ? d : typeof d?.default === 'function' ? d.default : B.makeWASocket;
};

const verOf = (v) => (Array.isArray(v) && v.length === 3 ? v.map(Number) : null);
const newer = (a, b) => { for (let i = 0; i < 3; i++) { if (a[i] !== b[i]) return a[i] > b[i]; } return false; };

// Version du client WhatsApp annoncée à WhatsApp. WhatsApp refuse les versions trop anciennes (erreur 405) :
// on prend la plus récente parmi la version web officielle et la version publiée par Baileys.
export async function pickVersion(B, env = process.env) {
  if (env.WA_VERSION) { const v = verOf(env.WA_VERSION.split(/[.,]/).map(Number)); if (v) return v; }
  let best = null;
  for (const fn of [B.fetchLatestWaWebVersion, B.fetchLatestBaileysVersion]) {
    if (typeof fn !== 'function') continue;
    try {
      const r = await Promise.race([fn({}), sleep(8000).then(() => null)]);
      const v = r && r.isLatest !== false ? verOf(r.version) : null;
      if (v && (!best || newer(v, best))) best = v;
    } catch {}
  }
  return best || undefined; // undefined = version intégrée à Baileys
}

// pino et qrcode-terminal sont chargés à la demande (le module reste testable sans elles)
async function defaultLogger() {
  const pino = (await import('pino')).default;
  return pino({ level: process.env.LOG_LEVEL || 'warn' }, baileysLogStream());
}
const showQr = (qr) => import('qrcode-terminal').then((m) => (m.default || m).generate(qr, { small: true })).catch(() => console.log('QR code (copie-le dans un générateur de QR) :', qr));

export function createBot(B, opts = {}) {
  const make = pickMake(B);
  const msgstore = opts.msgstore || createMsgStore({ file: config.msgStoreFile, BufferJSON: B.BufferJSON });
  const bot = { sock: null, auth: null, attempt: 0, halted: false, stopping: false, connecting: false, stable: null, timers: [] };
  const undecryptable = new Map(); // jid → [horodatages]
  let crashes = [];

  const baileysVersion = () => { try { return JSON.parse(fs.readFileSync(path.join(process.cwd(), 'node_modules/@whiskeysockets/baileys/package.json'), 'utf8')).version; } catch { return '?'; } };

  async function loadAuth() {
    if (bot.auth) return bot.auth; // creds en mémoire = source de vérité (évite de relire un fichier pas encore réécrit)
    installAtomicWrites(config.sessionDir);
    const rep = repairSessionDir(config.sessionDir);
    if (rep.tmpRemoved || rep.quarantined.length || rep.credsRestored) note(`Session réparée : ${rep.tmpRemoved} fichier(s) temporaire(s) supprimé(s), ${rep.quarantined.length} clé(s) illisible(s) mises de côté, creds ${rep.credsState}.`);
    if (rep.credsRestored) console.warn('♻️  creds.json était abîmé : restauré depuis sa copie de secours. La session est conservée.');
    const a = await B.useMultiFileAuthState(config.sessionDir);
    const saveCreds = async () => { await a.saveCreds(); backupCreds(config.sessionDir); };
    bot.auth = { state: a.state, saveCreds };
    return bot.auth;
  }

  function dispose(sock) {
    try { sock.ev.removeAllListeners(); } catch {}
    try { sock.end(undefined); } catch {}
  }

  async function connect() {
    if (bot.halted || bot.stopping || bot.connecting) return;
    bot.connecting = true;
    try {
      const auth = await loadAuth();
      const logger = opts.logger || (bot.logger ||= await defaultLogger());
      const version = await pickVersion(B);
      if (bot.sock) { dispose(bot.sock); bot.sock = null; }
      const sock = wrapSocket(make({
        ...(version ? { version } : {}),
        logger, browser: B.Browsers.macOS('Safari'),
        markOnlineOnConnect: false, syncFullHistory: false, generateHighQualityLinkPreview: false,
        connectTimeoutMs: 60000, keepAliveIntervalMs: 25000, defaultQueryTimeoutMs: 60000, retryRequestDelayMs: 350,
        auth: { creds: auth.state.creds, keys: B.makeCacheableSignalKeyStore(auth.state.keys, logger) },
        // Indispensable : permet à WhatsApp de redemander un message envoyé par le bot. `undefined` si inconnu (jamais de faux message).
        getMessage: async (key) => msgstore.get(key),
        // Liste des membres déjà connue : évite de la redemander à chaque envoi (et les limites de débit)
        cachedGroupMetadata: async (jid) => cachedMeta(jid),
      }), { onSent: (r) => msgstore.set(r.key, r.message) });
      bot.sock = sock; state.current = sock;
      state.conn.baileys = baileysVersion();
      wire(sock);
      if (!sock.authState.creds.registered && config.pairingNumber) { const t = setTimeout(() => requestPairing(sock), 5000); t.unref?.(); }
    } catch (e) {
      console.error('Démarrage de la connexion impossible :', e.message);
      bot.attempt++;
      const d = decide(undefined, bot.attempt);
      setTimeout(connect, d.delay).unref?.();
    } finally { bot.connecting = false; }
  }

  async function requestPairing(sock) {
    if (sock.__pairing || sock !== bot.sock || sock.authState.creds.registered) return;
    sock.__pairing = true;
    try {
      const code = await sock.requestPairingCode(config.pairingNumber.replace(/\D/g, ''));
      console.log('\n🕷️ Code de jumelage :', code, '\n');
      process.send?.({ type: 'pairing-code', code });
    } catch (e) { console.error('Jumelage impossible :', e.message); process.send?.({ type: 'pairing-error', error: e.message }); }
  }

  function wire(sock) {
    const mine = (fn) => (...a) => (sock === bot.sock ? fn(...a) : undefined); // ignore les événements d'un ancien socket
    sock.ev.on('creds.update', async () => { try { await bot.auth.saveCreds(); } catch (e) { console.error('Sauvegarde de la session :', e.message); } });
    sock.ev.on('connection.update', mine((u) => onConnection(sock, u)));
    sock.ev.on('messages.upsert', mine(async ({ messages, type }) => {
      if (type !== 'notify' && type !== 'append') return;
      for (const m of messages) {
        try {
          if (m.key?.id && m.message) msgstore.set(m.key, m.message);
          if (m.messageStubType === CIPHERTEXT) { onUndecryptable(sock, m); continue; }
          await onMessage(sock, m);
        } catch (e) { console.error('Message :', e); }
      }
    }));
    sock.ev.on('group-participants.update', mine((u) => { dropMeta(u.id); onParticipants(sock, u).catch(() => {}); }));
    sock.ev.on('groups.update', mine((u) => u.forEach((g) => dropMeta(g.id))));
    // Noms de profil envoyés par WhatsApp (nom choisi par chaque utilisateur sur son compte)
    const names = (list) => { if (db.data.global.autosavecontacts) try { learnContacts(db, list); } catch {} };
    sock.ev.on('contacts.upsert', mine(names));
    sock.ev.on('contacts.update', mine(names));
    sock.ev.on('messaging-history.set', mine(({ contacts }) => names(contacts)));
  }

  // Message que Baileys n'a pas pu lire (WhatsApp affiche « En attente de ce message ») :
  // on le note, on le compte, et on demande au téléphone de nous le renvoyer.
  function onUndecryptable(sock, m) {
    countLog('undecryptable');
    const jid = m.key.remoteJid, who = m.key.participant || jid;
    const hist = (undecryptable.get(jid) || []).filter((t) => Date.now() - t < 10 * 60000); hist.push(Date.now()); undecryptable.set(jid, hist);
    note(`Message illisible de ${who} dans ${jid} ${(m.messageStubParameters || []).join(' ')} (${hist.length}× en 10 min)`);
    if (hist.length === 3) console.warn(`⚠️  Plusieurs messages illisibles dans ${jid}. Si ça continue : tape .reparer (dans ce chat) depuis WhatsApp.`);
    if (typeof sock.requestPlaceholderResend === 'function') {
      const t = setTimeout(() => { Promise.resolve().then(() => sock.requestPlaceholderResend(m.key)).catch(() => {}); }, 2500);
      t.unref?.();
    }
  }

  function onConnection(sock, u) {
    const { connection, lastDisconnect, qr } = u;
    if (qr) {
      if (config.pairingNumber) { if (!sock.authState.creds.registered) requestPairing(sock); }
      else { process.send?.({ type: 'qr', qr }); if (!process.send) showQr(qr); } // lancé par le site web : le parent dessine le QR ; en terminal : affiché ici
    }
    if (connection === 'open') onOpen(sock);
    if (connection === 'close') onClose(sock, lastDisconnect);
  }

  function onOpen(sock) {
    state.selfJid = jidOf(numOf(sock.user.id));
    state.conn.openedAt = Date.now(); bot.online = true;
    clearTimeout(bot.stable);
    bot.stable = setTimeout(() => { bot.attempt = 0; state.conn.attempts = 0; }, 60000); bot.stable.unref?.();
    backupCreds(config.sessionDir, { force: true });
    const s = summary();
    process.send?.({ type: 'open', jid: state.selfJid });
    if (db.data.global.autosavecontacts) syncAllGroups(sock, db, numOf(state.selfJid)).then((n) => n && console.log(`📇 ${n} nouveau(x) contact(s) de groupe enregistré(s).`)).catch(() => {});
    console.log(`\n🕷️🤡 ${config.botName} V${config.version} connecté (${state.selfJid}) — ${s.total} commandes dont ${s.premium} premium.\n`);
  }

  async function onClose(sock, lastDisconnect) {
    const err = lastDisconnect?.error;
    const code = err?.output?.statusCode ?? err?.data?.statusCode;
    const d0 = decide(code, bot.attempt + 1);
    if (d0.action !== 'restart') { bot.attempt++; state.conn.attempts = bot.attempt; }
    const d = decide(code, bot.attempt);
    state.conn.lastClose = { code, at: Date.now(), reason: d.reason };
    console.log(`🕸️ Connexion fermée (${code ?? '?'}) — ${d.reason}`);
    clearTimeout(bot.stable); bot.online = false;
    dispose(sock);
    if (d.action === 'logout') {
      console.log('Session déconnectée : supprime le dossier session/ puis relance pour te reconnecter.');
      bot.halted = true;
      if (process.send) { process.send({ type: 'logged-out' }); process.exit(0); }
      return;
    }
    if (d.action === 'halt') {
      bot.halted = true; // on ne se reconnecte PAS : sinon les deux instances se chassent l'une l'autre en boucle
      note(d.reason);
      process.send?.({ type: 'replaced' });
      const warn = () => console.error(`\n🛑 ${d.reason}\n   Ce processus reste à l'arrêt (sans se reconnecter). Redémarre-le une fois l'autre instance éteinte.\n`);
      warn(); const t = setInterval(warn, 10 * 60000); t.unref?.();
      return;
    }
    if (d.heal) { try { repairSessionDir(config.sessionDir); } catch {} console.warn('Session abîmée plusieurs fois de suite : si ça persiste, supprime le dossier session/ et relance.'); }
    if (d.action === 'restart') { await flushWrites(3000); return void connect(); }
    const t = setTimeout(connect, d.delay); t.unref?.();
  }

  // ---- Surveillance mémoire : on préfère un redémarrage propre à un « kill » brutal en pleine écriture ----
  function watchdog() {
    const beat = path.join(path.dirname(config.dataFile), '.alive'); // sonde de santé (Docker)
    const t = setInterval(() => {
      if (bot.online) { try { fs.writeFileSync(beat, String(Date.now())); } catch {} }
      const mb = process.memoryUsage().rss / 1048576;
      if (mb > config.rssLimitMB) {
        bot.overLimit = (bot.overLimit || 0) + 1;
        if (!heavyBusy() || bot.overLimit >= 10) { console.warn(`🧠 Mémoire élevée (${mb.toFixed(0)} Mo > ${config.rssLimitMB} Mo) : redémarrage propre.`); shutdown(2, 'mémoire'); }
      } else bot.overLimit = 0;
    }, 30000);
    t.unref?.(); bot.timers.push(t);
  }

  // Lancé par le site web (processus enfant) : envoie ses compteurs au parent toutes les 10 s
  function reportStats() {
    if (!process.send) return;
    const send = () => {
      const st = db.data.stats || {};
      try { process.send({ type: 'stats', online: !!bot.online, openedAt: state.conn.openedAt || 0, messages: st.messages || 0, commands: st.commands || 0, lastActivity: state.lastActivityAt || 0, rssMB: Math.round(process.memoryUsage().rss / 1048576) }); } catch {}
    };
    const t = setInterval(send, 10000); t.unref?.(); bot.timers.push(t);
    const first = setTimeout(send, 3000); first.unref?.();
  }

  async function shutdown(code = 0, why = '') {
    if (bot.stopping) return;
    bot.stopping = true;
    console.log(`🕷️ Arrêt propre${why ? ` (${why})` : ''}…`);
    try { db.flush(); } catch {}
    try { msgstore.flushSync(); } catch {}
    try { killChildren(); } catch {}
    try { await Promise.race([flushWrites(4000), sleep(4500)]); } catch {}
    try { if (bot.sock) { dispose(bot.sock); } } catch {}
    try { releaseLock(config.sessionDir); } catch {}
    try { flushLogs(); } catch {}
    const t = setTimeout(() => process.exit(code), 150); t.unref?.();
    if (opts.noExit) clearTimeout(t);
  }

  async function start() {
    initLog(config.logDir);
    cleanTmp();
    // Une session = un seul processus (sinon plantages et messages en attente garantis)
    let lock = acquireLock(config.sessionDir);
    for (let i = 0; !lock.ok && i < 20; i++) { if (i === 0) console.log(`⏳ Le dossier session est utilisé par le processus ${lock.pid} (arrêt en cours ?). J'attends jusqu'à 20 s…`); await sleep(1000); lock = acquireLock(config.sessionDir); }
    if (!lock.ok) {
      console.error(`\n🛑 La session est déjà utilisée par un autre processus (PID ${lock.pid}). Lancer deux bots sur la même session provoque des plantages et des « messages en attente ».\n   Arrête l'autre (ex : pm2 stop all, ou ferme l'autre Termux/serveur), puis relance. (IGNORE_LOCK=1 pour forcer.)\n`);
      process.exit(1);
    }
    const loaded = msgstore.load();
    if (loaded) console.log(`💾 ${loaded} message(s) envoyé(s) mémorisé(s) pour les retries WhatsApp.`);
    watchdog();
    reportStats();
    await connect();
    if (!globalThis.__schedulerStarted) { globalThis.__schedulerStarted = true; startScheduler(() => state.current); }
  }

  function installProcessHandlers() {
    for (const sig of ['SIGINT', 'SIGTERM', 'SIGHUP']) process.on(sig, () => shutdown(0, sig));
    process.on('exit', () => { try { releaseLock(config.sessionDir); } catch {} try { flushLogs(); } catch {} });
    process.on('message', async (msg) => {
      if (msg?.type === 'logout') { try { await state.current?.logout(); } catch {} process.exit(0); }
    });
    // Une erreur isolée ne doit pas tuer le bot… sauf si elles s'enchaînent (boucle de plantages) : on laisse alors le superviseur relancer proprement.
    const onCrash = (label) => (e) => {
      console.error(`🕸️ ${label} (le bot continue) :`, e?.stack || e?.message || e);
      const now = Date.now(); crashes = crashes.filter((t) => now - t < 60000); crashes.push(now);
      if (crashes.length > 8) { console.error('🕸️ Trop d’erreurs en 1 minute : arrêt propre (le superviseur relance).'); shutdown(1, 'erreurs en boucle'); }
    };
    process.on('unhandledRejection', onCrash('Rejet non géré'));
    process.on('uncaughtException', onCrash('Erreur non interceptée'));
  }

  state.exit = shutdown; // utilisé par .redemarrer / .eteindre
  return { start, shutdown, installProcessHandlers, connect, bot, msgstore, onClose, onConnection, onUndecryptable, lockInfo };
}
