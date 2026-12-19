// Outils partagés par toutes les pages : API, DOM, notifications, dialogues, photos, animations.
export const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
export const $ = (s, r = document) => r.querySelector(s);
export const $$ = (s, r = document) => [...r.querySelectorAll(s)];
document.documentElement.classList.add('js');

// Création de DOM sûre : tout le texte passe par textContent (jamais innerHTML)
export function el(tag, props = {}, ...kids) {
  const n = document.createElement(tag);
  for (const [k, v] of Object.entries(props || {})) {
    if (v == null || v === false || k === 'style') continue;
    if (k === 'class') n.className = v;
    else if (k.startsWith('on') && typeof v === 'function') n.addEventListener(k.slice(2), v);
    else n.setAttribute(k, v === true ? '' : String(v));
  }
  for (const c of kids.flat()) if (c != null && c !== false) n.append(c.nodeType ? c : document.createTextNode(String(c)));
  return n;
}

export async function api(path, { method = 'GET', body } = {}) {
  let r;
  try {
    r = await fetch(path, { method, credentials: 'same-origin', headers: method === 'POST' ? { 'Content-Type': 'application/json' } : {}, body: method === 'POST' ? JSON.stringify(body || {}) : undefined });
  } catch {
    const e = new Error('Le serveur ne répond pas. Réessaie dans un instant.'); e.status = 0; throw e;
  }
  let data = null;
  try { data = await r.json(); } catch {}
  if (!r.ok || !data || data.ok === false) {
    const e = new Error(data?.message || 'Le serveur a répondu de travers. Réessaie dans un instant.');
    e.status = r.status; e.data = data; throw e;
  }
  return data;
}

export function fmtDur(sec) {
  if (sec == null || Number.isNaN(sec)) return '—';
  sec = Math.max(0, Math.floor(sec));
  const d = Math.floor(sec / 86400), h = Math.floor((sec % 86400) / 3600), m = Math.floor((sec % 3600) / 60);
  if (d) return `${d} j ${h} h`;
  if (h) return `${h} h ${String(m).padStart(2, '0')} min`;
  if (m) return `${m} min ${String(sec % 60).padStart(2, '0')} s`;
  return `${sec} s`;
}
export function fmtAgo(ts) {
  if (!ts) return 'Aucune pour le moment';
  const s = Math.max(0, Math.floor((Date.now() - ts) / 1000));
  return s < 10 ? 'À l’instant' : `Il y a ${fmtDur(s)}`;
}

export function toast(message, kind = 'info', ms = 4500) {
  let box = $('.toasts');
  if (!box) { box = el('div', { class: 'toasts', role: 'status', 'aria-live': 'polite' }); document.body.append(box); }
  const t = el('div', { class: `toast toast--${kind}` }, message);
  box.append(t);
  requestAnimationFrame(() => t.classList.add('show'));
  setTimeout(() => { t.classList.remove('show'); setTimeout(() => t.remove(), 400); }, ms);
}

export function confirmDialog({ title, text, ok = 'Confirmer', cancel = 'Annuler', danger = false }) {
  return new Promise((resolve) => {
    const prev = document.activeElement;
    const close = (v) => { overlay.remove(); document.removeEventListener('keydown', onKey); prev?.focus?.(); resolve(v); };
    const btnNo = el('button', { class: 'btn', type: 'button', onclick: () => close(false) }, cancel);
    const btnOk = el('button', { class: `btn ${danger ? 'btn--danger' : 'btn--primary'}`, type: 'button', onclick: () => close(true) }, ok);
    const onKey = (e) => {
      if (e.key === 'Escape') close(false);
      if (e.key === 'Tab') { e.preventDefault(); (document.activeElement === btnNo ? btnOk : btnNo).focus(); }
    };
    const overlay = el('div', { class: 'modal', onclick: (e) => { if (e.target === overlay) close(false); } },
      el('div', { class: 'modal__box glass', role: 'dialog', 'aria-modal': 'true', 'aria-labelledby': 'modal-title' },
        el('h3', { id: 'modal-title' }, title), el('p', {}, text), el('div', { class: 'modal__actions' }, btnNo, btnOk)));
    document.body.append(overlay);
    document.addEventListener('keydown', onKey);
    btnNo.focus();
  });
}

