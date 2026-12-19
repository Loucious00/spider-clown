// Relais : le téléphone (Termux) télécharge avec son IP de particulier
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import config from '../config.js';

const DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'spider-relay-'));
const jobs = new Map();
const queue = [];
let poller = null;
let lastSeen = 0;

const json = (res, code, obj) => { res.writeHead(code, { 'content-type': 'application/json' }); res.end(JSON.stringify(obj)); };

function authorized(req) {
  const t = process.env.RELAY_TOKEN || '';
  if (t.length < 16) return false;
  const h = String(req.headers.authorization || '').replace(/^Bearer\s+/i, '');
  const a = Buffer.from(h), b = Buffer.from(t);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

function readJson(req) {
  return new Promise((resolve, reject) => {
    let s = '';
    req.on('data', (d) => { s += d; if (s.length > 10000) { reject(new Error('trop gros')); req.destroy(); } });
    req.on('end', () => { try { resolve(JSON.parse(s || '{}')); } catch (e) { reject(e); } });
    req.on('error', reject);
  });
}

function drop(id) {
  const j = jobs.get(id);
  if (!j) return;
  if (j.file) fs.rm(j.file, { force: true }, () => {});
  jobs.delete(id);
  const i = queue.indexOf(id);
  if (i >= 0) queue.splice(i, 1);
}

function dispatch() {
  if (!poller || !queue.length) return;
  const id = queue.shift();
  const j = jobs.get(id);
  if (!j) return dispatch();
  clearTimeout(poller.timer);
  const { res } = poller;
  poller = null;
  j.state = 'running';
  json(res, 200, { id, target: j.target, kind: j.kind, height: j.height });
}

setInterval(() => { const now = Date.now(); for (const [id, j] of jobs) if (now - j.t > 600000) drop(id); }, 60000).unref();

export async function handleRelay(req, res) {
  const url = new URL(req.url, 'http://x');
  if (!url.pathname.startsWith('/relay/')) return false;
  if (!authorized(req)) { json(res, 401, { error: 'non autorisé' }); return true; }
  const p = url.pathname.slice(7).split('/');
  try {
    if (req.method === 'GET' && p[0] === 'next') {
      lastSeen = Date.now();
      if (poller) { clearTimeout(poller.timer); poller.res.writeHead(204); poller.res.end(); poller = null; }
      const timer = setTimeout(() => { if (poller && poller.res === res) poller = null; res.writeHead(204); res.end(); }, 25000);
      poller = { res, timer };
      req.on('close', () => { if (poller && poller.res === res) { clearTimeout(timer); poller = null; } });
      dispatch();
      return true;
    }
    if (req.method === 'POST' && p[0] === 'submit') {
      if (Date.now() - lastSeen > 40000) { json(res, 503, { error: 'Le relais est hors ligne (téléphone éteint ou script arrêté)' }); return true; }
      const b = await readJson(req);
      const target = String(b.target || '').slice(0, 500);
      const kind = b.kind === 'audio' ? 'audio' : 'video';
      const height = Math.min(Math.max(Number(b.height) || 720, 144), 1080);
      if (!target) { json(res, 400, { error: 'cible vide' }); return true; }
      const id = crypto.randomBytes(8).toString('hex');
      jobs.set(id, { id, target, kind, height, state: 'queued', t: Date.now() });
      queue.push(id);
      dispatch();
      json(res, 200, { id });
      return true;
    }
    if (req.method === 'GET' && p[0] === 'status') {
      const j = jobs.get(p[1]);
      if (!j) { json(res, 404, { error: 'inconnu' }); return true; }
      json(res, 200, { state: j.state, error: j.error, title: j.title, ext: j.ext, size: j.size });
      return true;
    }
    if (req.method === 'GET' && p[0] === 'file') {
      const j = jobs.get(p[1]);
      if (!j || j.state !== 'done') { json(res, 404, { error: 'pas prêt' }); return true; }
      res.writeHead(200, { 'content-type': 'application/octet-stream', 'content-length': j.size });
      fs.createReadStream(j.file).pipe(res);
      res.on('close', () => drop(j.id));
      return true;
    }
    if (req.method === 'PUT' && p[0] === 'upload') {
      const j = jobs.get(p[1]);
      if (!j || j.state !== 'running') { json(res, 404, { error: 'inconnu' }); return true; }
      const file = path.join(DIR, j.id + '.bin');
      const max = config.maxDownloadMB * 1048576;
      let size = 0;
      const out = fs.createWriteStream(file);
      try {
        await new Promise((resolve, reject) => {
          req.on('data', (d) => { size += d.length; if (size > max) { reject(new Error('Fichier trop lourd')); req.unpipe(out); out.destroy(); } });
          req.on('error', reject);
          out.on('error', reject);
          out.on('finish', resolve);
          req.pipe(out);
        });
      } catch (e) {
        j.state = 'error'; j.error = e.message; fs.rm(file, { force: true }, () => {});
        json(res, 413, { error: e.message });
        return true;
      }
      j.file = file; j.size = size; j.state = 'done';
      try { j.title = decodeURIComponent(String(req.headers['x-title'] || 'media')).slice(0, 200); } catch { j.title = 'media'; }
      j.ext = String(req.headers['x-ext'] || 'bin').replace(/[^a-z0-9]/gi, '').slice(0, 5) || 'bin';
      json(res, 200, { ok: true });
      return true;
    }
    if (req.method === 'POST' && p[0] === 'fail') {
      const j = jobs.get(p[1]);
      const b = await readJson(req);
      if (j) { j.state = 'error'; j.error = String(b.error || 'échec').slice(0, 200); }
      json(res, 200, { ok: true });
      return true;
    }
    json(res, 404, { error: 'route inconnue' });
  } catch (e) { json(res, 400, { error: String(e.message).slice(0, 200) }); }
  return true;
}
