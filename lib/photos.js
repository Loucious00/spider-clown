// Photos Pinterest (secours Bing) : jamais deux fois la même
const UA = { 'user-agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/131 Safari/537.36' };
const get = (url, headers = {}) => fetch(url, { headers: { ...UA, ...headers }, signal: AbortSignal.timeout(15000) });

async function pinterest(q, bm) {
  const options = { query: q, scope: 'pins', ...(bm ? { bookmarks: [bm] } : {}) };
  const data = encodeURIComponent(JSON.stringify({ options, context: {} }));
  const src = encodeURIComponent(`/search/pins/?q=${encodeURIComponent(q)}`);
  const r = await get(`https://www.pinterest.com/resource/BaseSearchResource/get/?source_url=${src}&data=${data}`, { 'x-requested-with': 'XMLHttpRequest', 'x-pinterest-pws-handler': 'www/search/[scope].js', accept: 'application/json' });
  const j = (await r.json()).resource_response;
  return { urls: j.data.results.map((x) => x.images?.orig?.url).filter(Boolean), bm: j.bookmark && j.bookmark !== '-end-' ? j.bookmark : null };
}
async function bing(q, first) { // secours si Pinterest bloque
  const h = await (await get(`https://www.bing.com/images/search?adlt=strict&first=${first}&q=${encodeURIComponent(q + ' pinterest')}`)).text();
  const all = [...h.matchAll(/murl&quot;:&quot;(https?:.+?)&quot;/g)].map((m) => m[1]);
  return [...all.filter((u) => !u.includes('pinimg')), ...all.filter((u) => u.includes('pinimg'))].reverse();
}
async function charger(q, st) {
  if (st.bm !== null) {
    try { const p = await pinterest(q, st.bm); st.bm = p.bm; if (p.urls.length) return p.urls; } catch { /* secours */ }
  }
  const urls = await bing(q, st.first); st.first += 35; return urls;
}
async function photo(url) {
  try {
    const r = await get(url);
    if (!r.ok || !/^image\/(jpe?g|png|webp)/.test(r.headers.get('content-type') || '')) return null;
    const b = Buffer.from(await r.arrayBuffer());
    return b.length < 8e6 ? b : null;
  } catch { return null; }
}

const pages = new Map();
export async function nouvellePhoto(q, db) {
  const all = (db.data.global.vus ||= {}), key = q.toLowerCase(), vus = (all[key] ||= []);
  if (Object.keys(all).length > 100) delete all[Object.keys(all)[0]];
  const st = pages.get(key) || { pool: [], bm: '', first: 1 }; pages.set(key, st);
  for (let essais = 0, charges = 0; essais < 8;) {
    if (!st.pool.length) {
      if (charges++ === 3) break;
      st.pool = (await charger(q, st).catch(() => [])).filter((u) => !vus.includes(u)).reverse();
      continue;
    }
    const url = st.pool.pop(); essais++;
    if (vus.includes(url)) continue;
    const image = await photo(url);
    if (!image) continue;
    vus.push(url); if (vus.length > 300) vus.splice(0, 100); db.save();
    return image;
  }
  all[key] = []; pages.delete(key); db.save();
  return null;
}
