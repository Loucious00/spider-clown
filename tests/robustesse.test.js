// Tests de la robustesse (V6.7) : session protégée, messages de retry, médias sur disque,
// reconnexion, messages planifiés, stickers sans sharp.
import os from 'node:os';
import fs from 'node:fs';
import path from 'node:path';
import { EventEmitter } from 'node:events';
import { spawnSync } from 'node:child_process';

const ROOT = fs.mkdtempSync(path.join(os.tmpdir(), 'spider-rtest-'));
process.env.DATA_FILE = path.join(ROOT, 'data', 'db.json');
process.env.SESSION_DIR = path.join(ROOT, 'session');
process.env.LOG_DIR = path.join(ROOT, 'logs');
process.env.MSGSTORE_FILE = path.join(ROOT, 'data', 'msgstore.json');
process.env.STALE_SEC = '120';

import test from 'node:test';
import assert from 'node:assert/strict';

const hasFfmpeg = spawnSync('ffmpeg', ['-version']).status === 0;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
// Les minuteries du bot sont « unref » (elles ne retiennent pas le processus) : on garde la boucle vivante pendant les tests
const keepAlive = setInterval(() => {}, 1000);
test.after(() => clearInterval(keepAlive));

// ---------- Reconnexion ----------
test('reconnexion : 515 repart tout de suite, 401 = déconnecté, 440 = on ne se reconnecte PAS (2 instances), le reste = délai croissant', async () => {
  const { decide, backoff } = await import('../lib/reconnect.js');
  assert.equal(decide(515).action, 'restart'); assert.equal(decide(515).delay, 0);
  assert.equal(decide(401).action, 'logout');
  assert.equal(decide(440).action, 'halt');
  assert.match(decide(440).reason, /AUTRE programme/);
  assert.equal(decide(428, 1).action, 'retry');
  const d = [1, 2, 3, 4, 5, 6, 7, 9].map((a) => backoff(a, () => 0));
  assert.deepEqual(d, [2000, 4000, 8000, 16000, 32000, 60000, 60000, 60000]);
  assert.equal(decide(500, 3).heal, true);
});

// ---------- Session : écriture atomique + réparation ----------
test('session : écritures atomiques sous le dossier de session, jamais de fichier tronqué, attente avant de quitter', async () => {
  const S = await import('../lib/session.js');
  const dir = path.join(ROOT, 'session-a'); fs.mkdirSync(dir, { recursive: true });
  S.installAtomicWrites(dir);
  const fsp = (await import('node:fs/promises')).default;
  const before = S.stats.atomicWrites;
  await Promise.all(Array.from({ length: 20 }, (_, i) => fsp.writeFile(path.join(dir, `session-x${i}.json`), JSON.stringify({ i }))));
  assert.equal(S.stats.atomicWrites - before, 20);
  assert.equal(fs.readdirSync(dir).filter((n) => n.includes('.tmp-')).length, 0, 'aucun fichier temporaire ne traîne');
  assert.equal(JSON.parse(fs.readFileSync(path.join(dir, 'session-x7.json'), 'utf8')).i, 7);
  // hors du dossier de session : comportement normal, non touché
  const other = path.join(ROOT, 'autre.txt'); await fsp.writeFile(other, 'ok'); assert.equal(fs.readFileSync(other, 'utf8'), 'ok');
  assert.equal(await S.flushWrites(1000), true);
  S.uninstallAtomicWrites();
});

