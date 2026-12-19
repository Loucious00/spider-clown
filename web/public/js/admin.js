// Espace propriétaire : mot de passe (ADMIN_PASSWORD côté serveur), aperçu du serveur, gestion des connexions.
import { $, api, confirmDialog, el, fmtAgo, fmtDur, mountPhotos, toast } from './site.js';

const root = $('#admin');
let timer = null;

function showLogin(note) {
  clearInterval(timer);
  const pw = el('input', { type: 'password', id: 'pw', autocomplete: 'current-password', required: true, placeholder: 'Mot de passe' });
  const form = el('form', { class: 'glass login' },
    el('h2', {}, 'Accès propriétaire'),
    el('p', { class: 'hint' }, note || 'Réservé à YOANN. Entre le mot de passe administrateur.'),
    el('label', { for: 'pw' }, 'Mot de passe'), pw,
    el('p', {}, ''),
    el('button', { class: 'btn btn--primary btn--block', type: 'submit' }, 'Entrer'));
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    try { await api('/api/admin/login', { method: 'POST', body: { password: pw.value } }); toast('Bienvenue, YOANN.', 'success'); await showOverview(); } catch (err) { toast(err.message, 'error'); pw.select(); }
  });
  root.replaceChildren(form);
  pw.focus();
}

const stat = (label, value, note) => el('div', { class: 'glass stat' }, el('div', { class: 'label' }, label), el('div', { class: 'value' }, value), note ? el('div', { class: 'note' }, note) : null);
const STATE_FR = { linked: 'Lié', starting: 'Démarrage…', code: 'Attend le code', qr: 'Attend le QR', stopped: 'Arrêté' };
const STATUS_FR = { online: 'en ligne', connecting: 'connexion…', offline: 'hors ligne' };
const td = (label, ...kids) => el('td', { 'data-label': label }, ...kids);

async function act(id, what, title, text, danger) {
  if (!(await confirmDialog({ title, text, ok: 'Confirmer', danger }))) return;
  try { await api(`/api/admin/sessions/${id}/${what}`, { method: 'POST' }); toast('C’est fait.', 'success'); await refresh(); } catch (e) { toast(e.message, 'error'); }
}

function sessionsTable(sessions) {
  if (!sessions.length) return el('p', { class: 'hint' }, 'Aucune connexion pour le moment.');
  const rows = sessions.map((x) => el('tr', {},
    td('Numéro', `${x.numberMasked}${x.isOwner ? ' 👑' : ''}`), td('Méthode', x.method === 'qr' ? 'QR code' : 'Code'),
    td('État', `${STATE_FR[x.state] || x.state} · ${STATUS_FR[x.status] || x.status}`), td('Actif depuis', fmtDur(x.uptimeSec)), td('Messages', String(x.messages)), td('Commandes', String(x.commands)), td('Relances', String(x.restarts)),
    td('Actions', el('div', { class: 'actions' },
      x.state === 'linked' || x.state === 'stopped' ? el('button', { class: 'btn btn--sm', type: 'button', onclick: () => act(x.id, 'restart', 'Relancer ce bot ?', 'Le robot est redémarré, sans toucher à la session WhatsApp.', false) }, 'Relancer') : null,
      el('button', { class: 'btn btn--sm', type: 'button', onclick: () => act(x.id, 'disconnect', 'Déconnecter ce numéro ?', 'Le bot est retiré de son WhatsApp et sa session est supprimée.', true) }, 'Déconnecter'),
      x.isOwner ? null : el('button', { class: 'btn btn--sm btn--danger', type: 'button', onclick: () => act(x.id, 'ban', 'Bannir ce numéro ?', 'Il est déconnecté et ne pourra plus se reconnecter tant que tu ne le débannis pas.', true) }, 'Bannir')))));
  return el('table', { class: 'glass tbl' },
    el('thead', {}, el('tr', {}, ['Numéro', 'Méthode', 'État', 'Actif depuis', 'Messages', 'Commandes', 'Relances', 'Actions'].map((t) => el('th', {}, t)))),
    el('tbody', {}, rows));
}

function render(d) {
  const s = d.server;
  const bans = d.banList?.length ? el('ul', { class: 'credits' }, d.banList.map((b) => el('li', {}, `${b.numberMasked} `, el('button', { class: 'btn btn--sm', type: 'button', onclick: async () => { try { await api('/api/admin/unban', { method: 'POST', body: { id: b.id } }); toast('Numéro débanni.', 'success'); await refresh(); } catch (e) { toast(e.message, 'error'); } } }, 'Débannir')))) : el('p', { class: 'hint' }, 'Aucun numéro banni.');
  root.replaceChildren(
    el('div', { class: 'row-btns' }, el('button', { class: 'btn btn--sm', type: 'button', onclick: async () => { try { await api('/api/admin/logout', { method: 'POST' }); } catch {} showLogin(); } }, 'Se déconnecter de l’admin')),
    el('div', { class: 'dash' },
      stat('Serveur', fmtDur(s.uptimeSec), `Node ${s.node}`),
      stat('Mémoire du site', `${s.rssMB} Mo`, 'Hors robots (un processus par numéro)'),
      stat('Stockage des sessions', s.store === 'mongo' ? 'MongoDB Atlas' : 'Fichiers locaux', s.storeOk ? 'Connecté ✓' : `⚠️ ${s.storeError || 'indisponible'}`),
      stat('Réveil automatique', s.keepAlive.enabled ? (s.keepAlive.lastOk === false ? 'Dernier ping en échec' : 'Actif') : 'Désactivé', s.keepAlive.lastPingAt ? `Dernier ping ${fmtAgo(s.keepAlive.lastPingAt)}` : 'Pas encore de ping'),
      stat('Capacité', `${s.capacity.used} / ${s.capacity.max}`, `${s.capacity.visitorSlots} place(s) pour les visiteurs, 1 réservée au propriétaire`)),
    s.store === 'file' ? el('p', { class: 'hint' }, '⚠️ Stockage local : sur Render, les sessions seraient perdues au redémarrage. Renseigne MONGODB_URI pour les sauvegarder.') : null,
    el('h2', {}, 'Connexions'), sessionsTable(d.sessions),
    el('h2', {}, 'Numéros bannis'), bans);
}

async function refresh() { render(await api('/api/admin/overview')); }
async function showOverview() {
  await refresh();
  clearInterval(timer);
  timer = setInterval(async () => { if (document.hidden) return; try { await refresh(); } catch (e) { if (e.status === 401) showLogin(); } }, 10000);
}

mountPhotos();
(async () => {
  try { await api('/api/admin/me'); await showOverview(); } catch (e) { showLogin(e.status === 503 ? e.message : ''); }
})();
