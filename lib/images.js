// ============================================================
//  Recherche d'images publiques par nom (pas de clé requise)
//  Source principale : Openverse (agrège des images sous licence libre)
//  Repli : Wikimedia Commons
// ============================================================
import { fetchJson, fetchBuffer } from './net.js';
import { imageUrl, once } from './ai.js';

// Renvoie une LISTE de candidats {url, credit, source} pour varier les résultats d'un appel à l'autre.
export async function searchImages(query, { limit = 24 } = {}) {
  const q = String(query || '').trim();
  if (!q) return [];
  const results = [];
  try {
    const j = await fetchJson(`https://api.openverse.org/v1/images/?q=${encodeURIComponent(q)}&page_size=${limit}&mature=false`, { timeout: 15000 });
    for (const r of j.results || []) if (r.url) results.push({ url: r.url, credit: r.creator ? `${r.creator} · Openverse` : 'Openverse', source: r.foreign_landing_url || '' });
  } catch {}
  if (results.length < 4) {
    try {
      const j = await fetchJson(`https://commons.wikimedia.org/w/api.php?action=query&format=json&generator=search&gsrnamespace=6&gsrlimit=${limit}&gsrsearch=${encodeURIComponent(q + ' filetype:bitmap')}&prop=imageinfo&iiprop=url|mime&iiurlwidth=1200&origin=*`, { timeout: 15000 });
      for (const p of Object.values(j.query?.pages || {})) {
        const info = p.imageinfo?.[0];
        if (info && /^image\/(jpeg|png)$/.test(info.mime || '')) results.push({ url: info.thumburl || info.url, credit: `${p.title.replace(/^File:/, '')} · Wikimedia Commons`, source: info.descriptionurl || '' });
      }
    } catch {}
  }
  return results;
}

// Une image au hasard parmi les résultats (en évitant de répéter `avoidUrl` si possible)
export async function randomImage(query, { limit = 24, avoidUrl = '' } = {}) {
  const list = await searchImages(query, { limit });
  if (!list.length) return null;
  if (list.length === 1 || !avoidUrl) return list[Math.floor(Math.random() * list.length)];
  const alt = list.filter((x) => x.url !== avoidUrl);
  return alt.length ? alt[Math.floor(Math.random() * alt.length)] : list[0];
}

// ============================================================
//  Image de personnage pour l'illustration du menu (.menuasset)
//  Priorité : une vraie photo publiée volontairement sous licence libre
//  (Openverse, Wikimedia Commons — mêmes sources que .photo). Si rien n'existe
//  pour ce nom (personnage de fiction, par exemple), on illustre à la place.
// ============================================================
export async function characterImage(name) {
  const real = await randomImage(name, { limit: 24 });
  if (real) return fetchBuffer(real.url, { maxMB: 10, timeout: 30000 });
  return null;
}

// Secours uniquement : illustration dessinée (anime/comic), jamais photo-réaliste,
// utilisée quand aucune vraie photo sous licence libre n'existe pour ce nom.
export async function generateCharacterPortrait(name) {
  let subject = name;
  try {
    subject = await once(
      'Décris ce personnage ou cette personne en un prompt d’image anglais pour un portrait dessiné (visage, tenue, ambiance), 20 mots maximum, sans guillemets, sans mentionner de style photo-réaliste :',
      name,
    );
  } catch {}
  const prompt = `anime and comic book style character portrait, detailed illustration, dynamic pose, dramatic lighting, not photorealistic, ${subject}`;
  const url = imageUrl(prompt, { width: 900, height: 1200 });
  return fetchBuffer(url, { maxMB: 10, timeout: 40000 });
}