test('session : réparation après un arrêt brutal (temporaires supprimés, clés tronquées isolées, creds.json restauré depuis sa copie)', async () => {
  const S = await import('../lib/session.js');
  const dir = path.join(ROOT, 'session-b'); fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'creds.json'), JSON.stringify({ registered: true, me: { id: '1' } }));
  assert.equal(S.backupCreds(dir, { force: true }), true);
  fs.writeFileSync(path.join(dir, 'creds.json'), '{"registered":tr'); // tronqué
  fs.writeFileSync(path.join(dir, 'session-123.0.json'), '{"_sessions":{"a":'); // tronqué
  fs.writeFileSync(path.join(dir, 'session-456.0.json'), '{"ok":1}');
  fs.writeFileSync(path.join(dir, 'pre-key-1.json.tmp-99-1'), 'x');
  const r = S.repairSessionDir(dir);
  assert.equal(r.credsRestored, true); assert.equal(r.tmpRemoved, 1); assert.deepEqual(r.quarantined, ['session-123.0.json']);
  assert.equal(JSON.parse(fs.readFileSync(path.join(dir, 'creds.json'), 'utf8')).registered, true, 'la session WhatsApp est conservée');
  assert.deepEqual(S.listKeyIds(dir, 'session'), ['456.0']);
  assert.equal(S.idUser('22872882664_1.0'), '22872882664'); assert.equal(S.idUser('456.0'), '456');
});

test('session : verrou — un 2e processus sur la même session est refusé, le même PID est accepté', async () => {
  const S = await import('../lib/session.js');
  const dir = path.join(ROOT, 'session-c');
  assert.equal(S.acquireLock(dir).ok, true);
  assert.equal(S.acquireLock(dir).ok, true, 'même processus : ok');
  // un autre processus vivant (le parent de ce test)
  fs.writeFileSync(path.join(dir, '.lock'), JSON.stringify({ pid: process.ppid, host: os.hostname(), since: 1 }));
  const other = S.lockInfo(dir); // dépend de /proc : si illisible on suppose « vivant »
  if (other) assert.equal(S.acquireLock(dir).ok, false);
  fs.writeFileSync(path.join(dir, '.lock'), JSON.stringify({ pid: 999999, host: os.hostname(), since: 1 })); // mort
  assert.equal(S.acquireLock(dir).ok, true);
  S.releaseLock(dir); assert.equal(fs.existsSync(path.join(dir, '.lock')), false);
});

// ---------- Magasin de messages (getMessage) ----------
test('msgstore : getMessage renvoie undefined (jamais un faux message), les messages ENVOYÉS survivent à un redémarrage', async () => {
  const { createMsgStore } = await import('../lib/msgstore.js');
  const file = path.join(ROOT, 'ms.json');
  const BufferJSON = { replacer: (k, v) => (Buffer.isBuffer(v) ? { type: 'Buffer', data: v.toString('base64') } : v), reviver: (k, v) => (v && v.type === 'Buffer' ? Buffer.from(v.data, 'base64') : v) };
  const a = createMsgStore({ file, BufferJSON, flushEveryMs: 10 });
  assert.equal(a.get({ id: 'inconnu' }), undefined);
  a.set({ id: 'OUT1', remoteJid: 'x@s.whatsapp.net', fromMe: true }, { imageMessage: { mediaKey: Buffer.from('abc'), caption: 'salut' } });
  a.set({ id: 'IN1', remoteJid: 'x@s.whatsapp.net', fromMe: false }, { conversation: 'reçu' });
  assert.equal(a.get({ id: 'IN1' }).conversation, 'reçu');
  await a.flush();
  const b = createMsgStore({ file, BufferJSON });
  assert.equal(b.load(), 1, 'seuls les messages envoyés sont conservés sur disque');
  const m = b.get({ id: 'OUT1' });
  assert.equal(m.imageMessage.caption, 'salut'); assert.ok(Buffer.isBuffer(m.imageMessage.mediaKey)); assert.equal(m.imageMessage.mediaKey.toString(), 'abc');
  assert.equal(b.get({ id: 'IN1' }), undefined);
  assert.equal(fs.readdirSync(ROOT).filter((n) => n.startsWith('ms.json.tmp')).length, 0);
});

