// Page d'accueil : statut du bot, fonctionnalités, connexion par code de jumelage ou QR code (vrais codes fournis par le serveur).
import { $, $$, api, el, fmtDur, mountPhotos, reveal, toast } from './site.js';

const COUNTRIES = [
  ['Togo', '228', '🇹🇬'], ['Bénin', '229', '🇧🇯'], ['Côte d’Ivoire', '225', '🇨🇮'], ['Burkina Faso', '226', '🇧🇫'], ['Mali', '223', '🇲🇱'], ['Sénégal', '221', '🇸🇳'],
  ['Niger', '227', '🇳🇪'], ['Guinée', '224', '🇬🇳'], ['Ghana', '233', '🇬🇭'], ['Nigeria', '234', '🇳🇬'], ['Cameroun', '237', '🇨🇲'], ['Gabon', '241', '🇬🇦'],
  ['Congo', '242', '🇨🇬'], ['RD Congo', '243', '🇨🇩'], ['Tchad', '235', '🇹🇩'], ['Centrafrique', '236', '🇨🇫'], ['Mauritanie', '222', '🇲🇷'], ['Maroc', '212', '🇲🇦'],
  ['Algérie', '213', '🇩🇿'], ['Tunisie', '216', '🇹🇳'], ['Égypte', '20', '🇪🇬'], ['Madagascar', '261', '🇲🇬'], ['Maurice', '230', '🇲🇺'], ['Comores', '269', '🇰🇲'],
  ['Djibouti', '253', '🇩🇯'], ['Burundi', '257', '🇧🇮'], ['Rwanda', '250', '🇷🇼'], ['Kenya', '254', '🇰🇪'], ['Tanzanie', '255', '🇹🇿'], ['Éthiopie', '251', '🇪🇹'],
  ['Afrique du Sud', '27', '🇿🇦'], ['Angola', '244', '🇦🇴'], ['Haïti', '509', '🇭🇹'], ['France', '33', '🇫🇷'], ['Belgique', '32', '🇧🇪'], ['Suisse', '41', '🇨🇭'],
  ['Luxembourg', '352', '🇱🇺'], ['Canada / États-Unis', '1', '🇨🇦'], ['Royaume-Uni', '44', '🇬🇧'], ['Allemagne', '49', '🇩🇪'], ['Espagne', '34', '🇪🇸'], ['Italie', '39', '🇮🇹'],
  ['Portugal', '351', '🇵🇹'], ['Pays-Bas', '31', '🇳🇱'], ['Irlande', '353', '🇮🇪'], ['Brésil', '55', '🇧🇷'], ['Mexique', '52', '🇲🇽'], ['Turquie', '90', '🇹🇷'],
  ['Liban', '961', '🇱🇧'], ['Émirats arabes unis', '971', '🇦🇪'], ['Arabie saoudite', '966', '🇸🇦'], ['Inde', '91', '🇮🇳'], ['Chine', '86', '🇨🇳'], ['Japon', '81', '🇯🇵'], ['Australie', '61', '🇦🇺'],
];

const FEATURES = [
  ['🧠', 'Le Cerveau du Clown', 'IA : discussion, images, vision, résumés. Il répond comme un vrai pote (un peu toxique).'],
  ['🪝', 'Le Grappin', 'Télécharge vidéos, sons et fichiers depuis un lien. Avec .play, Spider envoie une carte d’infos puis le son.'],
  ['🎲', 'Chapiteau des Jeux', 'Loup-Garou, Uno, Yams, Puissance 4, WCG, Mot Chrono… des dizaines de jeux à lancer dans un groupe.'],
  ['🎭', 'Atelier des Masques', 'Stickers (même sonores), vol de packs, signature owner.'],
  ['🎌', 'Dojo Otaku', 'Infos anime, où regarder, trailers, openings.'],
  ['🛡️', 'Sens d’Araignée', 'Anti-lien, anti vue unique, anti suppression : rien ne lui échappe dans tes groupes.'],
  ['📡', 'La Toile & les Statuts', 'Gérer un groupe sans lever le petit doigt, statuts de groupe, couleurs, programmation.'],
  ['📓', 'Carnet & Planificateur', 'Notes, tâches, rappels, absences et messages planifiés.'],
  ['🗣️', 'Humeurs & Nouchi', 'Spider change d’humeur et sait parler nouchi. Il a du caractère, et il l’assume.'],
  ['🧰', 'Boîte à Gadgets', 'Polices, encodages, mots de passe, outils texte, météo, wiki, traduction.'],
];

