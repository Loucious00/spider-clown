import { cmd } from '../lib/core.js';
import { ask, once, persona, remember, history, forget, providers, imageUrl } from '../lib/ai.js';
import { fetchBuffer } from '../lib/net.js';
import { chatLog } from '../lib/engine.js';
import { MSG, err, wait, ok } from '../lib/theme.js';
import { card, kv } from '../lib/ui.js';
import { first, clamp } from '../lib/helpers.js';

const I = (name, o) => cmd({ cat: 'ia', ...o, name });
const cool = new Map();
// Limite de cadence : 1 requête IA toutes les 3 s par personne
const tooFast = (c) => { const k = c.num, n = Date.now(); if (!c.isOwner && n - (cool.get(k) || 0) < 3000) return true; cool.set(k, n); return false; };
const input = (c) => c.text || c.quotedText || '';
const safe = (fn) => async (c) => { try { await fn(c); } catch (e) { await c.reply(`${err()}\n_${String(e.message).slice(0, 220)}_`); } };

// ---------- Discussion ----------
I('ia', { sub: 'Discussion', aliases: ['ai', 'gpt', 'spider', 'chat'], desc: 'Discute avec Spider (mémoire par conversation)', usage: 'question (ou réponse à un message)', run: safe(async (c) => {
  const q = c.text, ctx = c.quotedText;
  if (!q && !ctx) return c.reply(MSG.args);
  if (tooFast(c)) return;
  const key = c.jid;
  const prompt = ctx && q ? `Message cité : « ${first(ctx, 600)} »\n\n${q}` : q || ctx;
  const msgs = [...history(key), { role: 'user', content: prompt }];
  const r = await ask(msgs);
  remember(key, 'user', prompt); remember(key, 'assistant', r.text);
  await c.reply(r.text);
}) });
I('iaoubli', { sub: 'Discussion', aliases: ['iareset', 'oublie'], desc: 'Efface la mémoire de la conversation avec l’IA', run: (c) => { forget(c.jid); c.reply(ok() + '\n🧠 Mémoire effacée.'); } });
I('iapersona', { sub: 'Discussion', owner: true, desc: 'Change la personnalité de l’IA (reset pour revenir au clown)', usage: 'texte | reset', run: (c) => {
  if (!c.text) return c.reply(card('🧠', 'Personnalité actuelle', [first(persona(), 500)], 'Change : .iapersona <texte> · .iapersona reset'));
  c.db.data.global.aiPersona = /^reset$/i.test(c.text) ? '' : c.text.slice(0, 1500); c.db.save(); forget(c.jid); c.reply(ok());
} });
I('iastatut', { sub: 'Discussion', aliases: ['iainfo'], desc: 'Fournisseurs d’IA actifs', run: (c) => c.reply(card('🧠', 'Cerveaux disponibles', [kv('Ordre', providers().join(' → ')), '', 'Sans clé : Pollinations (gratuit).', 'Ajoute ANTHROPIC_API_KEY, OPENAI_API_KEY ou GEMINI_API_KEY pour un meilleur cerveau (voir README).'])) });