// ---------- Limiteur de tâches lourdes ----------
test('limiteur : jamais plus de N tâches en même temps, les autres attendent, une tâche bloquée libère sa place', async () => {
  const { createLimiter } = await import('../lib/media.js');
  const lim = createLimiter(1); let now = 0, peak = 0; const order = [];
  const job = (n) => lim.run(async () => { now++; peak = Math.max(peak, now); await sleep(15); order.push(n); now--; return n; });
  const res = await Promise.all([job(1), job(2), job(3)]);
  assert.deepEqual(res, [1, 2, 3]); assert.equal(peak, 1); assert.deepEqual(order, [1, 2, 3]);
  // tâche qui ne finit jamais : la place est libérée après le délai
  const stuck = lim.run(() => new Promise(() => {}), { timeoutMs: 30 });
  const after = lim.run(async () => 'ok');
  await assert.rejects(stuck, /trop longue/); assert.equal(await after, 'ok');
  await sleep(10); assert.equal(lim.active, 0);
});

test('média : un fichier trop lourd est refusé AVANT téléchargement avec un message clair', async () => {
  const { assertMediaSize, sizeOfNode, MediaTooBig } = await import('../lib/media.js');
  assert.equal(sizeOfNode({ fileLength: '2048' }), 2048); assert.equal(sizeOfNode({ fileLength: { toString: () => '4096' } }), 4096); assert.equal(sizeOfNode({}), 0);
  assert.equal(assertMediaSize({ fileLength: 1000 }, 1), 1000);
  assert.throws(() => assertMediaSize({ fileLength: 80 * 1048576 }, 48, 'Cette vidéo'), (e) => e instanceof MediaTooBig && /Cette vidéo est trop lourde/.test(e.message) === false && /trop lourd/.test(e.message) && /48 Mo/.test(e.message));
});

// ---------- wrapSocket ----------
test('envoi : texte immédiat, médias en file (un seul à la fois par chat), messages envoyés mémorisés, envoi bloqué abandonné', async () => {
  const { wrapSocket } = await import('../lib/engine.js');
  const sent = []; let active = 0, peak = 0;
  const raw = { sendMessage: async (jid, content) => { active++; peak = Math.max(peak, active); await sleep(10); active--; const r = { key: { id: 'K' + sent.length, remoteJid: jid, fromMe: true }, message: content }; sent.push(content); return r; } };
  const stored = []; const sock = wrapSocket(raw, { onSent: (r) => stored.push(r.key.id) });
  await Promise.all([sock.sendMessage('a@s.whatsapp.net', { video: Buffer.from('1') }), sock.sendMessage('a@s.whatsapp.net', { video: Buffer.from('2') }), sock.sendMessage('a@s.whatsapp.net', { image: Buffer.from('3') })]);
  assert.equal(peak, 1, 'médias vers un même chat : un par un');
  await Promise.all([sock.sendMessage('b@s.whatsapp.net', { video: Buffer.from('1') }), sock.sendMessage('c@s.whatsapp.net', { video: Buffer.from('2') })]);
  assert.equal(stored.length, 5);
  const t0 = Date.now(); await Promise.all([sock.sendMessage('a@s.whatsapp.net', { text: 'x' }), sock.sendMessage('a@s.whatsapp.net', { text: 'y' })]); assert.ok(Date.now() - t0 < 200);
});

