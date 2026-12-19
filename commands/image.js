import { cmd } from '../lib/core.js';
import { ok, err, MSG } from '../lib/theme.js';
import { parseNum, clamp, escapeXml } from '../lib/helpers.js';
import { sharp, open, apply, textSvg, wrap, meta, FONT } from '../lib/img.js';
import { card, kv } from '../lib/ui.js';

const I = (name, o) => cmd({ cat: 'image', ...o, name });

// Exécute un effet sur l'image du message (ou de la réponse) et la renvoie.
// Toute erreur est expliquée à l'utilisateur au lieu de « ne rien faire ».
async function effect(c, fn, opts = {}) {
  let m;
  try { m = await c.media(['image', 'sticker']); }
  catch (e) { return c.reply(`${err()}\n_Impossible de récupérer l’image (${String(e.message).slice(0, 80)}). Renvoie-la ou réponds-lui directement._`); }
  if (!m) return c.reply(MSG.media);
  try {
    const out = await apply(m.buffer, (img, s) => fn(img, s, c), { ...opts, quality: typeof opts.quality === 'function' ? opts.quality(c) : opts.quality });
    await c.send({ image: out.buffer, caption: opts.caption ?? ok() });
  } catch (e) { await c.reply(`${err()}\n_${String(e.message).slice(0, 200)}_`); }
}
const fx = (name, desc, fn, o = {}) => I(name, { sub: o.sub || 'Effets', aliases: o.aliases || [], premium: !!o.premium, desc, usage: o.usage || 'image (ou réponse)', run: (c) => effect(c, fn, o) });
const n = (c, def, a, b) => clamp(Number.isFinite(parseNum(c.args[0])) && c.args[0] ? parseNum(c.args[0]) : def, a, b);

// ---------- Ajustements ----------
fx('flou', 'Flou gaussien (niveau 1-50, défaut 8)', (i, s, c) => i.blur(clamp(n(c, 8, 0.5, 50), 0.5, 50)), { sub: 'Ajustements', usage: '[niveau] image' });
fx('nettete', 'Accentue la netteté (1-10)', (i, s, c) => i.sharpen({ sigma: n(c, 2, 0.5, 10) }), { sub: 'Ajustements', usage: '[force] image' });
fx('luminosite', 'Change la luminosité (-90 à +200 %)', (i, s, c) => i.modulate({ brightness: 1 + n(c, 30, -90, 200) / 100 }), { sub: 'Ajustements', usage: '[%] image', aliases: ['eclaircir'] });
fx('contraste', 'Change le contraste (-60 à +100 %)', (i, s, c) => { const k = 1 + n(c, 30, -60, 100) / 100; return i.linear(k, 128 * (1 - k)); }, { sub: 'Ajustements', usage: '[%] image' });
fx('saturation', 'Change la saturation (-100 à +300 %)', (i, s, c) => i.modulate({ saturation: Math.max(0, 1 + n(c, 50, -100, 300) / 100) }), { sub: 'Ajustements', usage: '[%] image' });
fx('teinte', 'Décale la teinte (0-360°)', (i, s, c) => i.modulate({ hue: n(c, 90, 0, 360) }), { sub: 'Ajustements', usage: '[degrés] image' });
fx('normaliser', 'Étire automatiquement le contraste', (i) => i.normalise(), { sub: 'Ajustements' });
fx('agrandir', 'Agrandit ×2 avec netteté (idéal pour une photo floue)', async (i) => { const { width } = await i.clone().metadata(); const b = await i.resize({ width: Math.min(3000, width * 2), kernel: 'lanczos3' }).sharpen({ sigma: 1.2 }).toBuffer(); return (await sharp())(b); }, { sub: 'Ajustements', aliases: ['hd', 'upscale'] });
fx('compresser', 'Réduit le poids (qualité 10-90)', (i) => i, { sub: 'Ajustements', usage: '[qualité] image', quality: (c) => n(c, 40, 10, 90) });