// ---------- Photographies (fichier /photos.json) ----------
let photosPromise;
export function loadPhotos() {
  photosPromise ||= fetch('/photos.json', { credentials: 'same-origin' }).then((r) => (r.ok ? r.json() : { photos: [] })).catch(() => ({ photos: [] }));
  return photosPromise;
}
// Chaque conteneur [data-photo="role1,role2"] reçoit la première photo disponible ; si elle ne charge pas, le dégradé CSS reste.
export async function mountPhotos(root = document) {
  const data = await loadPhotos();
  const list = (Array.isArray(data.photos) ? data.photos : []).filter((p) => p && p.src960 && !p.placeholder);
  const used = new Map();
  for (const box of $$('[data-photo]', root)) {
    const p = box.dataset.photo.split(',').map((r) => list.find((x) => (x.roles || []).includes(r.trim()))).find(Boolean);
    if (!p) continue;
    const img = el('img', { alt: '', decoding: 'async', sizes: '(max-width: 800px) 320px, 100vw', src: p.src960, srcset: `${p.src960} 960w${p.src1920 ? `, ${p.src1920} 1920w` : ''}` });
    if (box.hasAttribute('data-eager')) img.setAttribute('fetchpriority', 'high'); else img.loading = 'lazy';
    img.style.objectPosition = p.focus || '50% 50%';
    img.addEventListener('load', () => img.classList.add('ready'));
    img.addEventListener('error', () => img.remove());
    box.prepend(img);
    used.set(p.id, p);
  }
  return [...used.values()];
}

// ---------- Navigation, pied de page ----------
const NAV = [['Accueil', '/'], ['Connexion', '/#connexion'], ['Fonctionnalités', '/#fonctionnalites'], ['Commandes', '/commandes'], ['À propos', '/#apropos']];
function chrome() {
  const nav = $('#nav');
  if (nav) {
    const burger = el('button', { class: 'burger', type: 'button', 'aria-label': 'Ouvrir le menu', 'aria-expanded': 'false', 'aria-controls': 'links' }, el('span'));
    const links = el('nav', { class: 'links', id: 'links', 'aria-label': 'Navigation principale' },
      NAV.map(([t, h]) => el('a', { href: h, 'aria-current': h === location.pathname ? 'page' : null }, t)),
      el('a', { class: 'owner-badge', href: '/#owner' }, 'OWNER : YOANN'));
    nav.append(el('a', { class: 'brand', href: '/', 'aria-label': 'SPIDER THE CLOWN — accueil' }, el('img', { src: '/img/logo.svg', alt: '', width: 34, height: 34 }), 'SPIDER'), burger, links);
    burger.addEventListener('click', () => { const open = nav.classList.toggle('nav--open'); burger.setAttribute('aria-expanded', String(open)); });
    links.addEventListener('click', (e) => { if (e.target.closest('a')) { nav.classList.remove('nav--open'); burger.setAttribute('aria-expanded', 'false'); } });
    const onScroll = () => nav.classList.toggle('nav--solid', scrollY > 40);
    addEventListener('scroll', onScroll, { passive: true }); onScroll();
  }
  const f = $('#footer');
  if (f) {
    f.append(
      el('b', {}, 'SPIDER THE CLOWN © 2026'),
      el('div', {}, 'Created & Owned by YOANN.'),
      el('div', {}, 'Official Website.'),
      el('div', { class: 'links2' }, el('a', { href: '/#connexion' }, 'Connexion'), el('a', { href: '/commandes' }, 'Commandes'), el('a', { href: '/dashboard' }, 'Mon tableau de bord'), el('a', { href: '/admin' }, 'Accès propriétaire')),
      el('b', {}, '« THE LEGEND IS ONLINE. 🤡 »'));
  }
  document.body.append(el('img', { class: 'cobweb cobweb--tl', src: '/img/web.svg', alt: '', 'aria-hidden': 'true' }), el('img', { class: 'cobweb cobweb--tr', src: '/img/web.svg', alt: '', 'aria-hidden': 'true' }));
}

