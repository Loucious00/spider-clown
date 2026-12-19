import { cmd } from '../lib/core.js';
import { fetchJson, fetchText } from '../lib/net.js';
import { MSG, err } from '../lib/theme.js';
import { card, kv } from '../lib/ui.js';
import { parseNum, first } from '../lib/helpers.js';

const N = (name, o) => cmd({ cat: 'web', ...o, name });
const web = (name, desc, usage, fn, extra = {}) => N(name, { sub: extra.sub || 'Infos', aliases: extra.aliases || [], premium: !!extra.premium, desc, usage, run: async (c) => { try { const r = await fn(c); if (r) await c.reply(r); } catch (e) { await c.reply(`${err()}\n_${String(e.message).slice(0, 160)}_`); } } });

web('meteo', 'Météo d’une ville (3 jours)', 'ville', async (c) => {
  if (!c.text) return MSG.args;
  const j = await fetchJson(`https://wttr.in/${encodeURIComponent(c.text)}?format=j1&lang=fr`);
  const cur = j.current_condition[0], area = j.nearest_area?.[0]?.areaName?.[0]?.value || c.text;
  return card('🌦️', area, [cur.lang_fr?.[0]?.value || cur.weatherDesc[0].value, kv('Température', `${cur.temp_C}°C (ressenti ${cur.FeelsLikeC}°C)`), kv('Humidité', cur.humidity + ' %'), kv('Vent', cur.windspeedKmph + ' km/h'), '', ...j.weather.slice(0, 3).map((d) => `📅 ${d.date} : ${d.mintempC}° → ${d.maxtempC}°C`)]);
}, { aliases: ['weather'] });
web('wiki', 'Résumé Wikipédia (préfixe « en: » pour l’anglais)', 'sujet', async (c) => {
  if (!c.text) return MSG.args; const en = /^en:\s*/i.test(c.text), q = c.text.replace(/^en:\s*/i, '');
  const j = await fetchJson(`https://${en ? 'en' : 'fr'}.wikipedia.org/api/rest_v1/page/summary/${encodeURIComponent(q.replace(/\s+/g, '_'))}`);
  return card('📚', j.title, [first(j.extract, 900)], j.content_urls?.desktop?.page || '');
});
web('trad', 'Traduction rapide (sans IA) : « .trad en bonjour » ou « .trad fr>en texte »', 'langue texte', async (c) => {
  let [l, ...t] = c.args; if (!l) return MSG.args; const text = t.join(' ') || c.quotedText; if (!text) return MSG.args;
  const pair = l.includes('>') ? l.replace('>', '|') : `autodetect|${l}`, from = pair.split('|')[0] === 'autodetect' ? 'fr' : pair.split('|')[0];
  const j = await fetchJson(`https://api.mymemory.translated.net/get?q=${encodeURIComponent(text.slice(0, 450))}&langpair=${from}|${pair.split('|')[1]}`);
  return `🌐 ${from}→${pair.split('|')[1]}\n${j.responseData.translatedText}`;
}, { sub: 'Langues' });
web('ip', 'Informations sur une adresse IP', 'adresse', async (c) => { const j = await fetchJson(`http://ip-api.com/json/${encodeURIComponent(c.args[0] || '')}?lang=fr`); if (j.status !== 'success') return '🕸️ Adresse introuvable.'; return card('🌐', j.query, [kv('Lieu', `${j.city}, ${j.regionName}, ${j.country}`), kv('Opérateur', j.isp), kv('Fuseau', j.timezone)]); }, { sub: 'Réseau' });
web('dns', 'Enregistrements DNS (A, MX, TXT…) d’un domaine', 'domaine [type]', async (c) => { if (!c.args[0]) return MSG.args; const t = (c.args[1] || 'A').toUpperCase(); const j = await fetchJson(`https://dns.google/resolve?name=${encodeURIComponent(c.args[0])}&type=${t}`); return j.Answer ? card('🌐', `${c.args[0]} (${t})`, j.Answer.map((a) => '▸ ' + a.data)) : '🕸️ Aucun enregistrement.'; }, { sub: 'Réseau' });
web('estenligne', 'Un site répond-il ?', 'url', async (c) => { if (!c.args[0]) return MSG.args; const u = /^https?:/.test(c.args[0]) ? c.args[0] : 'https://' + c.args[0]; const t = Date.now(); try { const r = await fetch(u, { method: 'HEAD', signal: AbortSignal.timeout(10000) }); return `${r.ok ? '✅' : '⚠️'} ${u} → HTTP ${r.status} en ${Date.now() - t} ms`; } catch { return `❌ ${u} ne répond pas.`; } }, { sub: 'Réseau' });
web('titrepage', 'Titre d’une page web', 'url', async (c) => { if (!c.args[0]) return MSG.args; const h = await fetchText(c.args[0]); const m = /<title[^>]*>([^<]*)<\/title>/i.exec(h); return m ? '📰 ' + m[1].trim() : '🕸️ Pas de titre.'; }, { sub: 'Réseau' });
web('raccourcir', 'Raccourcit un lien (is.gd)', 'url', async (c) => { if (!c.args[0]) return MSG.args; return '🔗 ' + (await fetchText(`https://is.gd/create.php?format=simple&url=${encodeURIComponent(c.args[0])}`)); }, { sub: 'Réseau' });
web('github', 'Profil GitHub ou dépôt (user ou user/depot)', 'user | user/depot', async (c) => {
  const a = c.args[0]; if (!a) return MSG.args;
  if (a.includes('/')) { const j = await fetchJson(`https://api.github.com/repos/${a}`); return card('🐙', j.full_name, [j.description || '', kv('Étoiles', j.stargazers_count), kv('Forks', j.forks_count), kv('Langage', j.language || '?')], j.html_url); }
  const j = await fetchJson(`https://api.github.com/users/${encodeURIComponent(a)}`); return card('🐙', j.login, [j.bio || '', kv('Dépôts', j.public_repos), kv('Abonnés', j.followers)], j.html_url);
}, { sub: 'Dev' });
web('npm', 'Infos d’un paquet npm', 'paquet', async (c) => { if (!c.args[0]) return MSG.args; const j = await fetchJson(`https://registry.npmjs.org/${encodeURIComponent(c.args[0])}/latest`); return card('📦', `${j.name}@${j.version}`, [j.description || '', kv('Licence', j.license || '?')]); }, { sub: 'Dev' });
web('taux', 'Convertit une somme entre devises', 'montant DEV1 DEV2', async (c) => {
  const [m, a, b] = [parseNum(c.args[0]), (c.args[1] || '').toUpperCase(), (c.args[2] || '').toUpperCase()]; if (!Number.isFinite(m) || !a || !b) return '🤡 Format : *.taux 100 EUR USD*';
  const j = await fetchJson(`https://open.er-api.com/v6/latest/${a}`), r = j.rates?.[b]; if (!r) return '🕸️ Devise inconnue.'; return `💱 ${m} ${a} = *${(m * r).toFixed(2)} ${b}*\n_1 ${a} = ${r} ${b}_`;
}, { sub: 'Finance', aliases: ['devise'] });
web('crypto', 'Prix d’une crypto (bitcoin, ethereum, solana…)', 'nom', async (c) => {
  const id = (c.args[0] || 'bitcoin').toLowerCase(); const j = await fetchJson(`https://api.coingecko.com/api/v3/simple/price?ids=${encodeURIComponent(id)}&vs_currencies=eur,usd&include_24hr_change=true`); const d = j[id]; if (!d) return '🕸️ Crypto inconnue (utilise le nom complet : bitcoin, ethereum…).';
  return card('🪙', id, [kv('Prix', `${d.eur} € · ${d.usd} $`), kv('24 h', `${d.eur_24h_change?.toFixed(2)} %`)], 'Information, pas un conseil financier');
}, { sub: 'Finance', aliases: ['btc'] });
web('iss', 'Position actuelle de la Station spatiale', '', async () => { const j = await fetchJson('http://api.open-notify.org/iss-now.json'); return `🛰️ ISS : lat ${j.iss_position.latitude}, lon ${j.iss_position.longitude}\n🗺️ https://maps.google.com/?q=${j.iss_position.latitude},${j.iss_position.longitude}`; }, { sub: 'Science' });
web('seisme', 'Derniers séismes de magnitude 4.5+', '', async () => { const j = await fetchJson('https://earthquake.usgs.gov/earthquakes/feed/v1.0/summary/4.5_day.geojson'); return card('🌍', `Séismes 4.5+ (24 h) : ${j.metadata.count}`, j.features.slice(0, 8).map((f) => `▸ M${f.properties.mag} — ${f.properties.place}`)); }, { sub: 'Science' });
web('apod', 'Image astronomique du jour (NASA)', '', async () => { const j = await fetchJson('https://api.nasa.gov/planetary/apod?api_key=DEMO_KEY'); return card('🔭', j.title, [first(j.explanation, 600)], j.hdurl || j.url); }, { sub: 'Science' });
