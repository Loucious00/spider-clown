// ============================================================
//  Serveur web : site + API + sessions WhatsApp (Node pur, sans framework)
//  Lancement : node web/server.js   (Render : voir Dockerfile.web + render.yaml)
// ============================================================
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import http from 'node:http';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import zlib from 'node:zlib';
import { adminEnabled, loadConfig } from './config.js';
import { loadCommands } from './commands.js';
import { ID_RE, SessionManager } from './manager.js';
import { HttpError, RateLimiter, clearCookie, clientIp, cookie, makeToken, normalizeNumber, parseCookies, readToken, redact, safeEqual, validNumber } from './security.js';
import { createStore } from './store.js';
import { handleRelay } from './relay.js';

export const CSP = "default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data: https://commons.wikimedia.org https://upload.wikimedia.org; font-src 'self'; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'; object-src 'none'";

const MIME = {
  '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp',
  '.avif': 'image/avif', '.ico': 'image/x-icon', '.woff2': 'font/woff2', '.woff': 'font/woff', '.ttf': 'font/ttf', '.txt': 'text/plain; charset=utf-8',
  '.webmanifest': 'application/manifest+json',
};
const PAGES = { '/': 'index.html', '/commandes': 'commandes.html', '/dashboard': 'dashboard.html', '/admin': 'admin.html' };

async function defaultQr(text) {
  const QR = (await import('qrcode')).default;
  return QR.toDataURL(text, { errorCorrectionLevel: 'M', margin: 2, scale: 8 });
}

function json(res, status, obj, headers = {}) {
  const body = JSON.stringify(obj);
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', 'Content-Length': Buffer.byteLength(body), ...headers });
  res.end(res.req?.method === 'HEAD' ? undefined : body);
}

function readBody(req, limit = 8192) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on('data', (c) => {
      size += c.length;
      if (size > limit) { reject(new HttpError(413, 'too_large', 'Requête trop volumineuse.')); req.destroy(); } else chunks.push(c);
    });
    req.on('end', () => {
      if (!size) return resolve({});
      try { const v = JSON.parse(Buffer.concat(chunks).toString('utf8')); resolve(v && typeof v === 'object' && !Array.isArray(v) ? v : {}); } catch { reject(new HttpError(400, 'bad_json', 'Requête illisible.')); }
    });
    req.on('error', reject);
  });
}

