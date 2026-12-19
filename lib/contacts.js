// Carnet de contacts issus des groupes : numéros, nom de profil WhatsApp (nom choisi à la création du compte) et groupes d'origine.
//
// Règle des noms : on garde le PREMIER nom de profil vu pour un numéro (le nom « initial » du compte).
// Si la personne change de nom plus tard, le nom enregistré ne bouge pas ; le dernier nom vu est gardé à part (`lastName`).
import { numOf } from './helpers.js';

const phoneOf = (p) => numOf(p.phoneNumber && String(p.phoneNumber).includes('@') ? p.phoneNumber : p.id);
const validNum = (n) => n.length >= 8 && n.length <= 15;
const MAX_NAMES = 20000; // taille max du cache de noms (numéros pas encore dans le carnet)

// Nettoie un nom de profil : retire les caractères invisibles, refuse les noms vides ou purement numériques
export function cleanName(name) {
  const s = String(name || '').replace(/[\u0000-\u001f\u007f\u200b-\u200f\u202a-\u202e\u2066-\u2069\ufeff]/g, '').replace(/\s+/g, ' ').trim().slice(0, 60);
  if (!s || /^[\d\s+\-().~]+$/.test(s)) return '';
  return s;
}

// Clé du cache : le numéro, ou « lid:… » pour un identifiant masqué pas encore relié à un numéro
const keyOf = (jid) => (String(jid || '').endsWith('@lid') ? 'lid:' + numOf(jid) : numOf(jid));

function cache(db) { return (db.data.contactNames ||= {}); }

// Garde en mémoire le premier nom vu pour un numéro (ou un LID), même s'il n'est pas encore dans le carnet
function cacheName(db, key, name) {
  const names = cache(db);
  if (!key || names[key]) return false;
  const keys = Object.keys(names);
  if (keys.length >= MAX_NAMES) delete names[keys[0]]; // on oublie le plus ancien
  names[key] = name;
  return true;
}

// Nom connu pour un participant de groupe : cache par numéro, puis par LID, puis ce que fournit WhatsApp dans la fiche du groupe
function knownName(db, p, n) {
  const names = cache(db);
  const lid = [p.lid, p.id].find((x) => String(x || '').endsWith('@lid'));
  return names[n] || (lid && names['lid:' + numOf(lid)]) || cleanName(p.notify || p.verifiedName || p.name);
}

// Enregistre tous les membres d'un groupe. Retourne le nombre de nouveaux contacts.
export function saveGroup(db, meta, selfNum = '') {
  const book = (db.data.contacts ||= {});
  let added = 0, changed = false;
  for (const p of meta?.participants || []) {
    const n = phoneOf(p);
    if (!validNum(n) || n === selfNum) continue; // LID non résolu ou propre numéro : ignoré
    if (!book[n]) { book[n] = { name: '', groups: [], t: Date.now() }; added++; }
    if (!book[n].name) { const nm = knownName(db, p, n); if (nm) { book[n].name = nm; cacheName(db, n, nm); changed = true; } }
    const g = String(meta.subject || '').slice(0, 60);
    if (g && !book[n].groups.includes(g) && book[n].groups.length < 5) { book[n].groups.push(g); changed = true; }
  }
  if (added || changed) db.save();
  return added;
}

// Mémorise le nom de profil d'un contact. Le premier nom vu reste le nom enregistré.
export function rememberName(db, num, name, jid = '') {
  const nm = cleanName(name);
  if (!nm) return false;
  let changed = false;
  const n = numOf(num);
  if (validNum(n)) {
    changed = cacheName(db, n, nm) || changed;
    const e = db.data.contacts?.[n];
    if (e) {
      if (!e.name) { e.name = nm; changed = true; }
      else if (e.name !== nm && e.lastName !== nm) { e.lastName = nm; changed = true; }
    }
  }
  if (String(jid).endsWith('@lid')) changed = cacheName(db, keyOf(jid), nm) || changed;
  if (changed) db.save();
  return changed;
}

// Contacts envoyés par WhatsApp (contacts.upsert / contacts.update / historique) :
// `notify` = nom choisi par la personne sur son compte, `verifiedName` = nom d'un compte Business.
// `name` (le nom sous lequel TOI tu l'as enregistré) ne sert qu'en dernier recours.
export function learnContacts(db, list = []) {
  let learned = 0;
  for (const ct of list || []) {
    if (!ct?.id) continue;
    const nm = cleanName(ct.notify || ct.verifiedName || ct.name);
    if (!nm) continue;
    const phone = [ct.phoneNumber, ct.id, ct.jid].find((x) => String(x || '').endsWith('@s.whatsapp.net'));
    const lid = [ct.lid, ct.id].find((x) => String(x || '').endsWith('@lid'));
    if (rememberName(db, phone ? numOf(phone) : '', nm, lid || '')) learned++;
  }
  return learned;
}

const esc = (s) => String(s).replace(/[\\;,]/g, (m) => '\\' + m).replace(/\r?\n/g, ' ');

// Trie ce qui peut être exporté : par défaut seulement les contacts dont on connaît le nom de profil
// (jamais de faux nom inventé). all = true : ajoute aussi les contacts sans nom, enregistrés avec leur numéro.
export function exportable(entries, all = false) {
  const list = []; let noName = 0;
  for (const [n, e] of entries) {
    if (!/^\d{8,15}$/.test(String(n))) continue; // identifiants masqués (lid:…) : pas de vrai numéro
    if (!all && !e?.name) { noName++; continue; }
    list.push([n, e || {}]);
  }
  return { list, noName };
}

// Construit un fichier .vcf importable dans le répertoire du téléphone (nom = nom de profil WhatsApp)
export function toVcf(entries) {
  return entries.map(([n, e]) => {
    const fn = esc(e?.name || `+${n}`);
    return `BEGIN:VCARD\nVERSION:3.0\nFN:${fn}\nN:;${fn};;;\nTEL;type=CELL;waid=${n}:+${n}\nEND:VCARD`;
  }).join('\n') + '\n';
}

// Parcourt tous les groupes du compte (au démarrage ou sur demande)
export async function syncAllGroups(sock, db, selfNum = '') {
  const groups = await sock.groupFetchAllParticipating();
  let added = 0;
  for (const g of Object.values(groups || {})) added += saveGroup(db, { subject: g.subject, participants: g.participants }, selfNum);
  return added;
}

// Nombre de contacts du carnet qui ont un nom
export const namedCount = (db) => Object.values(db.data.contacts || {}).filter((e) => e.name).length;
