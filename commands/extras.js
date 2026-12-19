import { cmd } from '../lib/core.js';
import { nouvellePhoto } from '../lib/photos.js';

const nettoie = (t) => t.replace(/[()]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 80);
cmd({ name: 'image', aliases: ['img'], cat: 'dl', sub: 'Images', desc: 'Envoie une nouvelle photo Pinterest à chaque fois', usage: 'recherche',
  run: async (c) => {
    const q = nettoie(c.text);
    if (!q) return c.reply(`🔎 ${c.prefix}image satoru gojo`);
    const image = await nouvellePhoto(q, c.db);
    return image ? c.send({ image, caption: `🖼️ ${q}` }) : c.reply('🔎 Pas de nouvelle photo pour le moment, réessaie.');
  } });

cmd({ name: 'personnage', aliases: ['perso'], cat: 'owner', sub: 'Style', desc: 'Choisit le personnage affiché avec le menu', usage: 'nom|off', owner: true,
  run: (c) => {
    const nom = nettoie(c.text), g = c.db.data.global;
    if (!nom) return c.reply(`🎭 Personnage : ${g.menuAsset || 'aucun'}\n${c.prefix}personnage asta · ${c.prefix}personnage off`);
    if (nom.toLowerCase() === 'off') g.menuAsset = ''; else g.menuAsset = nom;
    c.db.save();
    return c.reply(g.menuAsset ? `✅ ${nom} accompagnera le menu. Tape ${c.prefix}menu` : '✅ Retour à la bannière.');
  } });

cmd({ name: 'stylebot', cat: 'owner', sub: 'Style', desc: 'Active ou coupe la police stylée', usage: 'on|off', owner: true,
  run: (c) => {
    const a = (c.args[0] || '').toLowerCase();
    if (a === 'on' || a === 'off') { c.db.data.global.police = a; c.db.save(); }
    return c.reply(`🖋️ Police stylée : ${c.db.data.global.police === 'on' ? 'ON' : 'OFF'}`);
  } });
