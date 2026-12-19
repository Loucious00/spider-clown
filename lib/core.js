// Catégories : clé → [emoji, nom, destination par défaut des réponses ('chat' | 'info'), slogan]
// 'info'  : le résultat va dans ta conversation privée quand le mode discret est actif
// 'chat'  : le résultat est destiné au chat où tu as tapé la commande (tags, jeux, stickers…)
export const CATS = {
  spider: ['🤡', 'Spider The Clown', 'chat', 'La légende ne se présente pas deux fois'],
  toile: ['🕸️', 'La Toile', 'chat', 'Gérer le groupe sans lever le petit doigt'],
  bouclier: ['🛡️', 'Sens d’Araignée', 'info', 'Protections, anti vue unique, anti suppression'],
  statut: ['📡', 'Statuts du Clown', 'info', 'Statuts de groupe, couleurs, programmation'],
  ia: ['🧠', 'Cerveau du Clown', 'info', 'IA : discussion, images, vision, résumés'],
  dl: ['🪝', 'Le Grappin', 'info', 'Télécharge vidéos, sons et fichiers depuis un lien'],
  anime: ['🎌', 'Dojo Otaku', 'info', 'Infos anime, où regarder, trailers, openings'],
  sticker: ['🎭', 'Atelier des Masques', 'chat', 'Stickers (même sonores), voler un pack, signature owner'],
  image: ['🖼️', 'Studio Photo', 'info', 'Retouche, légendes, mèmes, effets'],
  audio: ['🎧', 'Studio Son', 'info', 'Effets audio, conversions, vidéo'],
  jeux: ['🎲', 'Chapiteau des Jeux', 'chat', 'Loup-Garou, Uno, Yams, Puissance 4…'],
  fun: ['🤡', 'Pitreries', 'chat', 'Blagues, défis, taquineries'],
  outils: ['🧰', 'Boîte à Gadgets', 'info', 'Polices, encodages, mots de passe, texte'],
  web: ['🌐', 'Radar Web', 'info', 'Météo, wiki, DNS, cryptos, traduction'],
  meta: ['🛰️', 'Radar Méta', 'info', 'Infos sur un message, un contact, un lien, un canal'],
  alerte: ['🚨', 'Alertes', 'info', 'Signaler un bug du bot ou un utilisateur indésirable'],
  carnet: ['📓', 'Carnet', 'info', 'Notes, tâches, rappels, absences'],
  auto: ['⚙️', 'Pilote Automatique', 'info', 'Présence, réponses auto, macros, stats'],
  costume: ['🎨', 'Garde-Robe', 'info', 'Thème, ton farceur, discrétion'],
  bot: ['🏠', 'Quartier Général', 'info', 'Menus, aide, état du bot'],
  owner: ['🔧', 'Coulisses', 'info', 'Réservé au propriétaire'],
  maj: ['🆕', 'Nouveautés WhatsApp', 'info', 'Messages planifiés, groupes à 1 500, vues uniques texte…'],
};

export const registry = new Map();
export const aliases = new Map();

export function cmd(def) {
  if (!def.name || !/^[a-z0-9]+$/.test(def.name)) throw new Error('Nom de commande invalide : ' + def.name);
  if (!CATS[def.cat]) throw new Error('Catégorie inconnue : ' + def.cat + ' (' + def.name + ')');
  if (registry.has(def.name) || aliases.has(def.name)) throw new Error('Doublon de commande : ' + def.name);
  const full = { premium: false, open: false, desc: '', usage: '', sub: '', out: CATS[def.cat][2], ...def };
  registry.set(full.name, full);
  for (const a of full.aliases || []) {
    if (!/^[a-z0-9]+$/.test(a)) throw new Error('Alias invalide : ' + a);
    if (registry.has(a) || aliases.has(a)) throw new Error('Doublon d’alias : ' + a);
    aliases.set(a, full.name);
  }
}

export function find(name) {
  const n = String(name || '').toLowerCase();
  return registry.get(n) || registry.get(aliases.get(n));
}

export function summary() {
  const byCat = {};
  let premium = 0;
  for (const d of registry.values()) {
    byCat[d.cat] = (byCat[d.cat] || 0) + 1;
    if (d.premium) premium++;
  }
  return { total: registry.size, premium, byCat };
}