const form = $('#connect-form');
const formWrap = $('#form-wrap');
const live = $('#live');
const select = $('#cc');
const phone = $('#phone');
const consent = $('#consent');
const access = $('#access');
const submitBtn = $('#submit');
const PENDING = ['starting', 'code', 'qr'];
let tab = 'pairing';
let current = null;
let timer = null;
let lastKey = '';
let refs = {};
let skew = 0;
let prevState = 'none';
let lastNumber = '';
let full = false;
let lastErr = 0;

for (const [name, cc, flag] of COUNTRIES) select.append(el('option', { value: cc, selected: name === 'Togo' }, `${flag} ${name} (+${cc})`));
$('#features').append(...FEATURES.map(([i, t, d]) => el('article', { class: 'glass card reveal' }, el('span', { class: 'ico', 'aria-hidden': 'true' }, i), el('h3', {}, t), el('p', {}, d))));
reveal();

// ---------- Statut du bot ----------
async function status() {
  const dot = $('#status-dot');
  const txt = $('#status-text');
  try {
    const s = await api('/api/status');
    full = !!s.sessions.full;
    dot.className = `dot ${full ? 'dot--wait' : 'dot--on'}`;
    txt.textContent = full ? 'Complet pour le moment' : 'Bot en ligne';
    $$('[data-stat=commands]').forEach((n) => { n.textContent = s.commands || '—'; });
    $$('[data-stat=games]').forEach((n) => { n.textContent = s.games || '—'; });
    $('#access-row').hidden = !s.accessCodeRequired;
  } catch {
    dot.className = 'dot dot--off';
    txt.textContent = 'Statut indisponible';
  }
  submitBtn.disabled = full;
  $('#full-note').hidden = !full;
}

