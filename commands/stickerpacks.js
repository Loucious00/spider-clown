import { cmd } from '../lib/core.js';
import { sleep } from '../lib/helpers.js';
import { webpInfo } from '../lib/sticker.js';
import { owner } from './stickers.js';
import { packOuvrir, packAnnuler, packFinish, sendPackNatif } from '../lib/stickerpack.js';

cmd({ name: 'stickerspacks', aliases: ['stickerpack'], cat: 'sticker', sub: 'Créer', desc: 'Plusieurs photos ou vidéos → un pack de stickers', usage: 'nom | fin | annuler',
  run: async (c) => {
    const a = (c.args[0] || '').toLowerCase(), P = c.prefix;
    if (a === 'annuler') { packAnnuler(c); return c.reply('🗑️ Pack annulé.'); }
    if (a === 'fin') {
      const r = await packFinish(c);
      if (!r) return c.reply(`📦 Aucun pack en cours : ${P}stickerspacks MonPack`);
      if (r.manque) return c.reply(`📦 Il faut au moins 3 médias (${r.n} reçu${r.n > 1 ? 's' : ''}). Envoies-en encore ${r.manque}.`);
      // 1) Pack complet en UN message (carte « pack de stickers »)
      try { await sendPackNatif(c, r, { webpInfo }); return c.react('📦'); } catch (e) { c.log?.warn?.({ err: e?.message }, 'pack natif indisponible'); }
      // 2) Secours si cette version de WhatsApp/Baileys ne gère pas l'envoi natif : fichier + stickers séparés
      await c.send({ document: r.wastickers, mimetype: 'application/octet-stream', fileName: `${r.nom.replace(/[\\/:*?"<>|]/g, '').slice(0, 40) || 'pack'}.wastickers`, caption: '📦 Pack prêt ! L’envoi en un seul message n’est pas disponible ici : ouvre ce fichier avec l’appli *Sticker Maker* (Android) puis « Ajouter à WhatsApp ». Les stickers arrivent aussi un par un.' });
      for (const s of r.items) { await c.send({ sticker: s, isAnimated: webpInfo(s).animated }); await sleep(800); }
      return;
    }
    const o = owner(c.db), [nom, auteur] = (c.text || '').split('|').map((x) => x.trim());
    packOuvrir(c, nom || o.pack || 'Mon pack', auteur ?? o.author ?? '');
    return c.reply(`📦 Pack ouvert ! Envoie 3 à 30 photos ou vidéos (12 s max).\nQuand c’est fini : *${P}stickerspacks fin* · annuler : *${P}stickerspacks annuler*`);
  } });