// ---------- Effets ----------
fx('noirblanc', 'Noir et blanc', (i) => i.grayscale(), { aliases: ['nb'] });
fx('negatif', 'Inverse les couleurs (négatif)', (i) => i.negate({ alpha: false }));
fx('sepia', 'Effet sépia', (i) => i.recomb([[0.393, 0.769, 0.189], [0.349, 0.686, 0.168], [0.272, 0.534, 0.131]]));
fx('pixel', 'Pixelise (taille des blocs 4-64)', async (i, s, c) => { const { width, height } = await i.clone().metadata(); const p = n(c, 12, 4, 64); const buf = await i.resize({ width: Math.max(1, Math.round(width / p)), kernel: 'nearest' }).toBuffer(); return s(buf).resize({ width, height, kernel: 'nearest' }); }, { usage: '[taille] image' });
fx('vignette', 'Assombrit les bords', async (i) => { const { width, height } = await i.clone().metadata(); return i.composite([{ input: Buffer.from(`<svg width="${width}" height="${height}"><defs><radialGradient id="g"><stop offset="55%" stop-color="#000" stop-opacity="0"/><stop offset="100%" stop-color="#000" stop-opacity="0.75"/></radialGradient></defs><rect width="100%" height="100%" fill="url(#g)"/></svg>`) }]); });
fx('vintage', 'Rendu photo ancienne', (i) => i.modulate({ saturation: 0.7, brightness: 1.05 }).tint('#b08a5a').linear(0.9, 12));
fx('froid', 'Ambiance froide (bleutée)', (i) => i.recomb([[0.9, 0, 0], [0, 1, 0], [0, 0, 1.15]]));
fx('chaud', 'Ambiance chaude (orangée)', (i) => i.recomb([[1.15, 0, 0], [0, 1, 0], [0, 0, 0.85]]));
fx('nuit', 'Ambiance nocturne', (i) => i.modulate({ brightness: 0.6, saturation: 0.8 }).recomb([[0.8, 0, 0], [0, 0.9, 0], [0, 0, 1.3]]), { premium: true });
fx('contour', 'Détecte les contours', (i) => i.greyscale().convolve({ width: 3, height: 3, kernel: [-1, -1, -1, -1, 8, -1, -1, -1, -1] }).negate(), { premium: true });
fx('croquis', 'Effet croquis au crayon', (i) => i.greyscale().normalise().linear(1.3, -30).median(3), { premium: true });
fx('relief', 'Effet relief', (i) => i.greyscale().convolve({ width: 3, height: 3, kernel: [-2, -1, 0, -1, 1, 1, 0, 1, 2] }), { premium: true });
fx('posteriser', 'Réduit les couleurs façon affiche', (i) => i.png({ palette: true, colours: 6 }), { premium: true, format: 'png' });
fx('hdr', 'Rendu HDR approximatif', (i) => i.normalise().modulate({ saturation: 1.3 }).sharpen({ sigma: 1.5 }), { premium: true });
// Effets signature du bot
// Duo-ton : la luminance passe du ton sombre au ton clair (calculé pixel par pixel : fiable sur toutes les versions de sharp)
const hexRgb = (h) => [1, 3, 5].map((k) => parseInt(h.slice(k, k + 2), 16));
const duo = (dark, light) => async (i, s) => {
  const { data, info } = await i.clone().flatten({ background: '#ffffff' }).grayscale().normalise().raw().toBuffer({ resolveWithObject: true });
  const d = hexRgb(dark), l = hexRgb(light), out = Buffer.alloc(info.width * info.height * 3);
  for (let p = 0, q = 0; p < data.length; p += info.channels, q += 3) { const t = data[p] / 255; out[q] = d[0] + (l[0] - d[0]) * t; out[q + 1] = d[1] + (l[1] - d[1]) * t; out[q + 2] = d[2] + (l[2] - d[2]) * t; }
  return s(out, { raw: { width: info.width, height: info.height, channels: 3 } });
};
fx('spiderfy', 'Effet Spider-Verse : duo bleu nuit / rouge Spider + points de trame', async (i, s) => { const { width, height } = await i.clone().metadata(); const b = await (await duo('#0b1a4a', '#ff3b3b')(i, s)).modulate({ saturation: 1.2 }).jpeg().toBuffer(); const dots = Buffer.from(`<svg width="${width}" height="${height}"><defs><pattern id="p" width="9" height="9" patternUnits="userSpaceOnUse"><circle cx="4.5" cy="4.5" r="1.4" fill="#000" fill-opacity="0.22"/></pattern></defs><rect width="100%" height="100%" fill="url(#p)"/></svg>`); return s(b).composite([{ input: dots }]); }, { sub: 'Signature', aliases: ['spiderverse'] });
fx('venomfy', 'Duo noir / vert toxique', duo('#050805', '#3ddc84'), { sub: 'Signature' });
fx('neonfy', 'Duo violet profond / rose néon', duo('#12062e', '#ff2bd6'), { sub: 'Signature' });
fx('clownfy', 'Ajoute un nez de clown rouge et des confettis', async (i, s) => {
  const { width, height } = await i.clone().metadata(), r = Math.round(Math.min(width, height) * 0.07), cx = width / 2, cy = height * 0.5;
  const conf = Array.from({ length: 40 }, () => `<rect x="${Math.random() * width}" y="${Math.random() * height}" width="${r * 0.35}" height="${r * 0.7}" fill="${['#ff3b3b', '#ffd23f', '#3ddc84', '#20e3ff', '#ff2bd6'][Math.floor(Math.random() * 5)]}" transform="rotate(${Math.random() * 360} ${Math.random() * width} ${Math.random() * height})"/>`).join('');
  return i.composite([{ input: Buffer.from(`<svg width="${width}" height="${height}">${conf}<circle cx="${cx}" cy="${cy}" r="${r}" fill="#e8252b" stroke="#8c0f14" stroke-width="${r * 0.08}"/><circle cx="${cx - r * 0.3}" cy="${cy - r * 0.3}" r="${r * 0.28}" fill="#fff" fill-opacity="0.55"/></svg>`) }]);
}, { sub: 'Signature', aliases: ['nezrouge'] });

