// ============================================================
//  Photos du site — Wikimedia Commons, licences libres vérifiées
//
//  • interroge l'API de Commons pour chaque fichier de la liste WANTED ci-dessous
//  • garde SEULEMENT les photos sous CC0, domaine public, CC BY ou CC BY-SA (jamais NC / ND)
//  • écrit web/public/photos.json : auteur, licence et liens servent à la section « Crédits photos » du site
//
//  Lancement : npm run photos      (lancé aussi automatiquement à la construction Docker sur Render)
//  Ne plante jamais : en cas d'échec, photos.json reste inchangé et le site garde ses fonds dégradés.
//  Pour changer une image : remplace un nom de fichier ci-dessous (sans « File: ») puis relance la commande.
// ============================================================
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const OUT = path.join(ROOT, 'web', 'public', 'photos.json');
const API = 'https://commons.wikimedia.org/w/api.php';
const UA = 'SpiderTheClownSite/1.0 (site officiel du bot WhatsApp Spider; verification des licences de photos)';
const MIN_WIDTH = 1280;

// rôle de la photo sur le site → fichiers Commons candidats (le premier trouvé sous licence libre est utilisé)
export const WANTED = {
  hero: ['Full moon behind branches 3.jpg', 'Full moon behind clouds 1.JPG', 'Noche de luna llena - Full moon night.jpg'],
  'moon-secondary': ['Blood Moon.jpg', 'Total Lunar Eclipse Totality - large image.jpg', 'Blood moon of September 2025 total lunar eclipse.jpg'],
  stars: ['Milky Way Night Sky Black Rock Desert Nevada.jpg', 'Starry Night at La Silla.jpg', 'Night Sky Stars Trees 02.jpg'],
  'spider-1': ['Adult male Paraphidippus aurantius Jumping Spider.jpg', 'Jumping Spider - Flickr - James Niland.jpg', 'Macro-Spider.jpg'],
  'spider-2': ['Araneus gemma -- Orb Weaver Spider.jpg', 'Orb-weaver spider (24871868134).jpg', 'Red orb weaver - spider.jpg'],
  'web-dew': ['Spider web with dew drops04.jpg', 'Dew on spider web Luc Viatour.jpg', 'Spider web with dew drops.jpg'],
  'web-dark': ['Spider web with fog droplets 2.jpg', 'Spider Web in the Mist.jpg', 'Spinnennetz im Gegenlicht.jpg', 'Nightspider.JPG'],
  'forest-fog': ['Purple mist in a forest (Unsplash).jpg', 'Ominous mist (Unsplash).jpg', 'Mist among tree silhouettes (Unsplash).jpg', 'Evergreen forest wreathed in fog (Unsplash).jpg', 'Mystic forest on a foggy day in autumn in Ajdna.jpg'],
  'branches-night': ['Silhouette of bare tree branches under twilight sky.jpg', 'Night Sky Stars Trees 03.jpg', 'Branches of a tree.JPG'],
};

// sujet + point focal par défaut selon le rôle
const META = {
  hero: ['moon', '50% 40%'], 'moon-secondary': ['moon', '50% 40%'], stars: ['stars', '50% 35%'],
  'spider-1': ['spider', '50% 50%'], 'spider-2': ['spider', '50% 50%'], 'web-dew': ['web', '50% 50%'], 'web-dark': ['web', '50% 50%'],
  'forest-fog': ['forest', '50% 60%'], 'branches-night': ['branches', '50% 40%'],
};

// Licences acceptées : CC0, domaine public, CC BY, CC BY-SA (les variantes NC / ND sont refusées)
export function isFreeLicense(name) {
  const s = String(name || '').trim();
  if (/\b(nc|nd)\b/i.test(s)) return false;
  return /^(cc0|cc[ -]zero|public domain|pd[ -])/i.test(s) || /^cc[ -]by([ -]sa)?[ -]\d/i.test(s);
}

const text = (html) => String(html || '')
  .replace(/<[^>]*>/g, ' ').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#0?39;/g, "'").replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&')
  .replace(/\s+/g, ' ').trim();
const slug = (s) => String(s).toLowerCase().replace(/\.[a-z0-9]+$/, '').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60);
const HOST_IMG = /^https:\/\/upload\.wikimedia\.org\//;
const HOST_PAGE = /^https:\/\/commons\.wikimedia\.org\//;