// ---------- Apparition au défilement, parallaxe, particules, transitions ----------
let revealIO = null;
export function reveal(root = document) {
  const items = $$('.reveal:not(.in):not([data-ro])', root);
  items.forEach((n) => n.setAttribute('data-ro', ''));
  if (!('IntersectionObserver' in window)) { items.forEach((n) => n.classList.add('in')); return; }
  revealIO ||= new IntersectionObserver((es) => es.forEach((e) => { if (e.isIntersecting) { e.target.classList.add('in'); revealIO.unobserve(e.target); } }), { threshold: 0.12 });
  items.forEach((n) => revealIO.observe(n));
}
function parallax() {
  if (reduce) return;
  let busy = false;
  const run = () => {
    busy = false;
    const vh = innerHeight;
    for (const img of $$('.bg img.ready')) {
      const r = img.parentElement.getBoundingClientRect();
      if (r.bottom < -120 || r.top > vh + 120) continue;
      const max = r.height * 0.05;
      const off = Math.max(-max, Math.min(max, (r.top + r.height / 2 - vh / 2) * -0.08));
      img.style.transform = `translate3d(0,${off.toFixed(1)}px,0)`;
    }
  };
  addEventListener('scroll', () => { if (!busy) { busy = true; requestAnimationFrame(run); } }, { passive: true });
  setTimeout(run, 600);
}
function particles() {
  if (reduce) return;
  const cv = el('canvas', { class: 'particles', 'aria-hidden': 'true' });
  document.body.append(cv);
  const ctx = cv.getContext('2d');
  const n = innerWidth < 720 ? 16 : 36;
  let w = 0, h = 0;
  const fit = () => { w = cv.width = innerWidth; h = cv.height = innerHeight; };
  fit(); addEventListener('resize', fit);
  const ps = Array.from({ length: n }, () => ({ x: Math.random() * w, y: Math.random() * h, r: 0.6 + Math.random() * 1.8, v: 0.1 + Math.random() * 0.35, ph: Math.random() * 6.28 }));
  let raf = 0;
  const draw = (t) => {
    ctx.clearRect(0, 0, w, h);
    for (const p of ps) {
      p.y -= p.v; if (p.y < -5) { p.y = h + 5; p.x = Math.random() * w; }
      const x = p.x + Math.sin(t / 1800 + p.ph) * 14;
      ctx.beginPath(); ctx.arc(x, p.y, p.r, 0, 6.283);
      ctx.fillStyle = `rgba(190,150,255,${0.25 + 0.4 * Math.abs(Math.sin(t / 2400 + p.ph))})`;
      ctx.shadowColor = '#8B35FF'; ctx.shadowBlur = 8; ctx.fill();
    }
    raf = requestAnimationFrame(draw);
  };
  raf = requestAnimationFrame(draw);
  document.addEventListener('visibilitychange', () => { cancelAnimationFrame(raf); if (!document.hidden) raf = requestAnimationFrame(draw); });
}
function transitions() {
  document.addEventListener('click', (e) => {
    const a = e.target.closest?.('a[href]');
    if (!a || e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || a.target || a.hasAttribute('download')) return;
    const u = new URL(a.href, location.href);
    if (u.origin !== location.origin || (u.pathname === location.pathname && u.search === location.search)) return;
    e.preventDefault();
    document.body.classList.add('leaving');
    setTimeout(() => { location.href = u.href; }, 220);
  });
  addEventListener('pageshow', () => document.body.classList.remove('leaving'));
}

chrome();
reveal();
parallax();
particles();
transitions();
