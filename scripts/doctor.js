// ============================================================
//  npm run doctor — vérifie que la machine est prête (Termux ou serveur)
// ============================================================
import './../lib/env.js';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import config from '../config.js';
import { lockInfo } from '../lib/session.js';

let bad = 0, warn = 0;
const ok = (m) => console.log('✅', m);
const ko = (m, hint) => { bad++; console.log('❌', m); if (hint) console.log('   ↳', hint); };
const wa = (m, hint) => { warn++; console.log('⚠️ ', m); if (hint) console.log('   ↳', hint); };
const run = (bin, args) => { try { const r = spawnSync(bin, args, { encoding: 'utf8', timeout: 8000 }); return r.error ? null : (r.stdout || r.stderr || '').split('\n')[0].trim(); } catch { return null; } };

console.log(`\n🕷️ Spider le Clown V${config.version} — diagnostic\n`);
const T = config.platform.termux;
console.log(`Machine : ${config.platform.name} · ${os.cpus().length} cœur(s) · ${Math.round(os.totalmem() / 1048576)} Mo de RAM (${Math.round(os.freemem() / 1048576)} Mo libres)${config.platform.lowMemory ? ' → mode économe' : ''}\n`);

const major = Number(process.versions.node.split('.')[0]);
major >= 20 ? ok(`Node ${process.version}`) : ko(`Node ${process.version} trop ancien (Baileys 7 demande Node 20+)`, T ? 'pkg install nodejs-lts' : 'curl -fsSL https://deb.nodesource.com/setup_22.x | sudo bash - && sudo apt install nodejs');

let bv = null;
try { bv = JSON.parse(fs.readFileSync('node_modules/@whiskeysockets/baileys/package.json', 'utf8')).version; } catch {}
if (!bv) ko('Baileys non installé', 'npm install --omit=dev');
else if (/^6\./.test(bv)) ko(`Baileys ${bv} : ancienne version → messages « en attente » dans les chats LID`, 'npm install  (le package.json demande 7.0.0-rc14)');
else ok(`Baileys ${bv}`);

const ff = run('ffmpeg', ['-version']);
ff ? ok(`ffmpeg : ${ff.slice(0, 50)}`) : ko('ffmpeg introuvable (audio, vidéo, stickers)', T ? 'pkg install ffmpeg' : 'sudo apt install ffmpeg');
if (ff) {
  try { const enc = spawnSync('ffmpeg', ['-hide_banner', '-encoders'], { encoding: 'utf8', timeout: 8000 }).stdout || ''; const miss = ['libopus', 'libwebp'].filter((e) => !enc.includes(e)); miss.length ? wa(`ffmpeg sans ${miss.join(' ni ')} : stickers animés / sonores et notes vocales limités`, T ? 'pkg install ffmpeg (la version Termux les contient)' : 'sudo apt install ffmpeg') : ok('ffmpeg : libopus + libwebp (stickers sonores, notes vocales)'); } catch {}
}
const fp = run('ffprobe', ['-version']);
fp ? ok('ffprobe') : wa('ffprobe introuvable (.infomedia)', 'installé avec ffmpeg normalement');
const yt = run(config.ytdlpPath, ['--version']);
yt ? ok(`yt-dlp ${yt}`) : wa('yt-dlp introuvable : .dl .mp3 .play… indisponibles', 'python -m pip install -U yt-dlp');

try { const s = (await import('sharp')).default; await s({ create: { width: 4, height: 4, channels: 3, background: '#fff' } }).png().toBuffer(); ok(`sharp ${s.versions?.sharp || ''} (effets sur images)`); }
catch (e) { wa('sharp indisponible : les effets d\'images (.flou, .meme…) ne marcheront pas', T ? 'Normal sur Termux. Stickers/audio/vidéo marchent sans. Essai : WITH_SHARP=1 sh scripts/install-termux.sh' : 'npm install sharp'); }

for (const d of [config.sessionDir, path.dirname(config.dataFile), config.logDir]) {
  try { fs.mkdirSync(d, { recursive: true }); fs.accessSync(d, fs.constants.W_OK); ok(`Dossier inscriptible : ${d}`); } catch { ko(`Dossier non inscriptible : ${d}`, 'vérifie les droits (chmod / chown)'); }
}

const lock = lockInfo(config.sessionDir);
lock ? ko(`Un autre processus (PID ${lock.pid}) utilise déjà cette session`, 'Une session WhatsApp = un seul processus. Arrête l\'autre avant de lancer celui-ci.') : ok('Aucun autre processus sur cette session');

try {
  const creds = JSON.parse(fs.readFileSync(path.join(config.sessionDir, 'creds.json'), 'utf8'));
  creds.registered ? ok('Session WhatsApp enregistrée (déjà jumelée)') : wa('Session pas encore jumelée', config.pairingNumber ? 'lance le bot : un code de jumelage s\'affichera' : 'mets PAIRING_NUMBER dans .env, ou scanne le QR code');
} catch { config.pairingNumber ? ok('Pas encore de session : un code de jumelage sera demandé au lancement') : wa('Pas de session et PAIRING_NUMBER vide : un QR code sera affiché au lancement'); }
config.owners.length ? ok(`Propriétaire(s) : ${config.owners.join(', ')}`) : wa('Aucun propriétaire (OWNERS)');

try {
  const r = await fetch('https://web.whatsapp.com/', { method: 'HEAD', signal: AbortSignal.timeout(8000) });
  ok(`Réseau : web.whatsapp.com répond (${r.status})`);
} catch (e) { ko('web.whatsapp.com injoignable', 'vérifie la connexion / le pare-feu / le DNS'); }

console.log(`\n${bad ? `❌ ${bad} problème(s) à corriger` : '✅ Tout est prêt'}${warn ? ` · ⚠️ ${warn} avertissement(s)` : ''}\n`);
process.exit(bad ? 1 : 0);