// ---------- Messages planifiés ----------
test('.planifier : durées, heures, « demain », dates ; rejette le reste', async () => {
  const { parseWhen } = await import('../commands/maj.js');
  const now = new Date(2026, 11, 8, 10, 0, 0).getTime(); // 8 déc. 2026 10:00 (heure locale)
  let w = parseWhen(['2h30m', 'Bonne', 'nuit'], now); assert.equal(w.at - now, 150 * 60000); assert.equal(w.rest, 'Bonne nuit');
  w = parseWhen(['1j', 'x'], now); assert.equal(w.at - now, 86400000);
  w = parseWhen(['14:30', 'Réunion'], now); assert.equal(new Date(w.at).getHours(), 14); assert.equal(new Date(w.at).getDate(), 8);
  w = parseWhen(['09:00', 'tôt'], now); assert.equal(new Date(w.at).getDate(), 9, 'heure déjà passée → demain');
  w = parseWhen(['9h', 'x'], now); assert.equal(w.at - now, 9 * 3600000, '« 9h » seul = dans 9 heures (comme « 2h »)');
  w = parseWhen(['demain', '9h30', 'Salut'], now); assert.equal(new Date(w.at).getDate(), 9); assert.equal(new Date(w.at).getMinutes(), 30); assert.equal(w.rest, 'Salut');
  w = parseWhen(['25/12', '08:00', 'Joyeux', 'Noël'], now); assert.equal(new Date(w.at).getMonth(), 11); assert.equal(new Date(w.at).getDate(), 25); assert.equal(w.rest, 'Joyeux Noël');
  w = parseWhen(['1/1', 'Bonne', 'année'], now); assert.equal(new Date(w.at).getFullYear(), 2027, 'date passée → année suivante');
  assert.equal(parseWhen(['31/02', 'x'], now), null); assert.equal(parseWhen(['bonjour'], now), null); assert.equal(parseWhen([], now), null);
});

test('messages planifiés : envoyés à l’heure, pas avant, périmés signalés au lieu d’être postés, 3 échecs = abandon prévenu', async () => {
  const { runOutbox, state } = await import('../lib/engine.js');
  const { db } = await import('../lib/db.js');
  state.selfJid = '22872882664@s.whatsapp.net';
  const sent = []; const sock = { sendMessage: async (jid, c) => { if (jid === 'fail@s.whatsapp.net') throw new Error('réseau'); sent.push([jid, c]); return {}; } };
  const now = Date.now();
  db.data.outbox = [
    { id: 1, at: now - 1000, jid: 'a@s.whatsapp.net', text: 'dû' },
    { id: 2, at: now + 3600000, jid: 'a@s.whatsapp.net', text: 'plus tard' },
    { id: 3, at: now - 7 * 3600000, jid: 'a@s.whatsapp.net', text: 'périmé' },
    { id: 4, at: now - 10, jid: 'fail@s.whatsapp.net', text: 'ko' },
  ];
  assert.deepEqual(await runOutbox(sock, now), [1]);
  assert.ok(sent.some(([j, c]) => j === 'a@s.whatsapp.net' && c.text === 'dû'));
  assert.ok(sent.some(([j, c]) => j === state.selfJid && /manqué/.test(c.text)), 'le message périmé est signalé au proprio');
  assert.ok(!sent.some(([, c]) => c.text === 'périmé' || c.text === 'plus tard'));
  assert.deepEqual(db.data.outbox.map((o) => o.id).sort(), [2, 4]);
  await runOutbox(sock, now + 61000); await runOutbox(sock, now + 130000); await runOutbox(sock, now + 200000);
  assert.deepEqual(db.data.outbox.map((o) => o.id), [2]);
  assert.ok(sent.some(([j, c]) => j === state.selfJid && /3 essais/.test(c.text)));
});

// ---------- ffmpeg sur disque + stickers sans sharp ----------
test('ffmpeg : fichier → fichier, nettoyage des temporaires, erreurs claires', { skip: !hasFfmpeg }, async () => {
  const { ffmpegFile, ffmpeg } = await import('../lib/wa.js');
  const { sendFileAs } = await import('../lib/media.js');
  const inFile = path.join(ROOT, 'in.wav');
  spawnSync('ffmpeg', ['-y', '-loglevel', 'error', '-f', 'lavfi', '-i', 'sine=frequency=440:duration=1', inFile]);
  const out = await ffmpegFile(inFile, ['-vn', '-b:a', '64k'], 'mp3');
  assert.ok(out.size > 500 && fs.existsSync(out.path));
  const sentC = []; const c = { send: async (x) => sentC.push(x) };
  await sendFileAs(c, 'audio', out.path, { mimetype: 'audio/mpeg' });
  assert.ok(Buffer.isBuffer(sentC[0].audio), 'petit fichier → mémoire');
  const cfg = (await import('../config.js')).default; const old = cfg.media.outBufferMB; cfg.media.outBufferMB = 0.0001;
  await sendFileAs(c, 'audio', out.path, { mimetype: 'audio/mpeg' }); cfg.media.outBufferMB = old;
  assert.equal(sentC[1].audio.url, out.path, 'gros fichier → envoyé depuis le disque, jamais chargé en mémoire');
  out.cleanup(); assert.equal(fs.existsSync(out.path), false);
  await assert.rejects(ffmpegFile(path.join(ROOT, 'nexiste-pas'), [], 'mp3'), /ffmpeg a échoué/);
  assert.ok((await ffmpeg(fs.readFileSync(inFile), ['-vn'], 'mp3')).length > 500, 'version buffer → buffer conservée');
});