// ---------- Textes ----------
const task = (name, desc, instruction, extra = {}) => I(name, { sub: extra.sub || 'Textes', desc, usage: extra.usage || 'texte (ou réponse)', premium: !!extra.premium, run: safe(async (c) => {
  const t = input(c); if (!t) return c.reply(MSG.args); if (tooFast(c)) return;
  await c.reply(await once(typeof instruction === 'function' ? instruction(c) : instruction, t, { system: 'Tu es un assistant de rédaction précis. Réponds uniquement avec le résultat demandé, en français sauf consigne contraire, sans introduction ni commentaire.' }));
}) });
task('resumer', 'Résume un texte long', 'Résume ce texte en 5 points courts maximum :', { aliases: [] });
task('corriger', 'Corrige l’orthographe et la grammaire', 'Corrige l’orthographe, la grammaire et la ponctuation de ce texte sans changer le sens ni le ton. Renvoie seulement le texte corrigé :');
task('reformuler', 'Reformule un texte (ton optionnel : pro, drôle, court…)', (c) => `Reformule ce texte${c.args[0] && !c.quotedText ? '' : ''} de façon claire et agréable. Ton demandé : ${c.args.find((a) => /^(pro|drole|drôle|court|poli|amical|formel|poetique|poétique)$/i.test(a)) || 'naturel'}. Renvoie seulement le texte :`, { usage: '[ton] texte' });
task('expliquer', 'Explique simplement un concept ou un texte', 'Explique simplement, avec un exemple concret, comme à un ami curieux :');
task('traduire', 'Traduit vers la langue demandée (par défaut : français)', (c) => `Traduis ce texte vers ${c.args[0] && c.args[0].length <= 12 && !c.quotedText ? c.args[0] : 'le français'} (si la première ligne commence par un nom de langue, c’est la langue cible). Renvoie seulement la traduction :`, { sub: 'Textes', usage: 'langue texte (ou réponse)' });
task('code', 'Génère du code (ou explique/corrige celui que tu cites)', 'Tu es développeur expert. Réponds avec du code propre et très peu d’explications, dans un bloc de code. Demande :', { sub: 'Code', usage: 'ce que tu veux coder' });
task('idee', 'Trouve 8 idées sur un sujet', 'Donne 8 idées originales et concrètes sur ce sujet, une par ligne, avec un emoji :', { sub: 'Créativité', usage: 'sujet' });
task('recette', 'Recette rapide d’un plat ou avec des ingrédients', 'Donne une recette simple : ingrédients (liste) puis étapes numérotées, pour :', { sub: 'Vie pratique', usage: 'plat ou ingrédients' });
task('horoscope', 'Horoscope fantaisiste du jour pour un signe', 'Écris un horoscope du jour drôle et bienveillant (5 lignes max) pour le signe :', { sub: 'Créativité', usage: 'signe' });
task('histoire', 'Mini-histoire sur un thème', 'Écris une histoire drôle de 10 lignes maximum, originale, sur ce thème :', { sub: 'Créativité', usage: 'thème', premium: true });
task('slogan', 'Slogans accrocheurs pour un projet', 'Invente 6 slogans courts et percutants pour :', { sub: 'Créativité', usage: 'produit ou projet' });
task('message', 'Rédige un message (SMS, mail, excuse…) prêt à envoyer', 'Rédige un message prêt à envoyer (court, naturel) pour cette situation :', { sub: 'Vie pratique', usage: 'situation' });

I('resumegroupe', { sub: 'Groupe', aliases: ['resumechat', 'rattrapage'], desc: 'Résume les derniers messages du chat (ce que j’ai vu passer)', usage: '[nombre, 20-200]', run: safe(async (c) => {
  if (tooFast(c)) return;
  const n = clamp(Number(c.args[0]) || 80, 20, 200), log = (chatLog.get(c.jid) || []).filter((l) => !/^[.!/]/.test(l.text)).slice(-n);
  if (log.length < 8) return c.reply('🕸️ Je n’ai pas encore vu assez de messages ici (il faut que le bot soit allumé pendant la discussion).');
  const txt = log.map((l) => `${l.name || '+' + l.who}: ${l.text}`).join('\n');
  await c.reply(card('📰', 'Ce que tu as raté', [await once('Résume cette conversation de groupe en 6 points maximum : sujets, décisions, qui a dit quoi d’important, ambiance. Style vivant.', txt)], `${log.length} messages analysés`));
}) });