export async function createApp(opts = {}) {
  const cfg = loadConfig(opts.env || process.env, opts.cfg || {});
  const log = opts.log || ((...a) => console.log(...a));
  const store = opts.store || (await createStore({ cfg, log, driver: opts.mongoDriver }));
  const manager = new SessionManager({ cfg, store, log, qrToDataUrl: opts.qrToDataUrl || defaultQr, fork: opts.fork, envSource: opts.envSource });
  const limiter = new RateLimiter();
  const timers = [];
  const gzCache = new Map();
  const keep = { enabled: false, lastPingAt: 0, lastOk: null, url: cfg.publicUrl ? `${cfg.publicUrl}/healthz` : '' };
  let commandsView = null;
  let closing = false;

  const isHttps = (req) => String(req.headers['x-forwarded-proto'] || '').split(',')[0].trim() === 'https' || cfg.publicUrl.startsWith('https://');
  const visitorSid = (req) => {
    const sid = readToken(cfg.secret, 'conn', parseCookies(req.headers.cookie).spider_conn);
    return typeof sid === 'string' && ID_RE.test(sid) ? sid : null;
  };
  const isAdmin = (req) => readToken(cfg.secret, 'admin', parseCookies(req.headers.cookie).spider_admin) === 'admin';
  const lim = (key, n, ms, msg = 'Trop de requêtes. Réessaie dans un instant.') => {
    const r = limiter.take(key, n, ms);
    if (!r.ok) throw new HttpError(429, 'rate_limited', msg, { retryAfterSec: r.retryAfterSec });
  };
  const statusPayload = () => ({
    ok: true, bot: manager.botInfo(), online: !closing, owner: { name: cfg.ownerName }, sessions: manager.publicCounts(),
    uptimeSec: Math.floor((Date.now() - manager.startedAt) / 1000), accessCodeRequired: !!cfg.accessCode,
    commands: commandsView?.total || 0, games: commandsView?.games || 0,
  });

  function secHeaders(req, res) {
    res.setHeader('Content-Security-Policy', CSP);
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-Frame-Options', 'DENY');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=(), payment=()');
    res.setHeader('Cross-Origin-Opener-Policy', 'same-origin');
    if (isHttps(req)) res.setHeader('Strict-Transport-Security', 'max-age=31536000');
  }

  function checkOrigin(req) {
    const o = req.headers.origin;
    if (!o) return;
    let host = '';
    try { host = new URL(o).host; } catch {}
    if (host !== req.headers.host) throw new HttpError(403, 'bad_origin', 'Requête refusée (origine inconnue).');
  }

  // ---------- Connexion d'un visiteur ----------
  async function connectStart(req, res, body, kind) {
    const ip = clientIp(req);
    lim(`c-ip:${ip}`, cfg.limits.connectPerIp, 600000, 'Trop de tentatives depuis ta connexion. Réessaie dans quelques minutes.');
    lim('c-all', cfg.limits.connectGlobal, 600000, 'Beaucoup de monde en ce moment. Réessaie dans quelques minutes.');
    if (body.consent !== true) throw new HttpError(400, 'consent_required', 'Tu dois cocher la case de consentement pour continuer.');
    if (cfg.accessCode && !safeEqual(String(body.accessCode || '').trim(), cfg.accessCode)) throw new HttpError(403, 'access_code', 'Code d’accès incorrect.');
    let number = null;
    if (kind === 'pairing') {
      number = normalizeNumber(body.number);
      if (!validNumber(number)) throw new HttpError(400, 'invalid_number', 'Numéro invalide. Saisis-le avec l’indicatif du pays, sans « + » ni 0 devant (ex : 22890123456).');
      lim(`c-num:${number}`, cfg.limits.perNumber, 3600000, 'Trop de demandes de code pour ce numéro. Réessaie dans une heure.');
    }
    const sid = visitorSid(req);
    const s = kind === 'pairing' ? await manager.startPairing({ number, sid }) : await manager.startQr({ sid });
    const tok = makeToken(cfg.secret, 'conn', s.id, 30 * 86400000);
    return json(res, 200, { ok: true, state: s.state }, { 'Set-Cookie': cookie('spider_conn', tok, { maxAgeSec: 30 * 86400, secure: isHttps(req) }) });
  }

  async function api(req, res, url) {
    const ip = clientIp(req);
    lim(`api:${ip}`, cfg.limits.api, 60000);
    const p = url.pathname, m = req.method;
    if (m !== 'GET' && m !== 'POST' && m !== 'HEAD') throw new HttpError(405, 'method_not_allowed', 'Méthode non autorisée.');
    if (m === 'POST') checkOrigin(req);
    const secure = isHttps(req);
    const body = m === 'POST' ? await readBody(req) : {};
    const send = (status, obj, headers) => json(res, status, obj, headers);
    const needAdmin = () => { if (!isAdmin(req)) throw new HttpError(401, 'unauthorized', 'Connexion admin requise.'); };

    if (m !== 'POST' && p === '/api/status') return send(200, statusPayload());
    if (m !== 'POST' && p === '/api/commands') {
      if (!commandsView) throw new HttpError(503, 'unavailable', 'La liste des commandes se charge, réessaie dans un instant.');
      return send(200, commandsView, { 'Cache-Control': 'public, max-age=300' });
    }
    if (m === 'POST' && p === '/api/connect/pairing') return connectStart(req, res, body, 'pairing');
    if (m === 'POST' && p === '/api/connect/qr') return connectStart(req, res, body, 'qr');
    if (m !== 'POST' && p === '/api/connect/status') return send(200, manager.connectView(visitorSid(req)));
    if (m === 'POST' && p === '/api/connect/cancel') {
      const done = await manager.cancel(visitorSid(req));
      return send(200, { ok: true }, done ? { 'Set-Cookie': clearCookie('spider_conn', secure) } : undefined);
    }
    if (m !== 'POST' && p === '/api/me') {
      const v = manager.meView(visitorSid(req));
      if (!v) throw new HttpError(401, 'no_session', 'Aucun bot connecté depuis ce navigateur.');
      return send(200, v);
    }
    if (m === 'POST' && p === '/api/me/disconnect') {
      const sid = visitorSid(req);
      if (!manager.meView(sid)) throw new HttpError(401, 'no_session', 'Aucun bot connecté depuis ce navigateur.');
      await manager.disconnect(sid);
      return send(200, { ok: true }, { 'Set-Cookie': clearCookie('spider_conn', secure) });
    }

    if (m === 'POST' && p === '/api/admin/login') {
      if (!adminEnabled(cfg)) throw new HttpError(503, 'admin_disabled', 'L’accès admin est désactivé : définis ADMIN_PASSWORD (8 caractères minimum) dans les réglages de l’hébergeur.');
      lim(`login:${ip}`, cfg.limits.loginPerIp, 900000, 'Trop d’essais. Réessaie dans quelques minutes.');
      lim('login-all', cfg.limits.loginGlobal, 3600000, 'Trop d’essais. Réessaie plus tard.');
      if (!safeEqual(String(body.password || ''), cfg.adminPassword)) throw new HttpError(401, 'bad_password', 'Mot de passe incorrect.');
      const tok = makeToken(cfg.secret, 'admin', 'admin', 12 * 3600000);
      return send(200, { ok: true }, { 'Set-Cookie': cookie('spider_admin', tok, { maxAgeSec: 12 * 3600, secure }) });
    }
    if (m !== 'POST' && p === '/api/admin/me') { needAdmin(); return send(200, { ok: true }); }
    if (m === 'POST' && p === '/api/admin/logout') return send(200, { ok: true }, { 'Set-Cookie': clearCookie('spider_admin', secure) });
    if (m !== 'POST' && p === '/api/admin/overview') {
      needAdmin();
      const ov = manager.overview();
      return send(200, {
        ok: true,
        server: {
          uptimeSec: Math.floor((Date.now() - manager.startedAt) / 1000), rssMB: Math.round(process.memoryUsage().rss / 1048576), node: process.version,
          store: store.kind, storeOk: store.ok, storeError: store.ok ? '' : store.lastError,
          keepAlive: { enabled: keep.enabled, lastPingAt: keep.lastPingAt || null, lastOk: keep.lastOk, url: keep.url },
          capacity: { used: manager.active().length, max: cfg.maxSessions, visitorSlots: manager.visitorCap() },
          restore: manager.restoreState, commandsLoaded: !!commandsView,
        },
        sessions: ov.sessions, bans: ov.bans, banList: ov.banList,
      });
    }
    const act = /^\/api\/admin\/sessions\/([a-f0-9]{12})\/(disconnect|restart|ban)$/.exec(p);
    if (m === 'POST' && act) {
      needAdmin();
      if (act[2] === 'disconnect') await manager.adminDisconnect(act[1]);
      else if (act[2] === 'restart') await manager.restart(act[1]);
      else await manager.ban(act[1]);
      return send(200, { ok: true });
    }
    if (m === 'POST' && p === '/api/admin/unban') { needAdmin(); await manager.unban(String(body.numberMasked || body.id || '')); return send(200, { ok: true }); }
    throw new HttpError(404, 'not_found', 'Cette adresse n’existe pas.');
  }

  // ---------- Fichiers du site ----------
  async function sendFile(req, res, abs, status) {
    const st = await fsp.stat(abs).catch(() => null);
    if (!st || !st.isFile()) return false;
    const type = MIME[path.extname(abs).toLowerCase()];
    const etag = `W/"${st.size.toString(16)}-${Math.floor(st.mtimeMs).toString(16)}"`;
    const headers = { 'Content-Type': type, ETag: etag, 'Cache-Control': type.startsWith('text/html') || abs.endsWith('photos.json') ? 'no-cache' : 'public, max-age=3600' };
    if (status === 200 && req.headers['if-none-match'] === etag) { res.writeHead(304, headers); res.end(); return true; }
    const textual = /^(text\/|application\/json|image\/svg)/.test(type);
    if (textual && st.size > 512 && /\bgzip\b/.test(String(req.headers['accept-encoding'] || ''))) {
      let hit = gzCache.get(abs);
      if (!hit || hit.etag !== etag) { hit = { etag, body: zlib.gzipSync(await fsp.readFile(abs)) }; if (gzCache.size > 60) gzCache.clear(); gzCache.set(abs, hit); }
      res.writeHead(status, { ...headers, 'Content-Encoding': 'gzip', Vary: 'Accept-Encoding', 'Content-Length': hit.body.length });
      res.end(req.method === 'HEAD' ? undefined : hit.body);
      return true;
    }
    res.writeHead(status, { ...headers, 'Content-Length': st.size });
    if (req.method === 'HEAD') { res.end(); return true; }
    fs.createReadStream(abs).on('error', () => res.destroy()).pipe(res);
    return true;
  }
  async function notFound(req, res) {
    if (!(await sendFile(req, res, path.join(cfg.publicDir, '404.html'), 404))) { res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' }); res.end('Page introuvable.'); }
  }
  async function serveStatic(req, res, pathname) {
    if (pathname === '/robots.txt') {
      res.writeHead(200, { 'Content-Type': MIME['.txt'], 'Cache-Control': 'public, max-age=3600' });
      return res.end(req.method === 'HEAD' ? undefined : 'User-agent: *\nDisallow: /admin\nDisallow: /dashboard\nDisallow: /api/\n');
    }
    const wanted = pathname === '/favicon.ico' ? '/favicon.svg' : pathname;
    let rel = PAGES[wanted];
    if (!rel) {
      let dec;
      try { dec = decodeURIComponent(wanted); } catch { return notFound(req, res); }
      rel = dec.replace(/^\/+/, '');
      if (!rel || rel.endsWith('.html')) return notFound(req, res);
    }
    if (rel.includes('\0') || rel.split('/').some((seg) => seg === '..' || seg.startsWith('.'))) return notFound(req, res);
    const abs = path.join(cfg.publicDir, rel);
    if (!abs.startsWith(cfg.publicDir + path.sep) || !MIME[path.extname(abs).toLowerCase()]) return notFound(req, res);
    if (!(await sendFile(req, res, abs, 200))) return notFound(req, res);
    return undefined;
  }

  function sendError(req, res, e) {
    if (res.headersSent) { try { res.end(); } catch {} return; }
    if (e instanceof HttpError) {
      return json(res, e.status, { ok: false, error: e.error, message: e.message, ...e.extra }, e.extra?.retryAfterSec ? { 'Retry-After': String(e.extra.retryAfterSec) } : undefined);
    }
    log(`[web] erreur : ${redact(e?.stack || e)}`);
    return json(res, 500, { ok: false, error: 'server_error', message: 'Erreur interne. Réessaie dans un instant.' });
  }

  async function handler(req, res) {
    if ((req.url || '').length > 2048) throw new HttpError(414, 'uri_too_long', 'Adresse trop longue.');
    const url = new URL(req.url || '/', 'http://localhost');
    secHeaders(req, res);
    if (url.pathname === '/healthz') {
      res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
      return res.end(req.method === 'HEAD' ? undefined : '{"ok":true}');
    }
    if (url.pathname.startsWith('/api/')) return api(req, res, url);
    if (req.method !== 'GET' && req.method !== 'HEAD') throw new HttpError(405, 'method_not_allowed', 'Méthode non autorisée.');
    return serveStatic(req, res, url.pathname);
  }

  const server = http.createServer((req, res) => { handleRelay(req, res).then((done) => done || handler(req, res)).catch((e) => sendError(req, res, e)); });
  server.keepAliveTimeout = 70000; server.headersTimeout = 71000; server.requestTimeout = 30000;

  // ---------- Tâches de fond ----------
  function loadCmds(retry = true) {
    (opts.loadCommands || (() => loadCommands({ root: cfg.root })))()
      .then((v) => { commandsView = v; log(`[web] ${v.total} commandes chargées pour la page « Commandes ».`); })
      .catch((e) => {
        log(`[web] ⚠️ liste des commandes indisponible : ${redact(e?.message)}`);
        if (retry && !closing) { const t = setTimeout(() => loadCmds(false), 30000); t.unref?.(); timers.push(t); }
      });
  }
  function startKeepAlive() {
    if (!cfg.keepAlive || !cfg.publicUrl) return;
    keep.enabled = true;
    const doFetch = opts.fetch || globalThis.fetch;
    const ping = async () => {
      try { const r = await doFetch(keep.url, { signal: AbortSignal.timeout(20000), headers: { 'user-agent': 'spider-keepalive' } }); keep.lastOk = r.ok; } catch { keep.lastOk = false; }
      keep.lastPingAt = Date.now();
    };
    const t = setInterval(ping, cfg.keepAliveEveryMs);
    t.unref?.(); timers.push(t);
  }

  return {
    server, manager, store, cfg,
    async listen(port = cfg.port) {
      await new Promise((ok, ko) => { server.once('error', ko); server.listen(port, cfg.host, ok); });
      loadCmds();
      manager.startLoops();
      manager.restoreAll();
      startKeepAlive();
      return server.address();
    },
    async close() {
      closing = true;
      for (const t of timers) clearInterval(t);
      server.close();
      server.closeIdleConnections?.();
      await manager.shutdown();
      server.closeAllConnections?.();
      await store.close?.();
      limiter.stop();
    },
  };
}

