import { cmd } from '../lib/core.js';
import * as dl from '../lib/dl.js';
import { fetchJson, fetchBuffer, findUrl, assertPublicUrl } from '../lib/net.js';
import config from '../config.js';
import { sendFileAs } from '../lib/media.js';
import { MSG, err, wait } from '../lib/theme.js';
import { card, kv } from '../lib/ui.js';
import { first } from '../lib/helpers.js';

const D = (name, o) => cmd({ cat: 'dl', ...o, name });
const safe = (fn) => async (c) => { try { await fn(c); } catch (e) { await c.reply(`${err()}\n_${String(e.message).slice(0, 240)}_`); } };
const target = (c) => findUrl(c.text) || findUrl(c.quotedText) || '';
const MB = (n) => (n / 1048576).toFixed(1) + ' Mo';
const busy = new Set(); // un téléchargement à la fois par personne
const guard = (fn) => safe(async (c) => {
  if (busy.has(c.num)) return c.reply('⏳ Un téléchargement est déjà en cours pour toi, patience.');
  busy.add(c.num);
  try { await fn(c); } finally { busy.delete(c.num); }
});

// Envoie le média au bon format (vidéo, audio ou document si trop lourd) — directement depuis le disque,
// puis supprime le fichier temporaire (que l'envoi réussisse ou non).
async function deliver(c, media, kind) {
  const name = media.title.replace(/[^\p{L}\p{N} _.-]/gu, '').slice(0, 60) || 'media';
  try {
    if (kind === 'audio') return await sendFileAs(c, 'audio', media.path, { mimetype: 'audio/mpeg', fileName: name + '.mp3' });
    if (media.size > 60 * 1048576) return await sendFileAs(c, 'document', media.path, { mimetype: 'video/mp4', fileName: name + '.mp4', caption: `🎬 ${media.title}` });
    return await sendFileAs(c, 'video', media.path, { mimetype: 'video/mp4', caption: `🎬 ${first(media.title, 150)}\n_${MB(media.size)}_` });
  } finally { media.cleanup(); }
}
// Une seule annonce (pochette + informations + message d’attente), le son suit quand il est prêt
async function annoncer(c, a) {
  const texte = card('🎧', 'Téléchargeur audio', [
    kv('Titre', first(a.title, 100)),
    a.duration && kv('Durée', dl.fmtDur(a.duration)),
    a.views != null && kv('Vues', String(a.views).replace(/\B(?=(\d{3})+(?!\d))/g, ' ')),
    a.author && kv('Auteur', first(a.author, 60)),
    kv('Statut', 'Téléchargement…'),
  ].filter(Boolean), wait());
  for (const u of a.thumbnails) {
    try {
      await assertPublicUrl(u);
      const { buffer, mime } = await fetchBuffer(u, { maxMB: 5, timeout: 15000 });
      if (/^image\/(jpe?g|png)$/.test(mime)) return await c.send({ image: buffer, caption: texte });
    } catch { /* pochette suivante, sinon texte seul */ }
  }
  await c.reply(texte);
}
async function envoyerSon(c, cible) {
  const infos = await dl.apercu(cible).catch(() => null);
  if (infos) await annoncer(c, infos); else await c.reply(wait()); // sans infos, on télécharge quand même
  await deliver(c, await dl.fetchMediaFile(infos?.url || cible, { kind: 'audio' }), 'audio');
}

async function grab(c, kind, { search = false, height = 720 } = {}) {
  const url = target(c), q = c.text || c.quotedText;
  if (!url && !(search && q)) return c.reply(MSG.args);
  if (kind === 'audio') return envoyerSon(c, url || q);
  await c.reply(wait());
  const m = await dl.fetchMediaFile(url || q, { kind, height });
  await deliver(c, m, kind);
}
const def = (name, desc, kind, extra = {}) => D(name, { sub: extra.sub || (kind === 'audio' ? 'Sons' : 'Vidéos'), desc, usage: extra.search ? 'lien ou titre' : 'lien', aliases: extra.aliases || [], premium: !!extra.premium, run: guard((c) => grab(c, kind, extra)) });

