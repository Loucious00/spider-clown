// Tableau de bord du visiteur : tout vient du serveur (/api/me), rien n'est inventé.
import { $, api, confirmDialog, el, fmtAgo, fmtDur, mountPhotos, toast } from './site.js';

const root = $('#dash');
const head = $('#dash-head');
const STATUS = { online: ['dot--on', 'En ligne'], connecting: ['dot--wait', 'Connexion en cours…'], offline: ['dot--off', 'Hors ligne'] };
const card = (label, value, note) => el('div', { class: 'glass stat' }, el('div', { class: 'label' }, label), el('div', { class: 'value' }, value), note ? el('div', { class: 'note' }, note) : null);

function render(d) {
  const [dot, txt] = STATUS[d.status] || STATUS.offline;
  head.replaceChildren(d.owner ? el('p', {}, el('span', { class: 'badge-owner' }, '👑 PROPRIÉTAIRE · YOANN'), ' ', el('a', { class: 'btn btn--sm', href: '/admin' }, 'Espace admin')) : null);
  root.replaceChildren(
    card('Statut de connexion', el('span', { class: 'pill' }, el('span', { class: `dot ${dot}` }), txt), d.message),
    card('Nom du bot', d.bot.name, `Version ${d.bot.version}`),
    card('Numéro WhatsApp', d.numberMasked || '—', d.method === 'qr' ? 'Lié par QR code' : 'Lié par code de jumelage'),
    card('Temps de fonctionnement', fmtDur(d.uptimeSec), 'Depuis la dernière connexion'),
    card('Messages traités', String(d.messages ?? 0)),
    card('Commandes exécutées', String(d.commands ?? 0)),
    card('État du serveur', d.server?.ok ? 'Opérationnel' : 'Problème', `Actif depuis ${fmtDur(d.server?.uptimeSec)} · ${d.server?.sessions?.connected ?? '?'}/${d.server?.sessions?.capacity ?? '?'} bot(s) connecté(s)`),
    card('Dernière activité', fmtAgo(d.lastActivity)));
}

async function load() {
  try { render(await api('/api/me')); } catch (e) {
    if (e.status === 401) { location.replace('/?need=connect#connexion'); return; }
    toast(e.message, 'error');
  }
}

$('#logout').addEventListener('click', async () => {
  const ok = await confirmDialog({ title: 'Déconnecter Spider ?', text: 'Le bot sera retiré de ton WhatsApp et ses données de session seront supprimées du serveur. Tu pourras le reconnecter quand tu veux.', ok: 'Me déconnecter', danger: true });
  if (!ok) return;
  try { await api('/api/me/disconnect', { method: 'POST' }); toast('Déconnecté. À bientôt, petit clown.', 'success'); setTimeout(() => location.assign('/'), 900); } catch (e) { toast(e.message, 'error'); }
});

mountPhotos();
load();
setInterval(() => { if (!document.hidden) load(); }, 10000);
