import { cmd } from '../lib/core.js';
import { THEMES, themeId, theme, level, T, MSG, ok } from '../lib/theme.js';
import { card, kv, onOff, section } from '../lib/ui.js';
import fs from 'node:fs';
import path from 'node:path';
import { ASSETS } from '../lib/img.js';
import config from '../config.js';
import { nouvellePhoto } from '../lib/photos.js';
import { characterImage } from '../lib/images.js';
import { err } from '../lib/theme.js';

const K = (name, o) => cmd({ cat: 'costume', owner: true, ...o, name });
const LEVELS = ['0 · sérieux', '1 · léger', '2 · farceur', '3 · pitre'];

K('theme', { aliases: ['themes', 'costume'], sub: 'Thème', desc: 'Voir ou changer le thème du bot', usage: '[nom du thème]', run: async (c) => {
  const id = (c.args[0] || '').toLowerCase();
  const g = c.db.data.global;
  if (!id) {
    return c.reply(card('🎨', 'Garde-robe', [
      ...Object.entries(THEMES).map(([k, t]) => `${k === themeId() ? '👉' : '▫️'} ${t.duo} *${k}* — ${t.name}`),
      '', 'Change avec : *.theme venom*', 'Perso : *.themenom*, *.themelogo*',
    ], `Actuel : ${theme().name}`));
  }
  if (!THEMES[id]) return c.reply(`🎨 Thème inconnu. Choix : ${Object.keys(THEMES).join(', ')}`);
  g.theme = id; g.botLogo = ''; c.db.save();
  await c.reply(card(THEMES[id].logo, THEMES[id].name, [THEMES[id].hello, '', `Menu : *${c.prefix}menu*`], 'Thème appliqué'));
} });
K('themenom', { sub: 'Thème', desc: 'Change le nom affiché du bot (vide = nom d’origine)', usage: 'nom', run: (c) => { c.db.data.global.botName = c.text.slice(0, 30); c.db.save(); c.reply(`${ok()}\nNom : *${T.name}*`); } });
K('themelogo', { sub: 'Thème', desc: 'Change l’emoji-logo du bot (vide = celui du thème)', usage: '🕷️', run: (c) => { c.db.data.global.botLogo = c.text.trim().slice(0, 4); c.db.save(); c.reply(`${ok()}\nLogo : ${T.logo}`); } });
K('farce', { sub: 'Ton', desc: 'Niveau de farce des réponses : 0 sérieux, 1 léger, 2 farceur, 3 pitre', usage: '0-3', run: (c) => {
  const n = Number(c.args[0]);
  if (!(n >= 0 && n <= 3)) return c.reply(card('🤡', 'Niveau de farce', [...LEVELS.map((l, i) => `${i === level() ? '👉' : '▫️'} ${l}`), '', 'Change avec : *.farce 3*']));
  c.db.data.global.farce = n; c.db.save(); c.reply(`${ok()}\nFarce : *${LEVELS[n]}*`);
} });
K('masquer', { sub: 'Discrétion', desc: 'Supprime ta commande après exécution : seul le résultat reste', usage: 'on|off', run: (c) => {
  const v = /^(on|oui|1)$/i.test(c.args[0] || '') ? true : /^(off|non|0)$/i.test(c.args[0] || '') ? false : null, g = c.db.data.global;
  if (v === null) return c.reply(`🫥 Masquage des commandes : ${onOff(g.masquer)}\nUsage : *.masquer on|off*`);
  g.masquer = v; c.db.save(); c.reply(`${ok()}\n🫥 Masquage : ${onOff(v)}`);
} });
K('reponses', { sub: 'Discrétion', desc: 'Où partent les résultats : auto, prive (toujours chez toi) ou chat', usage: 'auto|prive|chat', run: (c) => {
  const v = (c.args[0] || '').toLowerCase(), g = c.db.data.global;
  if (!['auto', 'prive', 'chat'].includes(v)) return c.reply(card('📬', 'Destination des résultats', [`${kv('Actuel', g.reponses)}`, '', '• *auto* : infos chez toi, contenu pour le chat dans le chat', '• *prive* : tout chez toi, rien dans le chat', '• *chat* : tout dans le chat', '', 'Ponctuel : ajoute *-ici* ou *-moi* à la fin d’une commande.']));
  g.reponses = v; c.db.save(); c.reply(`${ok()}\n📬 Résultats : *${v}*`);
} });
K('mode', { sub: 'Discrétion', desc: 'discret : seuls toi + premium + joueurs · public : tout le monde · groupes', usage: 'discret|public|groupes', run: (c) => {
  const v = (c.args[0] || '').toLowerCase(), g = c.db.data.global;
  if (!['discret', 'public', 'groupes'].includes(v)) return c.reply(card('🫥', 'Mode du bot', [kv('Actuel', g.mode), '', '• *discret* : le bot ignore les inconnus, sans un mot', '• *public* : tout le monde peut l’utiliser', '• *groupes* : public, mais seulement en groupe']));
  g.mode = v; c.db.save(); c.reply(`${ok()}\n🫥 Mode : *${v}*`);
} });
K('jeuxouverts', { sub: 'Discrétion', desc: 'Autorise tout le monde à lancer une partie', usage: 'on|off', run: (c) => {
  const v = /^(on|oui|1)$/i.test(c.args[0] || ''), g = c.db.data.global; g.jeuxOuverts = v; c.db.save(); c.reply(`${ok()}\n🎲 Parties ouvertes à tous : ${onOff(v)}`);
} });
K('apercu', { sub: 'Thème', desc: 'Aperçu du rendu actuel', run: (c) => c.reply(card(T.logo, T.name, ['Un titre, des lignes courtes :', '▸ réponse type : ' + ok(), '▸ erreur type : ' + MSG.args, '', T.hello], `Thème ${theme().name} · farce ${level()}`)) });
K('logo', { sub: 'Thème', desc: 'Applique le logo du thème comme photo de profil du bot', run: async (c) => {
  const f = path.join(ASSETS, 'banners', `logo-${theme().art || themeId()}.png`);
  if (!fs.existsSync(f)) return c.reply('🎨 Logo introuvable. Lance *npm run banners* pour générer les visuels.');
  await c.sock.updateProfilePicture(c.ownerJid, fs.readFileSync(f)); c.reply(ok());
} });