// ---------- Géométrie ----------
fx('miroir', 'Miroir (h = gauche/droite, v = haut/bas)', (i, s, c) => (/^v/i.test(c.args[0] || '') ? i.flip() : i.flop()), { sub: 'Géométrie', usage: '[h|v] image' });
fx('rotation', 'Rotation (90, 180, 270 ou angle libre)', (i, s, c) => i.rotate(parseNum(c.args[0]) || 90, { background: '#000000' }), { sub: 'Géométrie', usage: '[degrés] image' });
fx('largeur', 'Redimensionne à une largeur en pixels', (i, s, c) => i.resize({ width: n(c, 800, 32, 4000) }), { sub: 'Géométrie', usage: '[pixels] image' });
fx('recadrer', 'Recadre : carre, 16:9, 4:5, 9:16, 3:2', (i, s, c) => { const R = { carre: [1000, 1000], '16:9': [1280, 720], '4:5': [1080, 1350], '9:16': [1080, 1920], '3:2': [1200, 800] }[(c.args[0] || 'carre').toLowerCase()] || [1000, 1000]; return i.resize(R[0], R[1], { fit: 'cover' }); }, { sub: 'Géométrie', usage: '[format] image' });
fx('bordure', 'Ajoute un cadre (épaisseur et couleur)', (i, s, c) => { const b = n(c, 24, 2, 200); return i.extend({ top: b, bottom: b, left: b, right: b, background: /^#?[0-9a-f]{6}$/i.test(c.args[1] || '') ? '#' + c.args[1].replace('#', '') : '#ffffff' }); }, { sub: 'Géométrie', usage: '[px] [couleur hex] image' });
fx('rond', 'Découpe en cercle (PNG transparent)', async (i) => { const { width, height } = await i.clone().metadata(), d = Math.min(width, height); return i.resize(d, d, { fit: 'cover' }).composite([{ input: Buffer.from(`<svg width="${d}" height="${d}"><circle cx="${d / 2}" cy="${d / 2}" r="${d / 2}"/></svg>`), blend: 'dest-in' }]); }, { sub: 'Géométrie', format: 'png' });
fx('arrondi', 'Coins arrondis (PNG transparent)', async (i) => { const { width, height } = await i.clone().metadata(); return i.composite([{ input: Buffer.from(`<svg width="${width}" height="${height}"><rect width="${width}" height="${height}" rx="${Math.round(Math.min(width, height) * 0.12)}"/></svg>`), blend: 'dest-in' }]); }, { sub: 'Géométrie', format: 'png' });

// ---------- Texte sur image ----------
fx('legende', 'Ajoute une légende en bas de l’image', async (i, s, c) => { const { width, height } = await i.clone().metadata(), size = Math.max(22, Math.round(width / 13)), lines = wrap(c.text || '…', Math.max(8, Math.floor(width / (size * 0.62)))); const y = height - 24 - (lines.length - 1) * size * 1.15; return i.composite([{ input: textSvg({ width, height, lines, size, x: width / 2, y }) }]); }, { sub: 'Texte', usage: 'texte (sur une image)', aliases: ['caption'] });
fx('meme', 'Mème classique : texte du haut | texte du bas', async (i, s, c) => { const { width, height } = await i.clone().metadata(), [top, bot] = (c.text || '').split('|').map((x) => x.trim().toUpperCase()), size = Math.max(26, Math.round(width / 11)), per = Math.max(8, Math.floor(width / (size * 0.66))); const layers = []; if (top) layers.push({ input: textSvg({ width, height, lines: wrap(top, per), size, x: width / 2, y: size * 1.15 }) }); if (bot) { const L = wrap(bot, per); layers.push({ input: textSvg({ width, height, lines: L, size, x: width / 2, y: height - 22 - (L.length - 1) * size * 1.15 }) }); } return layers.length ? i.composite(layers) : i; }, { sub: 'Texte', usage: 'haut | bas (sur une image)' });
fx('filigrane', 'Ajoute ta signature en bas à droite', async (i, s, c) => { const { width, height } = await i.clone().metadata(), size = Math.max(16, Math.round(width / 28)); return i.composite([{ input: textSvg({ width, height, lines: [c.text || '🕷 Spider le Clown'.replace('🕷 ', '')], size, x: width - 16, y: height - 18, anchor: 'end', fill: '#ffffff', strokeWidth: 3 }) }]); }, { sub: 'Texte', premium: true, usage: 'texte (sur une image)' });
I('texteimage', { sub: 'Texte', desc: 'Crée une affiche à partir d’un texte', usage: 'texte', run: async (c) => {
  try {
    const t = (c.text || c.quotedText || '').slice(0, 220); if (!t) return c.reply(MSG.args);
    const s = await sharp(), lines = wrap(t, 20), size = 64, h = Math.max(500, 220 + lines.length * size * 1.25), th = (await import('../lib/theme.js')).theme().colors;
    const bg = Buffer.from(`<svg width="1000" height="${h}"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${th.b}"/><stop offset="1" stop-color="#000"/></linearGradient></defs><rect width="100%" height="100%" fill="url(#g)"/><rect x="0" y="0" width="14" height="${h}" fill="${th.a}"/></svg>`);
    const out = await s(bg).composite([{ input: textSvg({ width: 1000, height: h, lines, size, x: 80, y: 150, anchor: 'start', stroke: '#000', strokeWidth: 0 }) }]).png().toBuffer();
    await c.send({ image: out, caption: ok() });
  } catch (e) { await c.reply(`${err()}\n_${e.message.slice(0, 160)}_`); }
} });
I('qrcode', { sub: 'Texte', aliases: ['qr'], desc: 'Génère un QR code', usage: 'texte ou lien', run: async (c) => {
  const t = c.text || c.quotedText; if (!t) return c.reply(MSG.args);
  const QR = (await import('qrcode')).default; await c.send({ image: await QR.toBuffer(t.slice(0, 900), { width: 700, margin: 2 }), caption: '🔳 ' + t.slice(0, 100) });
} });

// ---------- Formats et infos ----------
for (const f of ['png', 'jpg', 'webp']) fx('vers' + f, `Convertit en ${f.toUpperCase()}`, (i) => i, { sub: 'Formats', format: f === 'jpg' ? 'jpeg' : f });
I('infoimage', { sub: 'Formats', desc: 'Dimensions, format et poids de l’image', run: async (c) => {
  const m = await c.media(['image', 'sticker']); if (!m) return c.reply(MSG.media);
  try { const s = await meta(m.buffer); c.reply(card('🖼️', 'Image', [kv('Taille', `${s.width}×${s.height}px`), kv('Format', s.format), kv('Poids', (m.buffer.length / 1024).toFixed(1) + ' Ko'), kv('Transparence', s.hasAlpha ? 'oui' : 'non'), kv('Orientation EXIF', s.orientation || '—')])); } catch (e) { c.reply(`${err()}\n_${e.message.slice(0, 120)}_`); }
} });
I('palette', { sub: 'Formats', aliases: ['couleurs'], desc: 'Les 5 couleurs dominantes de l’image', run: async (c) => {
  const m = await c.media(['image', 'sticker']); if (!m) return c.reply(MSG.media);
  try {
    const img = await open(m.buffer), { data } = await img.resize(48, 48, { fit: 'cover' }).removeAlpha().raw().toBuffer({ resolveWithObject: true });
    const buckets = {};
    for (let p = 0; p < data.length; p += 3) { const k = [data[p], data[p + 1], data[p + 2]].map((v) => Math.round(v / 40) * 40).join(','); buckets[k] = (buckets[k] || 0) + 1; }
    const top = Object.entries(buckets).sort((a, b) => b[1] - a[1]).slice(0, 5).map(([k, v]) => ({ rgb: k.split(',').map((x) => Math.min(255, +x)), pct: Math.round((v / (data.length / 3)) * 100) }));
    const hex = (r) => '#' + r.map((v) => v.toString(16).padStart(2, '0')).join('');
    const s = await sharp(), sw = await s({ create: { width: 500, height: 100, channels: 3, background: '#fff' } }).composite(top.map((t, k) => ({ input: { create: { width: 100, height: 100, channels: 3, background: { r: t.rgb[0], g: t.rgb[1], b: t.rgb[2] } } }, left: k * 100, top: 0 }))).png().toBuffer();
    await c.send({ image: sw, caption: top.map((t) => `${hex(t.rgb)} · ${t.pct} %`).join('\n') });
  } catch (e) { c.reply(`${err()}\n_${e.message.slice(0, 120)}_`); }
} });