// ---------- Onglets ----------
function setTab(t) {
  tab = t;
  for (const b of $$('.tab')) { const on = b.dataset.tab === t; b.setAttribute('aria-selected', String(on)); b.tabIndex = on ? 0 : -1; }
  $('#panel-pairing').hidden = t !== 'pairing';
  $('#panel-qr').hidden = t !== 'qr';
  submitBtn.textContent = t === 'pairing' ? 'Générer mon code' : 'Générer le QR code';
}
for (const b of $$('.tab')) {
  b.addEventListener('click', () => setTab(b.dataset.tab));
  b.addEventListener('keydown', (e) => {
    if (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft') return;
    const other = $$('.tab').find((x) => x !== b);
    other.focus(); setTab(other.dataset.tab);
  });
}

// ---------- Envoi du formulaire ----------
form.addEventListener('submit', async (e) => {
  e.preventDefault();
  if (!consent.checked) { toast('Coche d’abord la case de consentement.', 'error'); consent.focus(); return; }
  const body = { consent: true, accessCode: access.value.trim() };
  let path = '/api/connect/qr';
  if (tab === 'pairing') {
    const national = phone.value.replace(/\D/g, '');
    if (national.length < 6) { toast('Entre ton numéro WhatsApp.', 'error'); phone.focus(); return; }
    const cc = select.value;
    // En Côte d’Ivoire le 0 fait partie du numéro ; ailleurs on retire le 0 de tête
    body.number = cc + (cc === '225' ? national : national.replace(/^0/, ''));
    lastNumber = body.number;
    path = '/api/connect/pairing';
  }
  submitBtn.disabled = true;
  try {
    await api(path, { method: 'POST', body });
    lastKey = '';
    poll();
  } catch (err) { toast(err.message, 'error'); } finally { submitBtn.disabled = full; }
});

// ---------- Suivi de la connexion ----------
function showForm() {
  clearTimeout(timer);
  current = null; lastKey = ''; prevState = 'none';
  live.hidden = true; formWrap.hidden = false;
}
async function restart() {
  try { await api('/api/connect/cancel', { method: 'POST' }); } catch {}
  showForm();
}
async function newCode() {
  if (!lastNumber) return restart();
  try {
    await api('/api/connect/cancel', { method: 'POST' });
    await api('/api/connect/pairing', { method: 'POST', body: { number: lastNumber, consent: true, accessCode: access.value.trim() } });
    lastKey = ''; poll();
  } catch (e) { toast(e.message, 'error'); showForm(); }
  return undefined;
}

function ringEl() {
  const NS = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(NS, 'svg');
  svg.setAttribute('viewBox', '0 0 44 44'); svg.setAttribute('class', 'ring'); svg.setAttribute('aria-hidden', 'true');
  const mk = (attrs) => { const c = document.createElementNS(NS, 'circle'); for (const [k, v] of Object.entries(attrs)) c.setAttribute(k, String(v)); return c; };
  const fg = mk({ cx: 22, cy: 22, r: 20, fill: 'none', stroke: '#b88aff', 'stroke-width': 4, 'stroke-linecap': 'round', 'stroke-dasharray': 125.66, 'stroke-dashoffset': 0 });
  svg.append(mk({ cx: 22, cy: 22, r: 20, fill: 'none', stroke: 'rgba(139,53,255,.25)', 'stroke-width': 4 }), fg);
  return { svg, fg };
}

function render(s) {
  const key = `${s.state}|${s.qrAt || ''}|${s.code || ''}|${s.message || ''}`;
  if (key === lastKey) return;
  lastKey = key;
  refs = {};
  const steps = (items) => el('ol', { class: 'steps-list' }, items.map((t) => el('li', {}, t)));
  const cancel = () => el('button', { class: 'btn btn--sm', type: 'button', onclick: restart }, 'Annuler');
  let nodes;
  if (s.state === 'starting') {
    nodes = [el('div', { class: 'loader', role: 'status', 'aria-label': 'Chargement' }), el('h3', {}, 'Je tisse ta toile…'), el('p', {}, 'Spider se réveille et prépare ta connexion. Quelques secondes.'), cancel()];
  } else if (s.state === 'code') {
    const chars = String(s.code || '').replace('-', '').split('');
    const box = el('div', { class: 'code', role: 'group', 'aria-label': `Code de jumelage : ${chars.join(' ')}` }, chars.flatMap((c, i) => (i === 4 ? [el('span', { class: 'sep' }, '–'), el('span', { class: 'ch' }, c)] : [el('span', { class: 'ch' }, c)])));
    refs.age = el('p', { class: 'hint' }, 'Saisis-le maintenant : il expire vite.');
    refs.again = el('button', { class: 'btn btn--sm', type: 'button', hidden: true, onclick: newCode }, 'Nouveau code');
    refs.exp = el('p', { class: 'hint' });
    nodes = [
      el('h3', {}, `Ton code de jumelage${s.numberMasked ? ` pour ${s.numberMasked}` : ''}`), box,
      el('button', { class: 'btn btn--sm', type: 'button', onclick: async () => { try { await navigator.clipboard.writeText(String(s.code || '').replace('-', '')); toast('Code copié.', 'success', 2000); } catch { toast('Copie impossible : recopie-le à la main.', 'error'); } } }, 'Copier le code'),
      steps(['Ouvre WhatsApp ▸ Appareils connectés.', 'Touche « Associer un appareil ».', 'Touche « Associer avec un numéro de téléphone à la place ».', 'Saisis le code ci-dessus.']),
      refs.age, refs.again, refs.exp, cancel(),
    ];
  } else if (s.state === 'qr') {
    const r = ringEl();
    refs.ring = r.fg;
    refs.exp = el('p', { class: 'hint' });
    nodes = [
      el('h3', {}, 'Scanne ce QR code'),
      el('div', { class: 'qrbox' }, el('img', { src: s.qr, alt: 'QR code WhatsApp à scanner', width: 280, height: 280 })), r.svg,
      steps(['Ouvre WhatsApp ▸ Appareils connectés.', 'Touche « Associer un appareil ».', 'Scanne le QR code ci-dessus (il se renouvelle tout seul).']),
      refs.exp, cancel(),
    ];
  } else if (s.state === 'linked') {
    nodes = [
      el('div', { class: 'ok-mark', 'aria-hidden': 'true' }, '✓'), el('h3', {}, 'Spider est connecté. THE LEGEND IS ONLINE. 🤡'),
      el('p', {}, `Numéro lié : ${s.numberMasked || '—'}. Dans WhatsApp, ouvre ta discussion avec toi-même (« Toi-même ») et envoie .menu.`),
      el('div', { class: 'row-btns' }, el('a', { class: 'btn btn--primary', href: '/dashboard' }, 'Ouvrir mon tableau de bord'), el('a', { class: 'btn', href: '/commandes' }, 'Voir les commandes')),
    ];
    if (PENDING.includes(prevState)) toast('Connecté ! Envoie .menu depuis WhatsApp.', 'success', 6000);
  } else {
    nodes = [el('div', { class: 'err-mark', 'aria-hidden': 'true' }, s.state === 'expired' ? '⌛' : '✕'), el('h3', {}, s.state === 'expired' ? 'Délai dépassé' : 'La connexion a échoué'), el('p', {}, s.message || 'Quelque chose s’est mal passé. Réessaie.'), el('div', { class: 'row-btns' }, el('button', { class: 'btn btn--primary', type: 'button', onclick: restart }, 'Recommencer'))];
  }
  prevState = s.state;
  live.replaceChildren(...nodes);
}

function apply(s) {
  skew = (s.now || Date.now()) - Date.now();
  current = s;
  if (s.state === 'none') { if (formWrap.hidden) showForm(); return; }
  formWrap.hidden = true; live.hidden = false;
  render(s);
}

async function poll() {
  clearTimeout(timer);
  try { apply(await api('/api/connect/status')); } catch (e) {
    if (Date.now() - lastErr > 20000) { lastErr = Date.now(); toast('Connexion au serveur instable… je réessaie.', 'error', 2500); }
  }
  if (current && PENDING.includes(current.state)) timer = setTimeout(poll, 2000);
}

setInterval(() => {
  if (!current || !PENDING.includes(current.state)) return;
  const now = Date.now() + skew;
  if (refs.exp && current.expiresAt) refs.exp.textContent = `Cette tentative expire dans ${fmtDur((current.expiresAt - now) / 1000)}.`;
  if (current.state === 'code' && refs.age) {
    const age = (now - current.codeAt) / 1000;
    refs.age.textContent = age < 75 ? `Code émis il y a ${Math.max(0, Math.round(age))} s : saisis-le maintenant, il expire vite.` : 'Ce code a sans doute expiré : demande-en un nouveau.';
    refs.again.hidden = age < 75;
  }
  if (current.state === 'qr' && refs.ring) {
    const left = Math.max(0, (current.qrTtlSec || 20) - (now - current.qrAt) / 1000);
    refs.ring.setAttribute('stroke-dashoffset', String(125.66 * (1 - left / (current.qrTtlSec || 20))));
  }
}, 1000);

// ---------- Démarrage ----------
setTab('pairing');
status();
setInterval(() => { if (!document.hidden) status(); }, 30000);
poll();
if (new URLSearchParams(location.search).get('need') === 'connect') toast('Connecte d’abord ton WhatsApp pour accéder au tableau de bord.', 'info', 6000);
mountPhotos().then((used) => {
  if (!used.length) return;
  const ul = $('#credits-list');
  for (const p of used) {
    ul.append(el('li', {}, `« ${p.title || p.file} » — ${p.author || 'auteur inconnu'} — `, el('a', { href: p.licenseUrl || p.pageUrl, target: '_blank', rel: 'noopener noreferrer' }, p.license || 'licence'), ' — ', el('a', { href: p.pageUrl, target: '_blank', rel: 'noopener noreferrer' }, 'source')));
  }
  $('#credits').hidden = false;
  reveal();
});
