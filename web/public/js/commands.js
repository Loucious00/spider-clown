// Page « Commandes » : la liste vient du vrai registre du bot (/api/commands). Rendu paresseux pour rester fluide sur téléphone.
import { $, api, el, mountPhotos } from './site.js';

const norm = (s) => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
const list = $('#list');
const q = $('#q');
const chips = $('#chips');
const count = $('#count');
const intro = $('#intro');
let data = null;
let active = 'all';
let deep = null;

function card(c) {
  return el('article', { class: 'cmd', id: `cmd-${c.name}` },
    el('h3', { class: 'cmd__name' }, `.${c.name}`),
    c.aliases.length ? el('p', { class: 'cmd__alias' }, `Alias : ${c.aliases.map((a) => `.${a}`).join('  ')}`) : null,
    el('p', { class: 'cmd__desc' }, c.desc || '—'),
    el('p', { class: 'cmd__usage' }, el('span', {}, 'Utilisation'), el('code', {}, c.usage)),
    el('div', {}, el('span', { class: `badge perm-${c.permission}` }, c.permissionLabel), c.groupOnly ? el('span', { class: 'badge' }, 'Groupe uniquement') : null));
}

function chunk(body, items, all) {
  let i = 0;
  const step = () => {
    const frag = document.createDocumentFragment();
    for (const c of items.slice(i, i + (all ? items.length : 30))) frag.append(card(c));
    body.append(frag);
    i += all ? items.length : 30;
    if (i < items.length) requestAnimationFrame(step);
  };
  step();
}

function render() {
  const term = norm(q.value.trim());
  const searching = term.length >= 2;
  list.replaceChildren();
  let shown = 0;
  for (const g of data.groups) {
    if (active !== 'all' && g.id !== active) continue;
    const sec = el('section', { class: 'cmd-group', id: `g-${g.id}` }, el('h2', {}, `${g.emoji} ${g.label}`));
    let n = 0;
    for (const cat of g.categories) {
      const items = searching ? cat.commands.filter((c) => c.hay.includes(term)) : cat.commands;
      if (!items.length) continue;
      n += items.length;
      const det = el('details', { class: 'cat glass', id: `cat-${cat.id}` },
        el('summary', {}, el('span', { 'aria-hidden': 'true' }, cat.emoji), el('span', {}, cat.name), el('span', { class: 'cat__count' }, String(items.length))),
        cat.slogan ? el('p', { class: 'cat__slogan' }, cat.slogan) : null);
      const body = el('div', { class: 'cmd-grid' });
      det.append(body);
      let filled = false;
      const fill = (all = false) => { if (filled) return; filled = true; chunk(body, items, all); };
      det.addEventListener('toggle', () => { if (det.open) fill(); });
      if (searching || (deep && deep.cat === cat.id)) { det.open = true; fill(!!deep && deep.cat === cat.id); }
      sec.append(det);
    }
    if (n) { list.append(sec); shown += n; }
  }
  count.textContent = searching ? `${shown} résultat${shown > 1 ? 's' : ''} pour « ${q.value.trim()} »` : `${data.total} commandes · ouvre une catégorie pour les voir`;
  if (!shown) list.append(el('div', { class: 'empty' }, el('p', {}, 'Aucune commande ne correspond. Essaie un autre mot : le clown est susceptible.')));
  if (deep) {
    const n = document.getElementById(`cmd-${deep.name}`);
    if (n) { n.scrollIntoView({ block: 'center' }); n.classList.add('cmd--hit'); }
    deep = null;
  }
}

function buildChips() {
  const mk = (id, label) => el('button', { class: 'chip', type: 'button', 'aria-pressed': String(id === active), 'data-id': id, onclick: () => { active = id; for (const b of chips.children) b.setAttribute('aria-pressed', String(b.dataset.id === id)); render(); } }, label);
  chips.replaceChildren(mk('all', 'Tout'), ...data.groups.map((g) => mk(g.id, `${g.emoji} ${g.label}`)));
}

function deepLink() {
  const name = decodeURIComponent(location.hash.slice(1)).toLowerCase();
  if (!name) return;
  for (const g of data.groups) for (const c of g.categories) for (const m of c.commands) if (m.name === name || m.aliases.includes(name)) deep = { cat: c.id, name: m.name };
}

async function load(tries = 0) {
  try { data = await api('/api/commands'); } catch (e) {
    if (e.status === 503 && tries < 10) { setTimeout(() => load(tries + 1), 2000); return; }
    intro.textContent = e.message;
    return;
  }
  for (const g of data.groups) for (const c of g.categories) for (const m of c.commands) m.hay = norm(`${m.name} ${m.aliases.join(' ')} ${m.desc}`);
  intro.textContent = `${data.total} commandes réellement disponibles dans le bot, classées par catégorie, avec leurs permissions et leur syntaxe.`;
  buildChips(); deepLink(); render();
}

let t = null;
q.addEventListener('input', () => { clearTimeout(t); t = setTimeout(() => data && render(), 160); });
addEventListener('hashchange', () => { if (data) { deepLink(); render(); } });
mountPhotos();
load();
