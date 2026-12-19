import { sendFileAs } from '../lib/media.js';
import { cmd } from '../lib/core.js';
import { fetchJson, fetchBuffer } from '../lib/net.js';
import * as dl from '../lib/dl.js';
import { once } from '../lib/ai.js';
import { ffmpeg } from '../lib/wa.js';
import { MSG, err, wait } from '../lib/theme.js';
import { card, kv, medal } from '../lib/ui.js';
import { first, pick, numOf } from '../lib/helpers.js';

const N = (name, o) => cmd({ cat: 'anime', ...o, name });
const safe = (fn) => async (c) => { try { await fn(c); } catch (e) { await c.reply(`${err()}\n_${String(e.message).slice(0, 220)}_`); } };

// ---------- AniList (GraphQL, sans clé) ----------
async function anilist(query, variables) {
  const r = await fetch('https://graphql.anilist.co', { method: 'POST', headers: { 'content-type': 'application/json', accept: 'application/json' }, body: JSON.stringify({ query, variables }), signal: AbortSignal.timeout(20000) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok || j.errors) throw new Error(j.errors?.[0]?.message === 'Not Found.' ? 'Introuvable' : j.errors?.[0]?.message || 'AniList : HTTP ' + r.status);
  return j.data;
}
const MEDIA = `id siteUrl title { romaji english native } description(asHtml: false) episodes chapters volumes status averageScore popularity genres format season seasonYear
  coverImage { extraLarge large } trailer { id site } nextAiringEpisode { episode airingAt } studios(isMain: true) { nodes { name } } externalLinks { site url type } startDate { year }`;
const findMedia = async (q, type = 'ANIME') => (await anilist(`query($q:String,$t:MediaType){ Media(search:$q,type:$t,sort:SEARCH_MATCH){ ${MEDIA} } }`, { q, t: type })).Media;
const clean = (h) => String(h || '').replace(/<br\s*\/?>/gi, '\n').replace(/<[^>]+>/g, '').replace(/\n{3,}/g, '\n\n').trim();
const title = (m) => m.title.english || m.title.romaji;
const STATUS = { FINISHED: 'Terminé', RELEASING: 'En cours', NOT_YET_RELEASED: 'À venir', CANCELLED: 'Annulé', HIATUS: 'En pause' };
async function frSynopsis(txt) {
  if (!txt) return 'Pas de synopsis.';
  const short = first(clean(txt), 520);
  try { return await Promise.race([once('Traduis en français naturel, sans commentaire :', short), new Promise((_, rej) => setTimeout(() => rej(new Error('t')), 12000))]); } catch { return short; }
}
async function sendMedia(c, m, extra = []) {
  const syn = await frSynopsis(m.description);
  const lines = [
    kv('Titre', first(title(m), 50)), m.title.native ? kv('Japonais', m.title.native) : '',
    kv('Format', `${m.format || '?'}${m.episodes ? ' · ' + m.episodes + ' ép.' : ''}${m.chapters ? ' · ' + m.chapters + ' chap.' : ''}`), kv('Statut', STATUS[m.status] || m.status),
    kv('Note', m.averageScore ? `${m.averageScore}/100` : '—'), kv('Année', m.startDate?.year || m.seasonYear || '?'),
    m.studios?.nodes?.length ? kv('Studio', m.studios.nodes[0].name) : '', kv('Genres', (m.genres || []).slice(0, 4).join(', ') || '—'),
    m.nextAiringEpisode ? kv('Prochain épisode', `n°${m.nextAiringEpisode.episode} le ${new Date(m.nextAiringEpisode.airingAt * 1000).toLocaleDateString('fr-FR')}`) : '',
    '', syn, ...extra,
  ].filter((x) => x !== '' || true);
  const caption = card('🎌', first(title(m), 40), lines.filter((x, i, a) => !(x === '' && a[i - 1] === '')), m.siteUrl);
  try { const { buffer } = await fetchBuffer(m.coverImage.extraLarge || m.coverImage.large, { maxMB: 8 }); return await c.send({ image: buffer, caption }); } catch { return c.reply(caption); }
}

// ---------- Fiches ----------
N('anime', { sub: 'Fiches', aliases: ['animeinfo'], desc: 'Fiche d’un anime : note, épisodes, studio, synopsis, prochain épisode', usage: 'titre', run: safe(async (c) => { if (!c.text) return c.reply(MSG.args); await sendMedia(c, await findMedia(c.text)); }) });
N('manga', { sub: 'Fiches', desc: 'Fiche d’un manga', usage: 'titre', run: safe(async (c) => { if (!c.text) return c.reply(MSG.args); await sendMedia(c, await findMedia(c.text, 'MANGA')); }) });
N('fichepersonnage', { sub: 'Fiches', aliases: ['character'], desc: 'Fiche d’un personnage d’anime/manga', usage: 'nom', run: safe(async (c) => {
  if (!c.text) return c.reply(MSG.args);
  const ch = (await anilist(`query($q:String){ Character(search:$q){ name{full native} description(asHtml:false) image{large} favourites siteUrl media(perPage:3){nodes{title{romaji english}}} } }`, { q: c.text })).Character;
  const caption = card('🦸', ch.name.full, [ch.name.native ? kv('Japonais', ch.name.native) : '', kv('Apparaît dans', ch.media.nodes.map((n) => n.title.english || n.title.romaji).join(', ') || '—'), kv('Favoris', ch.favourites), '', first(clean(ch.description).replace(/~!|!~/g, ''), 380)].filter((x, i, a) => !(x === '' && a[i - 1] === '')), ch.siteUrl);
  try { const { buffer } = await fetchBuffer(ch.image.large, { maxMB: 6 }); await c.send({ image: buffer, caption }); } catch { await c.reply(caption); }
}) });
N('stream', { sub: 'Fiches', aliases: ['ouvoir', 'streaming'], desc: 'Où regarder un anime légalement (plateformes officielles)', usage: 'titre', run: safe(async (c) => {
  if (!c.text) return c.reply(MSG.args);
  const m = await findMedia(c.text), links = (m.externalLinks || []).filter((l) => l.type === 'STREAMING');
  await c.reply(card('📺', first(title(m), 40), [links.length ? 'Plateformes officielles :' : 'Aucune plateforme officielle listée (pas encore licencié ?).', ...links.map((l) => `▸ ${l.site}\n   ${l.url}`), '', `Fiche : ${m.siteUrl}`]));
}) });
N('episodes', { sub: 'Fiches', aliases: ['eps'], desc: 'Liste les titres des épisodes d’un anime', usage: 'titre [page]', run: safe(async (c) => {
  const page = /^\d+$/.test(c.args.at(-1) || '') && c.args.length > 1 ? Number(c.args.pop()) : 1, q = c.args.join(' ');
  if (!q) return c.reply(MSG.args);
  const s = await fetchJson(`https://api.jikan.moe/v4/anime?q=${encodeURIComponent(q)}&limit=1`); const a = s.data?.[0]; if (!a) return c.reply('🕸️ Introuvable.');
  const e = await fetchJson(`https://api.jikan.moe/v4/anime/${a.mal_id}/episodes?page=${page}`);
  if (!e.data?.length) return c.reply('🕸️ Pas de liste d’épisodes.');
  await c.reply(card('📋', first(a.title, 36), e.data.slice(0, 25).map((x) => `${x.mal_id}. ${first(x.title, 52)}`), e.pagination?.has_next_page ? `suite : .episodes ${q} ${page + 1}` : 'fin de liste'));
}) });

// ---------- Découvertes ----------
const seasonNow = () => { const d = new Date(), m = d.getMonth() + 1; return { season: m <= 3 ? 'WINTER' : m <= 6 ? 'SPRING' : m <= 9 ? 'SUMMER' : 'FALL', year: d.getFullYear() }; };
const list = async (variables, head) => {
  const d = await anilist(`query($s:MediaSeason,$y:Int,$sort:[MediaSort]){ Page(perPage:12){ media(type:ANIME,season:$s,seasonYear:$y,sort:$sort,isAdult:false){ title{romaji english} averageScore episodes format } } }`, variables);
  return d.Page.media.map((m, i) => `${medal(i)} ${first(m.title.english || m.title.romaji, 36)}${m.averageScore ? ` — ${m.averageScore}` : ''}`);
};
N('saison', { sub: 'Découvertes', aliases: ['animesaison'], desc: 'Les animes populaires de la saison en cours', run: safe(async (c) => { const s = seasonNow(); await c.reply(card('🌸', `Saison ${s.season.toLowerCase()} ${s.year}`, await list({ s: s.season, y: s.year, sort: ['POPULARITY_DESC'] }))); }) });
N('animetop', { sub: 'Découvertes', aliases: ['topanime'], desc: 'Top des animes les mieux notés', run: safe(async (c) => { await c.reply(card('🏆', 'Top animes', await list({ sort: ['SCORE_DESC'] }), 'note sur 100')); }) });
N('animehasard', { sub: 'Découvertes', aliases: ['animealeatoire', 'randomanime'], desc: 'Un anime au hasard pour ce soir', run: safe(async (c) => {
  const j = await fetchJson('https://api.jikan.moe/v4/random/anime'); const a = j.data;
  const caption = card('🎲', first(a.title, 40), [kv('Type', a.type || '?'), kv('Épisodes', a.episodes ?? '?'), kv('Note', a.score ?? '—'), kv('Année', a.year ?? '?'), kv('Genres', (a.genres || []).map((g) => g.name).slice(0, 4).join(', ')), '', first(a.synopsis || '', 300)], a.url);
  try { const { buffer } = await fetchBuffer(a.images.jpg.large_image_url, { maxMB: 6 }); await c.send({ image: buffer, caption }); } catch { await c.reply(caption); }
}) });
const DAYS = { lundi: 'monday', mardi: 'tuesday', mercredi: 'wednesday', jeudi: 'thursday', vendredi: 'friday', samedi: 'saturday', dimanche: 'sunday' };
N('planning', { sub: 'Découvertes', aliases: ['animeplanning'], desc: 'Animes diffusés un jour donné (aujourd’hui par défaut)', usage: '[jour]', run: safe(async (c) => {
  const fr = Object.keys(DAYS), today = fr[(new Date().getDay() + 6) % 7], day = (c.args[0] || today).toLowerCase();
  if (!DAYS[day]) return c.reply('📅 Donne un jour : lundi, mardi…');
  const j = await fetchJson(`https://api.jikan.moe/v4/schedules?filter=${DAYS[day]}&limit=15&sfw=true`);
  await c.reply(card('📅', `Planning ${day}`, (j.data || []).map((a) => `▸ ${first(a.title_english || a.title, 40)}${a.broadcast?.time ? ` · ${a.broadcast.time} (JST)` : ''}`), 'heures japonaises'));
}) });

// ---------- Médias ----------
N('trailer', { heavy: 'net', sub: 'Médias', aliases: ['bandeannonce'], desc: 'Envoie la bande-annonce officielle d’un anime', usage: 'titre', run: safe(async (c) => {
  if (!c.text) return c.reply(MSG.args);
  const m = await findMedia(c.text); if (m.trailer?.site !== 'youtube') return c.reply('🕸️ Pas de trailer officiel listé pour celui-ci.');
  await c.reply(wait());
  const v = await dl.fetchMediaFile(`https://www.youtube.com/watch?v=${m.trailer.id}`, { kind: 'video', height: 480 });
  try { await sendFileAs(c, 'video', v.path, { mimetype: 'video/mp4', caption: `🎬 Trailer — ${first(title(m), 60)}` }); } finally { v.cleanup(); }
}) });
for (const [name, word] of [['opening', 'opening'], ['ending', 'ending']]) {
  N(name, { heavy: 'net', sub: 'Médias', aliases: [name === 'opening' ? 'op' : 'ed'], desc: `Le son du ${word} d’un anime (ajoute « video » pour la vidéo)`, usage: 'titre [video]', run: safe(async (c) => {
    if (!c.text) return c.reply(MSG.args);
    const asVideo = /\bvideo\b/i.test(c.text), q = c.text.replace(/\bvideo\b/i, '').trim();
    await c.reply(wait());
    const v = await dl.fetchMediaFile(`${q} anime ${word} full`, { kind: asVideo ? 'video' : 'audio', height: 480 });
    try { await (asVideo ? sendFileAs(c, 'video', v.path, { mimetype: 'video/mp4', caption: v.title }) : sendFileAs(c, 'audio', v.path, { mimetype: 'audio/mpeg', fileName: v.title + '.mp3' })); } finally { v.cleanup(); }
  }) });
}
N('quelanime', { sub: 'Médias', aliases: ['tracemoe', 'whatanime'], desc: 'Retrouve l’anime, l’épisode et la minute d’une capture d’écran', usage: 'image (ou réponse)', run: safe(async (c) => {
  const m = await c.media(['image', 'video', 'sticker']); if (!m) return c.reply(MSG.media);
  await c.reply(wait());
  const r = await fetch('https://api.trace.moe/search?anilistInfo', { method: 'POST', headers: { 'content-type': m.mime || 'image/jpeg' }, body: m.buffer, signal: AbortSignal.timeout(30000) });
  const j = await r.json(); const t = j.result?.[0]; if (!t) return c.reply('🕸️ Aucune correspondance.');
  const nm = t.anilist?.title?.english || t.anilist?.title?.romaji || 'Inconnu', mm = Math.floor(t.from / 60), ss = String(Math.floor(t.from % 60)).padStart(2, '0');
  const text = card('🔍', first(nm, 40), [kv('Épisode', t.episode ?? '?'), kv('Minute', `${mm}:${ss}`), kv('Ressemblance', (t.similarity * 100).toFixed(1) + ' %'), t.similarity < 0.85 ? '⚠️ Faible : ce n’est peut-être pas le bon.' : '✅ Correspondance solide.']);
  try { const { buffer } = await fetchBuffer(t.video + '&size=l', { maxMB: 10 }); await c.send({ video: buffer, mimetype: 'video/mp4', caption: text }); } catch { await c.reply(text); }
}) });

// ---------- Images et GIF ----------
const nekos = async (cat) => (await fetchJson(`https://nekos.best/api/v2/${cat}`)).results[0];
for (const [name, cat, desc] of [['waifu', 'waifu', 'Une image de waifu'], ['husbando', 'husbando', 'Une image de husbando'], ['neko', 'neko', 'Une image de neko'], ['kitsune', 'kitsune', 'Une image de kitsune']]) {
  N(name, { sub: 'Images', desc, run: safe(async (c) => { const r = await nekos(cat); const { buffer } = await fetchBuffer(r.url, { maxMB: 8 }); await c.send({ image: buffer, caption: r.artist_name ? `🎨 ${r.artist_name}` : '' }); }) });
}
const ACTIONS = { hug: 'câline', pat: 'caresse la tête de', slap: 'gifle', kiss: 'embrasse', cuddle: 'fait un câlin à', poke: 'pique', bite: 'mord', tickle: 'chatouille', punch: 'met un pain à', wave: 'salue', highfive: 'checke', handhold: 'tient la main de', yeet: 'catapulte', cry: 'pleure', dance: 'danse', laugh: 'rit', smug: 'fait le malin', blush: 'rougit', facepalm: 'se facepalm', sleep: 'dort', shrug: 'hausse les épaules', wink: 'fait un clin d’œil à', baka: 'traite de baka', stare: 'fixe', pout: 'boude', happy: 'est content' };
N('animegif', { sub: 'Images', aliases: ['reaction', 'gifanime'], desc: `GIF d’anime : ${Object.keys(ACTIONS).slice(0, 8).join(', ')}…`, usage: 'action [@membre]', run: safe(async (c) => {
  const a = (c.args[0] || '').toLowerCase();
  if (!ACTIONS[a]) return c.reply(card('🎭', 'Actions disponibles', [Object.keys(ACTIONS).join(' · ')], 'Ex : .animegif hug @membre'));
  const r = await nekos(a), { buffer } = await fetchBuffer(r.url, { maxMB: 8 });
  const mp4 = await ffmpeg(buffer, ['-movflags', '+faststart', '-pix_fmt', 'yuv420p', '-vf', 'scale=trunc(iw/2)*2:trunc(ih/2)*2'], 'mp4');
  const t = c.targets()[0];
  await c.send({ video: mp4, gifPlayback: true, caption: t ? `${c.pushName || '@' + c.num} ${ACTIONS[a]} @${numOf(t)} 😏` : r.anime_name ? `🎞️ ${r.anime_name}` : '', mentions: t ? [t] : [] });
}) });