test('stickers sans sharp : image → WebP 512×512 signé, animé depuis une vidéo, re-signature sans ré-encodage', { skip: !hasFfmpeg }, async () => {
  const { makeStickerFfmpeg, webpInfo, setWebpExif, stickerExif } = await import('../lib/sticker.js');
  const png = path.join(ROOT, 't.png'), mp4 = path.join(ROOT, 't.mp4');
  spawnSync('ffmpeg', ['-y', '-loglevel', 'error', '-f', 'lavfi', '-i', 'testsrc=size=300x200:rate=1', '-frames:v', '1', png]);
  spawnSync('ffmpeg', ['-y', '-loglevel', 'error', '-f', 'lavfi', '-i', 'testsrc=duration=2:size=320x240:rate=10', '-pix_fmt', 'yuv420p', mp4]);
  const meta = (b) => JSON.parse(webpInfo(b).exif.subarray(22).toString('utf8'));
  for (const type of ['full', 'crop', 'circle', 'round']) {
    const s = await makeStickerFfmpeg(fs.readFileSync(png), { pack: 'Spider 🕷️', author: 'Clown', type });
    const i = webpInfo(s); assert.equal(i.width, 512); assert.equal(i.height, 512); assert.equal(i.animated, false); assert.equal(meta(s)['sticker-pack-name'], 'Spider 🕷️'); assert.equal(meta(s)['sticker-pack-publisher'], 'Clown');
  }
  const anim = await makeStickerFfmpeg(fs.readFileSync(mp4), { pack: 'A', author: 'B' });
  assert.equal(webpInfo(anim).animated, true); assert.ok(anim.length < 1000 * 1024);
  const re = await makeStickerFfmpeg(anim, { pack: 'Nouveau', author: 'Moi' });
  assert.equal(meta(re)['sticker-pack-name'], 'Nouveau'); assert.equal(webpInfo(re).animated, true);
  assert.equal(re.length - anim.length, Buffer.byteLength('NouveauMoi') - Buffer.byteLength('AB') + 0, 'l’image n’a pas été ré-encodée : seule la signature change');
  assert.throws(() => setWebpExif(Buffer.from('pas un webp du tout, vraiment pas'), stickerExif({})), /WebP/);
});

// ---------- Connexion (faux Baileys) ----------
function fakeBaileys() {
  const socks = [];
  const mk = (cfg) => {
    const ev = new EventEmitter();
    const sock = { ev, cfg, ended: false, sent: [], user: { id: '22872882664:5@s.whatsapp.net' }, authState: { creds: { registered: true }, keys: { set: async () => {} } },
      end() { this.ended = true; }, sendMessage: async (jid, content) => { const r = { key: { id: 'S' + (sock.sent.length + 1), remoteJid: jid, fromMe: true }, message: content }; sock.sent.push(r); return r; },
      requestPlaceholderResend: async (k) => { sock.resent = (sock.resent || []).concat(k.id); } };
    socks.push(sock); return sock;
  };
  return { socks, B: { default: mk, useMultiFileAuthState: async () => ({ state: { creds: { registered: true }, keys: { get: async () => ({}), set: async () => {} } }, saveCreds: async () => {} }), makeCacheableSignalKeyStore: (k) => k, Browsers: { macOS: (b) => ['Mac OS', b, '14'] }, BufferJSON: undefined, fetchLatestBaileysVersion: async () => ({ version: [2, 3000, 1111], isLatest: true }), fetchLatestWaWebVersion: async () => ({ version: [2, 3000, 2222], isLatest: true }) } };
}

