import { cmd } from '../lib/core.js';
import config from '../config.js';
import { ffmpegFile, ffprobeFile } from '../lib/wa.js';
import { inputFile, sendFileAs } from '../lib/media.js';
import { ok, err, MSG } from '../lib/theme.js';
import { card, kv } from '../lib/ui.js';
import { parseNum, duration, clamp } from '../lib/helpers.js';

const A = (name, o) => cmd({ cat: 'audio', ...o, name });
const MIME = { mp3: 'audio/mpeg', wav: 'audio/wav', flac: 'audio/flac', ogg: 'audio/ogg', m4a: 'audio/mp4' };
const safe = (fn) => async (c) => { try { await fn(c); } catch (e) { await c.reply(`${err()}\n_${String(e.message).slice(0, 200)}_`); } };

// Tout se passe sur le disque (téléchargement → ffmpeg → envoi) : aucun gros fichier en mémoire.
async function source(c, kinds) {
  const m = await inputFile(c, kinds);
  if (!m) { await c.reply(kinds.length === 1 && kinds[0] === 'video' ? '🎬 Réponds à une vidéo.' : '🎧 Réponds à un audio, une note vocale ou une vidéo.'); return null; }
  if ((m.node?.seconds || 0) > config.maxMediaSeconds) { m.cleanup(); await c.reply('⏱️ Trop long pour ma toile (limite : ' + config.maxMediaSeconds + ' s).'); return null; }
  return m;
}
async function process_(m, args, ext, send) {
  let out;
  try { out = await ffmpegFile(m.path, args, ext); await send(out); }
  finally { out?.cleanup(); m.cleanup(); }
}
async function audioJob(c, args, ext = 'mp3', ptt = false) {
  const m = await source(c, ['audio', 'video']); if (!m) return;
  await process_(m, ['-vn', ...args], ext, (out) => sendFileAs(c, 'audio', out.path, ptt ? { mimetype: 'audio/ogg; codecs=opus', ptt: true } : { mimetype: MIME[ext] || 'audio/mpeg' }));
}
async function videoJob(c, vf, extra = [], gif = false) {
  const m = await source(c, ['video']); if (!m) return;
  const preset = extra.includes('-preset') ? [] : ['-preset', 'veryfast']; // encodage léger pour les petites machines
  await process_(m, ['-movflags', '+faststart', '-pix_fmt', 'yuv420p', '-vf', vf, ...preset, '-max_muxing_queue_size', '1024', ...extra], 'mp4', (out) => sendFileAs(c, 'video', out.path, { caption: ok(), gifPlayback: gif }));
}

// ---------- Effets de voix et de son ----------
const FX = {
  basses: ['Boost des basses (dB, défaut 10)', (c) => `bass=g=${clamp(parseNum(c.args[0]) || 10, 1, 25)}`, false],
  aigus: ['Boost des aigus (dB, défaut 8)', (c) => `treble=g=${clamp(parseNum(c.args[0]) || 8, 1, 20)}`, false],
  vitesse: ['Change la vitesse (0.5 à 2, défaut 1.5)', (c) => `atempo=${clamp(parseNum(c.args[0]) || 1.5, 0.5, 2)}`, false],
  hauteur: ['Voix plus aiguë (>1) ou plus grave (<1), de 0.5 à 2', (c) => `asetrate=44100*${clamp(parseNum(c.args[0]) || 1.3, 0.5, 2)},aresample=44100`, false],
  volume: ['Volume en % (50 à 500, défaut 200)', (c) => `volume=${clamp(parseNum(c.args[0]) || 200, 10, 500) / 100}`, false],
  nightcore: ['Nightcore (plus rapide et aigu)', () => 'asetrate=44100*1.25,aresample=44100', false],
  chipmunk: ['Voix de chipmunk', () => 'asetrate=44100*1.6,aresample=44100', false],
  grave: ['Voix grave de monstre', () => 'asetrate=44100*0.7,aresample=44100', false],
  robot: ['Voix de robot', () => 'afftfilt=real=\'hypot(re,im)*sin(0)\':imag=\'hypot(re,im)*cos(0)\':win_size=512:overlap=0.75', true],
  echo: ['Ajoute un écho à l’audio', () => 'aecho=0.8:0.88:60:0.4', false],
  reverb: ['Réverbération de cathédrale', () => 'aecho=0.8:0.9:40|70|90:0.4|0.3|0.2', true],
  telephone: ['Voix au téléphone', () => 'highpass=f=300,lowpass=f=3400', false],
  megaphone: ['Mégaphone', () => 'highpass=f=500,lowpass=f=3000,volume=2', true],
  souseau: ['Sous l’eau', () => 'lowpass=f=400', true],
  huitd: ['Effet 8D (casque conseillé)', () => 'apulsator=hz=0.125', true],
  envers: ['Lecture à l’envers', () => 'areverse', false],
  normaliservolume: ['Normalise le volume', () => 'loudnorm', true],
  debruiter: ['Réduit le bruit de fond', () => 'afftdn', true],
  voixclaire: ['Voix plus claire et présente', () => 'highpass=f=100,equalizer=f=3000:t=q:w=1:g=5', true],
  sansilence: ['Supprime les silences', () => 'silenceremove=start_periods=1:start_threshold=-50dB:stop_periods=-1:stop_duration=1:stop_threshold=-50dB', true],
};
for (const [name, [desc, f, prem]] of Object.entries(FX)) A(name, { sub: 'Effets audio', premium: prem, desc, usage: '[valeur] audio/vidéo (ou réponse)', run: safe((c) => audioJob(c, ['-af', f(c)])) });
A('bassboost', { sub: 'Effets audio', desc: 'Basses énormes (alias rapide)', run: safe((c) => audioJob(c, ['-af', 'bass=g=18,volume=1.2'])) });