// Une requête à l'API Commons pour ≤ 40 fichiers → Map(nom de fichier → page)
async function ask(files, width, doFetch) {
  const url = new URL(API);
  const params = {
    action: 'query', format: 'json', formatversion: '2', redirects: '1', prop: 'imageinfo',
    iiprop: 'url|size|mime|extmetadata', iiurlwidth: String(width),
    iiextmetadatafilter: 'Artist|LicenseShortName|LicenseUrl|NonFree|ObjectName',
    titles: files.map((f) => `File:${f}`).join('|'),
  };
  for (const [k, v] of Object.entries(params)) url.searchParams.set(k, v);
  const r = await doFetch(url.href, { headers: { 'user-agent': UA, 'api-user-agent': UA }, signal: AbortSignal.timeout(25000) });
  if (!r.ok) throw new Error(`Commons a répondu ${r.status}`);
  const q = (await r.json())?.query || {};
  const alias = new Map();
  for (const n of q.normalized || []) alias.set(n.from, n.to);
  for (const n of q.redirects || []) alias.set(n.from, n.to);
  const pages = new Map((q.pages || []).map((p) => [p.title, p]));
  const out = new Map();
  for (const f of files) {
    let t = `File:${f}`;
    for (let i = 0; i < 5 && alias.has(t); i++) t = alias.get(t);
    out.set(f, pages.get(t) || null);
  }
  return out;
}
async function lookupAll(files, width, doFetch) {
  const all = new Map();
  for (let i = 0; i < files.length; i += 40) for (const [f, p] of await ask(files.slice(i, i + 40), width, doFetch)) all.set(f, p);
  return all;
}

function entryFor(file, p960, p1920) {
  const info = p960 && !p960.missing ? p960.imageinfo?.[0] : null;
  if (!info) return { skip: 'introuvable sur Commons' };
  if (info.mime !== 'image/jpeg') return { skip: `format ${info.mime || '?'} non gardé` };
  if (!(info.width >= MIN_WIDTH)) return { skip: `trop petite (${info.width || '?'} px)` };
  const meta = info.extmetadata || {};
  const license = text(meta.LicenseShortName?.value);
  if (String(meta.NonFree?.value).toLowerCase() === 'true' || !isFreeLicense(license)) return { skip: `licence non retenue (${license || 'inconnue'})` };
  const author = text(meta.Artist?.value).slice(0, 160);
  if (/^cc[ -]by/i.test(license) && !author) return { skip: 'auteur introuvable (obligatoire pour cette licence)' };
  const pageUrl = info.descriptionurl;
  const src960 = info.thumburl;
  const src1920 = p1920?.imageinfo?.[0]?.thumburl || info.url;
  if (!HOST_PAGE.test(pageUrl || '') || !HOST_IMG.test(src960 || '') || !HOST_IMG.test(src1920 || '')) return { skip: 'adresses inattendues' };
  let licenseUrl = String(meta.LicenseUrl?.value || '').replace(/^http:\/\/(creativecommons\.org)/i, 'https://$1');
  if (!/^https:\/\//.test(licenseUrl)) licenseUrl = pageUrl;
  return {
    photo: {
      id: slug(file), roles: [], alt: '', title: text(meta.ObjectName?.value).slice(0, 120) || file.replace(/\.[^.]+$/, ''),
      file: String(p960.title).replace(/^File:/, ''), pageUrl, author: author || 'Auteur non précisé', license, licenseUrl,
      width: info.width, height: info.height, src960, src1920, focus: '50% 50%', tone: 'dark', subject: '',
    },
  };
}

export async function buildPhotos({ doFetch = globalThis.fetch, wanted = WANTED } = {}) {
  const files = [...new Set(Object.values(wanted).flat())];
  const w960 = await lookupAll(files, 960, doFetch);
  const w1920 = await lookupAll(files, 1920, doFetch);
  const photos = [];
  const skipped = [];
  const byFile = new Map();
  for (const [role, candidates] of Object.entries(wanted)) {
    for (const f of candidates) {
      let p;
      if (byFile.has(f)) p = byFile.get(f);
      else {
        const r = entryFor(f, w960.get(f), w1920.get(f));
        if (r.skip) { skipped.push({ file: f, reason: r.skip }); p = null; } else {
          p = r.photo; p.subject = META[role]?.[0] || ''; p.focus = META[role]?.[1] || '50% 50%'; photos.push(p);
        }
        byFile.set(f, p);
      }
      if (p) p.roles.push(role);
    }
  }
  return { photos, skipped };
}

async function main() {
  try {
    const { photos, skipped } = await buildPhotos({});
    for (const s of skipped) console.log(`  ✗ ${s.file} — ${s.reason}`);
    if (!photos.length) { console.log('📷 Aucune photo libre vérifiée : photos.json inchangé (le site garde ses fonds dégradés).'); return; }
    const covered = new Set(photos.flatMap((p) => p.roles));
    const missing = Object.keys(WANTED).filter((r) => !covered.has(r));
    fs.writeFileSync(OUT, `${JSON.stringify({ photos, generatedAt: new Date().toISOString() }, null, 2)}\n`);
    console.log(`📷 ${photos.length} photo(s) libre(s) vérifiée(s) → web/public/photos.json${missing.length ? ` · rôles sans photo : ${missing.join(', ')}` : ''}`);
  } catch (e) {
    console.log(`📷 Photos ignorées : ${e?.message || e}. photos.json inchangé.`);
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) await main();