// ---------- Universels ----------
def('dl', 'Télécharge la vidéo d’un lien (YouTube, TikTok, Instagram, Facebook, X, Reddit…)', 'video', { aliases: ['telecharger', 'get'], sub: 'Universels' });
def('mp3', 'Extrait le son d’un lien en MP3', 'audio', { aliases: ['audio', 'son'], sub: 'Universels', search: true });
def('mp4', 'Vidéo d’un lien ou d’un titre YouTube (720p)', 'video', { aliases: ['video'], sub: 'Universels', search: true });
def('mp4hd', 'Vidéo en 1080p (si disponible)', 'video', { height: 1080, premium: true, sub: 'Universels' });
def('mp4leger', 'Vidéo en 360p, pour les petits forfaits', 'video', { height: 360, sub: 'Universels' });
def('play', 'Cherche un titre et envoie le son (musique)', 'audio', { aliases: ['musique', 'chanson'], search: true, sub: 'Musique' });
// ---------- Par plateforme ----------
def('ytmp3', 'Son d’une vidéo YouTube', 'audio', { sub: 'YouTube', search: true });
def('ytmp4', 'Vidéo YouTube (720p)', 'video', { sub: 'YouTube', search: true });
def('tiktok', 'Vidéo TikTok', 'video', { aliases: ['tt'], sub: 'Réseaux' });
def('tiktokmp3', 'Son d’un TikTok', 'audio', { aliases: ['ttmp3'], sub: 'Réseaux' });
def('instagram', 'Vidéo/Reel Instagram', 'video', { aliases: ['ig'], sub: 'Réseaux' });
def('facebook', 'Vidéo Facebook', 'video', { aliases: ['fb'], sub: 'Réseaux' });
def('twitter', 'Vidéo X / Twitter', 'video', { aliases: ['x'], sub: 'Réseaux' });
def('reddit', 'Vidéo Reddit', 'video', { sub: 'Réseaux' });
def('twitch', 'Clip Twitch', 'video', { sub: 'Réseaux' });
def('pinterest', 'Vidéo Pinterest', 'video', { sub: 'Réseaux' });
def('soundcloud', 'Son SoundCloud', 'audio', { aliases: ['sc'], sub: 'Musique' });

D('spotify', { sub: 'Musique', desc: 'Lien Spotify → cherche le titre et envoie le son', usage: 'lien Spotify', run: guard(async (c) => {
  const url = target(c); if (!/open\.spotify\.com\/(intl-\w+\/)?(track|episode)/.test(url)) return c.reply('🎵 Donne un lien de *titre* Spotify (open.spotify.com/track/…).');
  const j = await fetchJson('https://open.spotify.com/oembed?url=' + encodeURIComponent(url));
  await envoyerSon(c, j.title + ' audio');
  await c.reply(`🎵 ${first(j.title, 80)} (trouvé via YouTube, la version peut différer)`);
}) });
D('animedl', { sub: 'Universels', aliases: ['dlanime'], desc: 'Télécharge un clip / opening / AMV depuis un lien public (vidéo, ou audio avec "mp3")', usage: 'lien [mp3]', run: guard(async (c) => {
  const url = target(c); if (!url) return c.reply(MSG.args);
  await c.reply(wait());
  const kind = /\bmp3\b/i.test(c.text) ? 'audio' : 'video';
  await deliver(c, await dl.fetchMediaFile(url, { kind }), kind);
}) });