async function main() {
  await import('../lib/env.js'); // lit .env s'il existe (essai en local)
  let app;
  try { app = await createApp(); } catch (e) { console.error(`🛑 ${e.message}`); process.exit(1); }
  const addr = await app.listen();
  console.log(`🕷️🤡 Site Spider en ligne (port ${addr.port}) · propriétaire : ${app.cfg.ownerName} · ${app.cfg.maxSessions} session(s) max · stockage : ${app.store.kind}${adminEnabled(app.cfg) ? '' : ' · ⚠️ ADMIN_PASSWORD absent ou trop court : espace admin désactivé'}`);
  let stopping = false;
  const stop = async (sig) => {
    if (stopping) return;
    stopping = true;
    console.log(`[web] ${sig} reçu : arrêt propre (sauvegarde des sessions)…`);
    const t = setTimeout(() => process.exit(0), 25000);
    t.unref();
    await app.close().catch(() => {});
    process.exit(0);
  };
  process.on('SIGTERM', () => stop('SIGTERM'));
  process.on('SIGINT', () => stop('SIGINT'));
  process.on('unhandledRejection', (e) => console.error('[web] rejet non géré :', redact(e?.stack || e)));
  process.on('uncaughtException', (e) => console.error('[web] erreur non interceptée :', redact(e?.stack || e)));
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) main();