// ---------- Vision ----------
async function imageOf(c) { const m = await c.media(['image', 'sticker']); if (!m) throw new Error('Envoie ou réponds à une image.'); let buf = m.buffer, mime = m.mime || 'image/jpeg'; if (m.kind === 'sticker' || mime.includes('webp')) { const { sharp } = await import('../lib/img.js'); buf = await (await sharp())(buf, { failOn: 'none' }).png().toBuffer(); mime = 'image/png'; } return { buffer: buf, mime }; }
I('vision', { sub: 'Vision', aliases: ['decrireimage', 'analyse'], desc: 'Décrit une image ou répond à une question sur elle', usage: 'image + [question]', run: safe(async (c) => {
  if (tooFast(c)) return; const im = await imageOf(c);
  const r = await ask([{ role: 'user', content: c.text || 'Décris précisément cette image, puis ajoute une remarque drôle.' }], { images: [im] });
  await c.reply(r.text);
}) });
I('ocr', { sub: 'Vision', aliases: ['lireimage'], desc: 'Extrait le texte d’une image', usage: 'image', run: safe(async (c) => {
  if (tooFast(c)) return; const im = await imageOf(c);
  const r = await ask([{ role: 'user', content: 'Recopie fidèlement tout le texte visible dans cette image, sans commentaire. S’il n’y en a pas, réponds « Aucun texte ».' }], { images: [im], system: 'Tu es un OCR précis.' });
  await c.reply(r.text);
}) });
I('quiestce', { sub: 'Vision', aliases: ['objet'], desc: 'Identifie l’objet, l’animal, la plante ou le lieu sur la photo', usage: 'image', run: safe(async (c) => {
  if (tooFast(c)) return; const im = await imageOf(c);
  const r = await ask([{ role: 'user', content: 'Identifie ce qui apparaît (objet, animal, plante, monument, plat…). Donne le nom, 2-3 faits utiles. Ne tente jamais d’identifier une personne réelle d’après son visage.' }], { images: [im] });
  await c.reply(r.text);
}) });

// ---------- Images générées ----------
const STYLES = {
  imagine: ['', 'Génère une image depuis un texte', false],
  imagineanime: ['anime style, vibrant colors, detailed illustration, ', 'Image style anime', false],
  imaginecomic: ['comic book style, Spider-Verse inspired, halftone dots, bold ink lines, ', 'Image style comics Spider-Verse', false],
  imaginerealiste: ['ultra realistic photo, 8k, natural light, ', 'Image photoréaliste', true],
  imaginepixel: ['pixel art, 16-bit, retro game sprite sheet style, ', 'Image pixel art', false],
  imaginelogo: ['minimal vector logo, flat design, white background, ', 'Logo vectoriel', true],
  imagine3d: ['3D render, pixar style, soft lighting, ', 'Image 3D façon Pixar', true],
  imaginesticker: ['die-cut sticker, thick white border, cartoon, ', 'Image façon sticker', false],
};
for (const [name, [pre, desc, prem]] of Object.entries(STYLES)) {
  I(name === 'imagine' ? 'iaimage' : name, { sub: 'Images', aliases: name === 'imagine' ? ['imagine', 'dessine'] : [], premium: prem, desc, usage: 'description', run: safe(async (c) => {
    const t = input(c); if (!t) return c.reply(MSG.args); if (tooFast(c)) return;
    await c.reply(wait());
    // L'IA traduit/enrichit le prompt en anglais pour de meilleurs résultats (si elle répond)
    let prompt = t;
    try { prompt = await once('Traduis et enrichis cette idée en un prompt d’image en anglais (une phrase, 30 mots max). Renvoie uniquement le prompt :', t); } catch {}
    let lastErr;
    for (let k = 0; k < 2; k++) {
      try {
        const { buffer } = await fetchBuffer(imageUrl(pre + prompt), { maxMB: 12, timeout: 90000 });
        return await c.send({ image: buffer, caption: `🎨 ${first(t, 120)}` });
      } catch (e) { lastErr = e; }
    }
    throw new Error('Le générateur d’images ne répond pas (' + lastErr.message + '). Réessaie dans un instant.');
  }) });
}