// ---------- Conversions ----------
A('tomp3', { sub: 'Conversions', aliases: ['versmp3'], desc: 'Audio ou vidéo → MP3', run: safe((c) => audioJob(c, ['-b:a', '192k'])) });
A('versvn', { sub: 'Conversions', aliases: ['tovn', 'ptt'], desc: 'Audio → note vocale', run: safe((c) => audioJob(c, ['-c:a', 'libopus', '-b:a', '48k', '-ac', '1'], 'ogg', true)) });
A('extraireaudio', { sub: 'Conversions', desc: 'Extrait la piste audio d’une vidéo (M4A)', run: safe((c) => audioJob(c, ['-c:a', 'aac', '-b:a', '192k'], 'm4a')) });
A('audiowav', { sub: 'Conversions', desc: 'Audio → WAV', run: safe((c) => audioJob(c, [], 'wav')) });
A('audioflac', { sub: 'Conversions', desc: 'Audio → FLAC', run: safe((c) => audioJob(c, [], 'flac')) });
A('couperaudio', { sub: 'Conversions', desc: 'Découpe un extrait (début et durée en secondes)', usage: 'début durée', run: safe((c) => { const s = parseNum(c.args[0]), d = parseNum(c.args[1]); if (!Number.isFinite(s) || !d) return c.reply('🤡 Format : *.couperaudio 10 30*'); return audioJob(c, ['-ss', String(s), '-t', String(d)]); }) });
A('infomedia', { sub: 'Conversions', desc: 'Durée, codec et débit d’un audio/vidéo', run: safe(async (c) => {
  const m = await inputFile(c, ['audio', 'video']); if (!m) return c.reply(MSG.media);
  let p; try { p = await ffprobeFile(m.path); } finally { m.cleanup(); }
  const f = p.format || {}, v = (p.streams || []).find((s) => s.codec_type === 'video'), a = (p.streams || []).find((s) => s.codec_type === 'audio');
  c.reply(card('🎞️', 'Média', [kv('Durée', duration(Number(f.duration || 0) * 1000)), kv('Débit', Math.round(Number(f.bit_rate || 0) / 1000) + ' kb/s'), kv('Poids', (m.size / 1048576).toFixed(2) + ' Mo'), v ? kv('Vidéo', `${v.codec_name} ${v.width}×${v.height}`) : '', a ? kv('Audio', `${a.codec_name} ${a.sample_rate} Hz`) : ''].filter(Boolean)));
}) });

// ---------- Vidéo ----------
const V = (name, desc, vf, extra, prem, aliases) => A(name, { sub: 'Vidéo', premium: !!prem, aliases: aliases || [], desc, usage: 'vidéo (ou réponse)', run: safe((c) => videoJob(c, vf, extra || [])) });
V('videomiroir', 'Miroir horizontal', 'hflip');
V('videonb', 'Noir et blanc', 'hue=s=0');
V('videoralenti', 'Ralenti ×2 (sans son)', 'setpts=2*PTS', ['-an']);
V('videoaccel', 'Accéléré ×2 (sans son)', 'setpts=0.5*PTS', ['-an']);
V('videoinverse', 'Lecture à l’envers (sans son)', 'reverse', ['-an'], true);
V('videomuet', 'Retire le son', 'null', ['-an']);
V('videocompresser', 'Compresse la vidéo (480p)', 'scale=-2:480', ['-crf', '33', '-preset', 'veryfast'], true, ['compressvideo']);
V('videocarre', 'Recadre en carré', 'crop=min(iw\\,ih):min(iw\\,ih),scale=640:640', [], true);
V('video360', 'Redimensionne en 360p', 'scale=-2:360');
V('video720', 'Redimensionne en 720p', 'scale=-2:720');
A('videorotation', { sub: 'Vidéo', desc: 'Rotation de la vidéo (90, 180, 270)', usage: '[90|180|270]', run: safe((c) => videoJob(c, { 90: 'transpose=1', 180: 'transpose=1,transpose=1', 270: 'transpose=2' }[c.args[0]] || 'transpose=1')) });
A('videogif', { sub: 'Vidéo', desc: 'Vidéo → GIF animé (envoyé en boucle)', run: safe((c) => videoJob(c, 'fps=12,scale=480:-2', ['-an'], true)) });
A('videocoupe', { sub: 'Vidéo', desc: 'Découpe un extrait de vidéo (début et durée en secondes)', usage: 'début durée', run: safe((c) => { const s = parseNum(c.args[0]), d = parseNum(c.args[1]); if (!Number.isFinite(s) || !d) return c.reply('🤡 Format : *.videocoupe 5 15*'); return videoJob(c, 'null', ['-ss', String(s), '-t', String(d)]); }) });
A('videocapture', { sub: 'Vidéo', desc: 'Capture une image de la vidéo à N secondes', usage: 'secondes', run: safe(async (c) => {
  const m = await source(c, ['video']); if (!m) return; const t = parseNum(c.args[0]) || 0;
  await process_(m, ['-ss', String(t), '-frames:v', '1'], 'jpg', (out) => sendFileAs(c, 'image', out.path, { caption: `📸 Image à ${t} s` }));
}) });