// ---------- Recherche et infos ----------
D('ytrecherche', { sub: 'Recherche', aliases: ['yts', 'chercher'], desc: 'Top 6 des résultats YouTube', usage: 'recherche', run: safe(async (c) => {
  if (!c.text) return c.reply(MSG.args);
  const r = await dl.search(c.text, 6);
  if (!r.length) return c.reply('🕸️ Aucun résultat.');
  await c.reply(card('🔎', 'YouTube', r.flatMap((v, i) => [`${i + 1}. *${first(v.title, 60)}*`, `   ⏱️ ${dl.fmtDur(v.duration)} · ${first(v.channel || '', 24)}`, `   ${v.url}`]), 'Envoie le lien à .mp3 ou .mp4'));
}) });
D('infolien', { sub: 'Recherche', aliases: ['linkinfo'], desc: 'Titre, durée, auteur, qualité d’une vidéo sans la télécharger', usage: 'lien', run: safe(async (c) => {
  const url = target(c); if (!url) return c.reply(MSG.args);
  const j = await dl.info(url);
  const hs = [...new Set((j.formats || []).map((f) => f.height).filter(Boolean))].sort((a, b) => b - a).slice(0, 5);
  await c.reply(card('🔗', first(j.title || 'Lien', 50), [kv('Site', j.extractor_key || '?'), kv('Auteur', j.uploader || j.channel || '?'), kv('Durée', dl.fmtDur(j.duration)), kv('Vues', j.view_count ?? '?'), kv('Qualités', hs.length ? hs.map((h) => h + 'p').join(' ') : 'audio seul')]));
}) });
D('miniature', { sub: 'Recherche', aliases: ['thumb'], desc: 'Image de couverture d’une vidéo', usage: 'lien', run: guard(async (c) => {
  const url = target(c); if (!url) return c.reply(MSG.args);
  const j = await dl.info(url); if (!j.thumbnail) return c.reply('🕸️ Pas de miniature.');
  await assertPublicUrl(j.thumbnail);
  const { buffer } = await fetchBuffer(j.thumbnail, { maxMB: 10 });
  await c.send({ image: buffer, caption: first(j.title || '', 120) });
}) });
D('fichier', { sub: 'Fichiers', premium: true, aliases: ['dlfichier', 'upload'], desc: 'Télécharge un fichier depuis un lien direct (PDF, ZIP, image…) et te l’envoie', usage: 'lien direct', run: guard(async (c) => {
  const url = target(c); if (!url) return c.reply(MSG.args);
  await assertPublicUrl(url); await c.reply(wait());
  const { buffer, mime, url: final } = await fetchBuffer(url, { maxMB: config.platform.lowMemory ? Math.min(config.maxDownloadMB, 25) : config.maxDownloadMB, timeout: 120000 });
  const name = decodeURIComponent((new URL(final).pathname.split('/').pop() || 'fichier').slice(-80)) || 'fichier';
  if (mime.startsWith('image/')) return c.send({ image: buffer, caption: name });
  await c.send({ document: buffer, mimetype: mime || 'application/octet-stream', fileName: name, caption: `📎 ${MB(buffer.length)}` });
}) });
D('photo', { sub: 'Fichiers', aliases: ['wikiimage', 'imagenom', 'chercherimage'], desc: 'Téléchargeur d’image par nom : donne un nom, je trouve une photo correspondante (une différente à chaque fois)', usage: 'nom', run: guard(async (c) => {
  if (!c.text) return c.reply(MSG.args);
  const { randomImage } = await import('../lib/images.js');
  const pick = await randomImage(c.text, { limit: 24 });
  if (!pick) return c.reply(`🕸️ Aucune image publique trouvée pour « ${c.text} ».`);
  const { buffer } = await fetchBuffer(pick.url, { maxMB: 10, timeout: 30000 });
  await c.send({ image: buffer, caption: `📷 ${first(c.text, 60)}\n_${pick.credit}_` });
}) });

