import dns from 'node:dns/promises';
import net from 'node:net';

const UA = 'Mozilla/5.0 (compatible; SpiderLeClown/6.0)';

export async function fetchJson(url, opts = {}) {
  const r = await fetch(url, { signal: AbortSignal.timeout(opts.timeout || 20000), headers: { 'user-agent': UA, accept: 'application/json', ...(opts.headers || {}) }, ...opts, });
  if (!r.ok) throw new Error('HTTP ' + r.status);
  return r.json();
}
export async function fetchText(url, opts = {}) {
  const r = await fetch(url, { signal: AbortSignal.timeout(opts.timeout || 20000), headers: { 'user-agent': UA, ...(opts.headers || {}) }, ...opts });
  if (!r.ok) throw new Error('HTTP ' + r.status);
  return r.text();
}
export async function fetchBuffer(url, { maxMB = 50, timeout = 60000, headers = {} } = {}) {
  const r = await fetch(url, { signal: AbortSignal.timeout(timeout), headers: { 'user-agent': UA, ...headers }, redirect: 'follow' });
  if (!r.ok) throw new Error('HTTP ' + r.status);
  const len = Number(r.headers.get('content-length') || 0);
  if (len && len > maxMB * 1048576) throw new Error(`Fichier trop gros (${(len / 1048576).toFixed(1)} Mo, limite ${maxMB} Mo)`);
  const buf = Buffer.from(await r.arrayBuffer());
  if (buf.length > maxMB * 1048576) throw new Error(`Fichier trop gros (limite ${maxMB} Mo)`);
  return { buffer: buf, mime: (r.headers.get('content-type') || '').split(';')[0], url: r.url };
}

// ---- Sécurité : on ne laisse pas le bot interroger le réseau local ----
export function isPrivateIp(ip) {
  if (net.isIPv4(ip)) {
    const [a, b] = ip.split('.').map(Number);
    return a === 10 || a === 127 || a === 0 || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 100 && b >= 64 && b <= 127);
  }
  if (net.isIPv6(ip)) { const l = ip.toLowerCase(); return l === '::1' || l === '::' || l.startsWith('fc') || l.startsWith('fd') || l.startsWith('fe80') || l.startsWith('::ffff:127.') || l.startsWith('::ffff:10.') || l.startsWith('::ffff:192.168.'); }
  return true;
}

export async function assertPublicUrl(raw) {
  let u;
  try { u = new URL(raw); } catch { throw new Error('Lien invalide'); }
  if (!['http:', 'https:'].includes(u.protocol)) throw new Error('Seuls les liens http(s) sont acceptés');
  const host = u.hostname.replace(/^\[|\]$/g, '');
  if (/^(localhost|.*\.local|.*\.internal)$/i.test(host)) throw new Error('Adresse locale refusée');
  if (net.isIP(host)) { if (isPrivateIp(host)) throw new Error('Adresse locale refusée'); return u; }
  const addrs = await dns.lookup(host, { all: true }).catch(() => { throw new Error('Domaine introuvable'); });
  if (!addrs.length || addrs.some((a) => isPrivateIp(a.address))) throw new Error('Adresse locale refusée');
  return u;
}

export const URL_RE = /https?:\/\/[^\s<>"']+/i;
export const findUrl = (s) => (String(s || '').match(URL_RE) || [])[0] || '';
