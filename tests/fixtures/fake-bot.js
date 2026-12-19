// Faux robot pour les tests du site : mêmes messages IPC que lib/bot.js, sans WhatsApp.
import fs from 'node:fs';
import path from 'node:path';

const env = process.env;
const authDir = env.SESSION_DIR;
const dataFile = env.DATA_FILE;
const dir = path.dirname(dataFile);
const number = String(env.PAIRING_NUMBER || '').replace(/\D/g, '');
const num = (k, d) => (env[k] !== undefined && env[k] !== '' ? Number(env[k]) : d);
const send = (m) => process.send?.(m);
fs.mkdirSync(authDir, { recursive: true });
const creds = path.join(authDir, 'creds.json');
let messages = 0;
let commands = 0;
let openedAt = 0;
let online = false;

const stats = () => send({ type: 'stats', online, openedAt, messages, commands, lastActivity: online ? Date.now() : 0, rssMB: 50 });

function open(n) {
  online = true; openedAt = Date.now();
  console.log(`connecté ${n} (faux robot)`);
  send({ type: 'open', jid: `${n}:7@s.whatsapp.net` });
  setInterval(() => { messages++; if (messages % 3 === 0) commands++; stats(); }, num('FAKE_STATS_MS', 150));
  if (env.FAKE_LOGOUT_AFTER_MS) setTimeout(() => { send({ type: 'logged-out' }); process.exit(0); }, num('FAKE_LOGOUT_AFTER_MS', 200));
  if (env.FAKE_CRASH_ONCE) {
    const flag = path.join(dir, 'crashed.flag');
    if (!fs.existsSync(flag)) setTimeout(() => { fs.writeFileSync(flag, '1'); process.exit(1); }, 150);
  }
}

function link(n) {
  fs.writeFileSync(creds, JSON.stringify({ registered: true, me: { id: `${n}:7@s.whatsapp.net` } }));
  fs.writeFileSync(path.join(authDir, `session-${n}.0.json`), JSON.stringify({ k: 1 }));
  fs.writeFileSync(dataFile, JSON.stringify({ global: {}, stats: { commands: 0 } }));
  open(n);
}

process.on('message', (m) => { if (m?.type === 'logout') setTimeout(() => process.exit(0), 30); });
process.on('SIGTERM', () => process.exit(0));

let registered = null;
try { registered = JSON.parse(fs.readFileSync(creds, 'utf8')); } catch {}
if (registered?.registered) {
  const n = String(registered.me.id).split(':')[0];
  if (env.FAKE_INVALID) setTimeout(() => send({ type: 'qr', qr: 'LOST' }), 40);
  else setTimeout(() => open(n), 40);
} else if (number) {
  if (env.FAKE_PAIRING_ERROR) setTimeout(() => send({ type: 'pairing-error', error: 'boom' }), 40);
  else setTimeout(() => send({ type: 'pairing-code', code: 'ABCD1234' }), 40);
  if (!env.FAKE_NO_LINK && !env.FAKE_PAIRING_ERROR) setTimeout(() => link(number), num('FAKE_LINK_AFTER_MS', 400));
} else {
  let i = 0;
  const t = setInterval(() => send({ type: 'qr', qr: `QR-${++i}` }), 120);
  if (!env.FAKE_NO_LINK) setTimeout(() => { clearInterval(t); link(env.FAKE_JID_NUMBER || '22890000001'); }, num('FAKE_LINK_AFTER_MS', 700));
}
setInterval(() => {}, 1 << 30);