// ---------- Images ----------
const META_IMG = [/<meta[^>]+(?:property|name)=["'](?:og:image(?::secure_url)?|twitter:image(?::src)?)["'][^>]*content=["']([^"']+)["']/gi, /<meta[^>]+content=["']([^"']+)["'][^>]*(?:property|name)=["'](?:og:image(?::secure_url)?|twitter:image(?::src)?)["']/gi];
const decodeHtml = (u) => u.replace(/&amp;/g, '&').replace(/&#x2F;/g, '/').replace(/&#38;/g, '&');
// Récupère une image : lien direct, ou image principale (og:image) d'une page
async function getImage(url) {
  await assertPublicUrl(url);
  const r = await fetchBuffer(url, { maxMB: 25, timeout: 45000 });
  if (r.mime.startsWith('image/')) return { buffer: r.buffer, mime: r.mime, url: r.url };
  if (!/html|xml/.test(r.mime) && r.mime) throw new Error('Ce lien n’est pas une image ni une page web (' + r.mime + ')');
  const html = r.buffer.toString('utf8');
  const found = META_IMG.flatMap((re) => [...html.matchAll(re)].map((m) => m[1]));
  const imgs = [...new Set([...found, ...[...html.matchAll(/<img[^>]+src=["']([^"']+\.(?:jpe?g|png|webp)[^"']*)["']/gi)].map((m) => m[1])])].map((u) => { try { return new URL(decodeHtml(u), r.url).href; } catch { return null; } }).filter(Boolean);
  if (!imgs.length) throw new Error('Aucune image trouvée sur cette page (elle est peut-être privée ou chargée par script).');
  return { candidates: imgs.slice(0, 12), page: r.url };
}
async function fetchOne(u) { await assertPublicUrl(u); const r = await fetchBuffer(u, { maxMB: 25, timeout: 45000 }); if (!r.mime.startsWith('image/')) throw new Error('pas une image'); return r; }

D('dlimage', { sub: 'Images', aliases: ['imgdl', 'telechargerimage', 'dlimg', 'saveimage'], desc: 'Télécharge une image depuis un lien (image directe, ou image principale d’une page) — ajoute « doc » pour l’envoyer en qualité originale', usage: 'lien [doc]', run: guard(async (c) => {
  const url = target(c); if (!url) return c.reply(MSG.args);
  const asDoc = /\bdoc\b/i.test(c.text);
  await c.reply(wait());
  let got = await getImage(url), buf, mime;
  if (got.buffer) { buf = got.buffer; mime = got.mime; }
  else { let lastErr; for (const u of got.candidates) { try { const r = await fetchOne(u); if (r.buffer.length < 4000) continue; buf = r.buffer; mime = r.mime; break; } catch (e) { lastErr = e; } } if (!buf) throw new Error('Images trouvées mais illisibles' + (lastErr ? ' (' + lastErr.message + ')' : '')); }
  if (asDoc) return c.send({ document: buf, mimetype: mime, fileName: 'image.' + (mime.split('/')[1] || 'jpg').replace('jpeg', 'jpg') });
  await c.send({ image: buf, caption: `🖼️ ${MB(buf.length)}` });
}) });
D('imagespage', { sub: 'Images', aliases: ['dlimages', 'pageimages'], desc: 'Télécharge jusqu’à 6 images d’une page web', usage: 'lien [nombre]', run: guard(async (c) => {
  const url = target(c); if (!url) return c.reply(MSG.args);
  const n = Math.min(Math.max(parseInt(c.args.find((a) => /^\d+$/.test(a)), 10) || 4, 1), 6);
  await c.reply(wait());
  const got = await getImage(url); const cands = got.candidates || [url]; let sent = 0;
  for (const u of cands) { if (sent >= n) break; try { const r = await fetchOne(u); if (r.buffer.length < 8000) continue; await c.send({ image: r.buffer }); sent++; } catch {} }
  if (!sent) throw new Error('Aucune image téléchargeable trouvée.');
  await c.reply(`${wait().slice(0, 0)}✅ ${sent} image(s) envoyée(s).`);
}) });