test('connexion : version la plus récente, getMessage sans faux message, ancien socket nettoyé, 515 → nouvelle connexion, 440 → on s’arrête (pas de boucle)', async () => {
  const { createBot, pickVersion } = await import('../lib/bot.js');
  const { state } = await import('../lib/engine.js');
  const { B, socks } = fakeBaileys();
  assert.deepEqual(await pickVersion(B, {}), [2, 3000, 2222], 'on prend la plus récente des deux sources');
  assert.deepEqual(await pickVersion(B, { WA_VERSION: '2,3000,7' }), [2, 3000, 7]);
  const ctl = createBot(B, { logger: { level: 'silent', child() { return this; }, info() {}, warn() {}, error() {}, debug() {}, trace() {} }, noExit: true });
  await ctl.connect();
  assert.equal(socks.length, 1);
  const s1 = socks[0];
  assert.equal(typeof s1.cfg.getMessage, 'function'); assert.equal(typeof s1.cfg.cachedGroupMetadata, 'function');
  assert.deepEqual(s1.cfg.version, [2, 3000, 2222]);
  assert.equal(await s1.cfg.getMessage({ id: 'jamais-vu' }), undefined);
  const r = await s1.sendMessage('x@s.whatsapp.net', { text: 'hello' });
  assert.equal((await s1.cfg.getMessage(r.key)).text, 'hello', 'un message envoyé reste récupérable pour les retries');
  // 515 : nouvelle connexion immédiate, l'ancien socket est fermé et ses écouteurs retirés
  s1.ev.emit('connection.update', { connection: 'close', lastDisconnect: { error: { output: { statusCode: 515 } } } });
  await sleep(50);
  assert.equal(socks.length, 2); assert.equal(s1.ended, true); assert.equal(s1.ev.listenerCount('messages.upsert'), 0);
  assert.equal(ctl.bot.attempt, 0, 'un redémarrage demandé n’est pas un échec');
  const s2 = socks[1];
  // coupure normale : compteur d'essais + délai, pas de reconnexion instantanée
  s2.ev.emit('connection.update', { connection: 'close', lastDisconnect: { error: { output: { statusCode: 428 } } } });
  await sleep(20); assert.equal(ctl.bot.attempt, 1); assert.equal(socks.length, 2); assert.equal(state.conn.lastClose.code, 428);
  // 440 : une autre instance a pris la session → arrêt net
  ctl.bot.connecting = false; await ctl.connect(); const s3 = socks[2]; assert.ok(s3);
  s3.ev.emit('connection.update', { connection: 'close', lastDisconnect: { error: { output: { statusCode: 440 } } } });
  await sleep(30); assert.equal(ctl.bot.halted, true); assert.equal(socks.length, 3, 'aucune reconnexion après 440');
  await ctl.shutdown(0, 'test');
});

test('message illisible (« en attente ») : compté, noté, et récupération demandée au téléphone', async () => {
  const { createBot } = await import('../lib/bot.js');
  const L = await import('../lib/log.js');
  const { B, socks } = fakeBaileys();
  const ctl = createBot(B, { logger: { level: 'silent', child() { return this; }, info() {}, warn() {}, error() {}, debug() {}, trace() {} }, noExit: true });
  ctl.bot.halted = false; ctl.bot.stopping = false; await ctl.connect();
  const sock = socks.at(-1), before = L.counters.undecryptable;
  ctl.onUndecryptable(sock, { key: { id: 'LOST1', remoteJid: 'g@g.us', participant: 'p@lid' }, messageStubParameters: ['No session found'] });
  assert.equal(L.counters.undecryptable, before + 1);
  await sleep(2700); assert.deepEqual(sock.resent, ['LOST1']);
});