K('setprefix', { sub: 'Préfixe', aliases: ['changerprefixe', 'prefix'], desc: 'Change le préfixe des commandes (ex : .setprefix #) — reset pour revenir à . ! /', usage: 'symbole | reset', run: async (c) => {
  const v = (c.args[0] || '').trim(), g = c.db.data.global;
  if (!v) return c.reply(card('🔧', 'Préfixe', [`Actuel : *${g.prefix || config.prefixes.join('  ')}*`, '', 'Change : *.setprefix #*', 'Retour : *.setprefix reset*'], 'Un à trois symboles, ni lettre ni chiffre'));
  if (/^reset$/i.test(v)) { g.prefix = ''; c.db.save(); return c.reply(`${ok()}\n🔧 Préfixes : ${config.prefixes.join('  ')}`); }
  if (v.length > 3 || /[\p{L}\p{N}\s]/u.test(v)) return c.reply('🔧 Choisis 1 à 3 symboles, sans lettre, chiffre ni espace (ex : # $ ~ , ! +).');
  g.prefix = v; c.db.save();
  await c.reply(`${ok()}\n🔧 Nouveau préfixe : *${v}*\nEssaie : *${v}menu*\n_Si tu l’oublies, *.setprefix reset* marche encore avec un ancien préfixe._`);
} });

// ---------- Illustration dynamique du menu (.menuasset) ----------
K('menuasset', { sub: 'Thème', owner: false, desc: 'Illustration d’un personnage affichée avant le menu : une nouvelle image générée à chaque .menu', usage: 'nom du personnage', run: async (c) => {
  if (!c.text) return c.reply(card('🎭', 'Illustration du menu', ['Donne un nom : *.menuasset Sung Jin Woo*', 'Désactiver : *.menuassetoff*', '', c.db.data.global.menuAsset ? `Actuel : *${c.db.data.global.menuAsset}*` : 'Aucune illustration active (bannière du thème utilisée).']));
  const name = c.text.trim().slice(0, 60);
  await c.reply(card('❖', 'Téléchargement du thème', [`*${name}*…`]));
  c.db.data.global.menuAsset = name; c.db.save();
  try {
    // Pinterest/Bing d'abord, sinon photo sous licence libre (jamais d'image IA)
    const buffer = (await nouvellePhoto(name, c.db).catch(() => null)) || (await characterImage(name))?.buffer;
    if (!buffer) throw new Error('aucune photo trouvée');
    await c.send({ image: buffer, caption: card('❖', 'Thème dynamique activé', [`*${name}*`, '_Une nouvelle illustration sera chargée à chaque .menu._']) });
  } catch (e) {
    await c.reply(`${err()}\n_Aperçu impossible pour l’instant (${String(e.message).slice(0, 120)}), mais le thème est activé : la prochaine .menu réessaiera._`);
  }
} });
K('menuassetoff', { sub: 'Thème', aliases: ['menuassetreset', 'menuassetstop'], desc: 'Désactive l’illustration dynamique (retour à la bannière du thème)', run: (c) => { c.db.data.global.menuAsset = ''; c.db.save(); c.reply(ok()); } });
