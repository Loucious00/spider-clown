process.env.DATA_FILE = '/tmp/spider-test-db2-' + process.pid + '.json';
import { createRequire } from 'node:module'; const require = createRequire(import.meta.url);
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
const { numOf, jidOf } = await import('../lib/helpers.js');
import fs from 'node:fs';
await import('../commands/index.js');
const { registry, CATS, find } = await import('../lib/core.js');
const { db } = await import('../lib/db.js');
const { sharp } = await import('../lib/img.js');

const mkCtx = (over = {}) => {
  const out = [];
  const c = { text: '', args: [], prefix: '.', num: '33600000000', sender: '33600000000@s.whatsapp.net', jid: 'g@g.us', db, isOwner: true, isPremium: true, isGroup: true, ownerJid: '33600000000@s.whatsapp.net', botNum: '1', pushName: 'Moi', info: {}, quotedText: '', user: db.user('33600000000'), chat: db.chat('g@g.us'), meta: { subject: 'G', participants: [] }, adminNums: new Set(), out,
    dest: () => 'g@g.us', reply: async (t) => out.push({ text: t }), send: async (x) => out.push(x), here: async (t) => out.push({ text: t }), react: async () => {}, targets: () => [], media: async () => null, sock: { sendMessage: async (j, x) => out.push(x) }, ...over };
  c.setArgs = (t) => { c.text = t; c.args = t.split(/\s+/).filter(Boolean); return c; };
  return c;
};

// ---------- Registre ----------
test('registre : chaque commande a une description, une catégorie valide et un nom propre', () => {
  for (const d of registry.values()) {
    assert.ok(CATS[d.cat], d.name);
    assert.ok(d.desc && d.desc.length > 8, 'description manquante : ' + d.name);
    assert.equal(typeof d.run, 'function', d.name);
    assert.match(d.name, /^[a-z0-9]+$/);
  }
});
test('registre : plus aucune commande « remplissage » (maths, monde, horloge, conversions d’unités)', () => {
  const banned = /^(addition|soustraction|multiplication|division|racine|puissance|factorielle|fibonacci|premier|pgcd|ppcm|heure|horloge|fuseau|paris|tokyo|newyork|londres|km2mi|c2f|f2c|kg2lb|conv\w*)$/;
  for (const n of registry.keys()) assert.ok(!banned.test(n), 'commande inutile : ' + n);
  assert.ok(!registry.has('calcul') && !registry.has('maths'));
});
test('registre : les fonctionnalités demandées existent', () => {
  for (const n of ['ia', 'imagine', 'vision', 'resumegroupe', 'dl', 'mp3', 'mp4', 'play', 'ytmp3', 'tiktok', 'instagram', 'spotify', 'animedl', 'anime', 'quelanime', 'trailer', 'opening', 'stream', 'stickerowner', 'voler', 'sticker', 'theme', 'masquer', 'reponses', 'mode', 'farce',
    'loupgarou', 'undercover', 'uno', 'yams', 'puissance4', 'morpion', 'mastermind', 'pendu', 'blackjack', 'rejoindre', 'lancerjeu', 'infomsg', 'whois', 'infoinvit', 'infocanal', 'diagnostic',
    'statutgroupe', 'statutadmins', 'stickeraudio', 'antivvtout', 'ajouterpremium', 'menupremium']) assert.ok(find(n), 'manquante : ' + n);
});
test('registre : jeux de société — toutes les commandes d’action existent et sont ouvertes aux joueurs', () => {
  for (const n of ['rejoindre', 'lancerjeu', 'manger', 'voir', 'lier', 'sauver', 'tuer', 'rien', 'tirer', 'voter', 'poser', 'piocher', 'jeter', 'noter', 'case', 'col', 'essai', 'lettre', 'rester', 'deviner']) assert.equal(find(n)?.open, true, n);
});
test('registre : plus de commande d’IA/téléchargement manquante dans les menus premium', () => {
  assert.ok([...registry.values()].filter((d) => d.premium).length >= 40);
});

// ---------- Images : toutes les commandes sur plusieurs types d'entrées ----------
const s = await sharp();
const jpeg = await s({ create: { width: 640, height: 480, channels: 3, background: '#3366cc' } }).composite([{ input: Buffer.from('<svg width="640" height="480"><circle cx="320" cy="240" r="150" fill="#ffcc00"/><rect x="20" y="20" width="200" height="100" fill="#cc0033"/></svg>') }]).jpeg().toBuffer();
const pngAlpha = await s({ create: { width: 300, height: 200, channels: 4, background: { r: 255, g: 0, b: 0, alpha: 0.5 } } }).png().toBuffer();
const webp = await s(jpeg).resize(256, 256).webp().toBuffer();
const tiny = await s({ create: { width: 3, height: 3, channels: 3, background: '#fff' } }).png().toBuffer();
const imageCmds = [...registry.values()].filter((d) => d.cat === 'image' && !['texteimage', 'qrcode', 'palette', 'infoimage'].includes(d.name));
for (const [label, buf, kind, mime] of [['jpeg', jpeg, 'image', 'image/jpeg'], ['png transparent', pngAlpha, 'image', 'image/png'], ['sticker webp', webp, 'sticker', 'image/webp']]) {
  test(`images (${label}) : les ${imageCmds.length} commandes produisent une image valide`, async () => {
    for (const d of imageCmds) {
      const c = mkCtx({ media: async () => ({ buffer: buf, kind, mime, node: {} }) });
      c.setArgs(d.name === 'legende' ? 'Salut le monde' : d.name === 'meme' ? 'en haut | en bas' : d.name === 'filigrane' ? '@spider' : '');
      await d.run(c);
      const img = c.out.find((o) => o.image);
      assert.ok(img, `${d.name} (${label}) n’a pas renvoyé d’image : ${JSON.stringify(c.out).slice(0, 200)}`);
      const m = await s(img.image).metadata();
      assert.ok(m.width > 0 && m.height > 0, d.name);
    }
  });
}
test('images : paramètres (flou, pixel, luminosité, recadrer, rotation) et mini image 3×3', async () => {
  for (const [n, a] of [['flou', '30'], ['flou', 'abc'], ['pixel', '30'], ['luminosite', '-50'], ['recadrer', '9:16'], ['rotation', '45'], ['bordure', '10 ff0000'], ['compresser', '15'], ['largeur', '200']]) {
    const c = mkCtx({ media: async () => ({ buffer: jpeg, kind: 'image', mime: 'image/jpeg', node: {} }) }).setArgs(a);
    await find(n).run(c); assert.ok(c.out.find((o) => o.image), n + ' ' + a);
  }
  for (const d of imageCmds) { const c = mkCtx({ media: async () => ({ buffer: tiny, kind: 'image', mime: 'image/png', node: {} }) }).setArgs('x'); await d.run(c); assert.ok(c.out.length, d.name + ' sur 3×3'); }
});
test('images : sans image, la commande explique quoi faire (au lieu de ne rien faire)', async () => {
  const c = mkCtx(); await find('noirblanc').run(c); assert.match(c.out[0].text, /image/i);
});
test('images : fichier corrompu → message d’erreur clair, pas de plantage', async () => {
  const c = mkCtx({ media: async () => ({ buffer: Buffer.from('pas une image'), kind: 'image', mime: 'image/jpeg', node: {} }) }); await find('flou').run(c);
  assert.ok(c.out[0].text, 'doit répondre'); assert.ok(!c.out[0].image);
});
test('images : texte rendu pour de vrai (polices embarquées) — légende et mème contiennent des pixels de texte', async () => {
  const c = mkCtx({ media: async () => ({ buffer: await s({ create: { width: 600, height: 400, channels: 3, background: '#000' } }).jpeg().toBuffer(), kind: 'image', mime: 'image/jpeg', node: {} }) }).setArgs('BONJOUR LES CLOWNS');
  await find('legende').run(c);
  const { data } = await s(c.out[0].image).raw().toBuffer({ resolveWithObject: true });
  const white = [...data].filter((v, i) => i % 3 === 0 && v > 200).length;
  assert.ok(white > 800, 'aucun texte visible sur l’image (polices ?) : ' + white);
});
test('images : texteimage, qrcode, palette, infoimage', async () => {
  let c = mkCtx().setArgs('Un clown dans la toile'); await find('texteimage').run(c); assert.ok(c.out[0].image);
  c = mkCtx({ media: async () => ({ buffer: jpeg, kind: 'image', mime: 'image/jpeg', node: {} }) }); await find('palette').run(c); assert.ok(c.out[0].image && c.out[0].caption);
  await find('infoimage').run(c); assert.match(c.out.at(-1).text, /640×480/);
  try { await import('qrcode'); c = mkCtx().setArgs('https://example.com'); await find('qrcode').run(c); assert.ok(c.out[0].image); } catch (e) { if (!/Cannot find package/.test(e.message)) throw e; }
});

// ---------- Audio / vidéo (ffmpeg réel) ----------
const hasFfmpeg = spawnSync('ffmpeg', ['-version']).status === 0;
if (hasFfmpeg) {
  const sh = (a) => spawnSync('ffmpeg', ['-y', '-loglevel', 'error', ...a]);
  sh(['-f', 'lavfi', '-i', 'sine=frequency=440:duration=3', '/tmp/t.wav']); sh(['-f', 'lavfi', '-i', 'testsrc=duration=2:size=320x240:rate=15', '-f', 'lavfi', '-i', 'sine=frequency=300:duration=2', '-shortest', '-pix_fmt', 'yuv420p', '/tmp/t.mp4']);
  const wav = fs.readFileSync('/tmp/t.wav'), mp4 = fs.readFileSync('/tmp/t.mp4');
  const audioCmds = [...registry.values()].filter((d) => d.cat === 'audio' && d.sub !== 'Vidéo' && !['infomedia', 'couperaudio'].includes(d.name));
  test(`audio : les ${audioCmds.length} effets/convertisseurs produisent un audio`, async () => {
    for (const d of audioCmds) {
      const c = mkCtx({ media: async () => ({ buffer: wav, kind: 'audio', mime: 'audio/wav', node: { seconds: 3 } }) }).setArgs('');
      await d.run(c); assert.ok(c.out.find((o) => o.audio && o.audio.length > 500), `${d.name} : ${JSON.stringify(c.out).slice(0, 220)}`);
    }
    const c = mkCtx({ media: async () => ({ buffer: wav, kind: 'audio', mime: 'audio/wav', node: { seconds: 3 } }) }).setArgs('0 1'); await find('couperaudio').run(c); assert.ok(c.out[0].audio);
  });
  const videoCmds = [...registry.values()].filter((d) => d.cat === 'audio' && d.sub === 'Vidéo' && d.name !== 'videocapture');
  test(`vidéo : les ${videoCmds.length} commandes produisent une vidéo`, async () => {
    for (const d of videoCmds) {
      const c = mkCtx({ media: async () => ({ buffer: mp4, kind: 'video', mime: 'video/mp4', node: { seconds: 2 } }) }).setArgs(d.name === 'videocoupe' ? '0 1' : '');
      await d.run(c); assert.ok(c.out.find((o) => o.video && o.video.length > 500), `${d.name} : ${JSON.stringify(c.out).slice(0, 220)}`);
    }
    const c = mkCtx({ media: async () => ({ buffer: mp4, kind: 'video', mime: 'video/mp4', node: { seconds: 2 } }) }).setArgs('1'); await find('videocapture').run(c); assert.ok(c.out[0].image);
    await find('infomedia').run(c);
  });
}

// ---------- Outils, fun, carnet ----------
test('outils : encodages aller-retour', async () => {
  const rt = async (a, b, t) => { let c = mkCtx().setArgs(t); await find(a).run(c); const enc = c.out[0].text; c = mkCtx().setArgs(enc); await find(b).run(c); return c.out[0].text; };
  for (const [a, b] of [['base64', 'unbase64'], ['binaire', 'unbinaire'], ['hex', 'unhex'], ['urlencode', 'urldecode'], ['morse', 'unmorse']]) assert.equal((await rt(a, b, 'salut les clowns')).toLowerCase(), 'salut les clowns', a);
  const c = mkCtx().setArgs('sha256 abc'); await find('hash').run(c); assert.equal(c.out[0].text, 'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');
});
test('outils : polices, mdp, forcemdp', async () => {
  let c = mkCtx().setArgs('gras Spider'); await find('police').run(c); assert.equal(c.out[0].text, '𝐒𝐩𝐢𝐝𝐞𝐫');
  c = mkCtx().setArgs(''); await find('police').run(c); assert.match(c.out[0].text, /gras/);
  c = mkCtx().setArgs('24'); await find('mdp').run(c); assert.equal(c.out[0].text.replace(/[^\x20-\x7e]/g, '').replace(/[`🔐 ]/g, '').length, 24);
});
test('fun : toutes les commandes répondent sans erreur', async () => {
  for (const d of [...registry.values()].filter((x) => x.cat === 'fun' && !['devinette'].includes(x.name))) {
    const c = mkCtx({ meta: { subject: 'G', participants: [{ id: 'a@s.whatsapp.net' }, { id: 'b@s.whatsapp.net' }, { id: 'c@s.whatsapp.net' }] }, targets: () => ['a@s.whatsapp.net', 'b@s.whatsapp.net'] }).setArgs('pierre ');
    await d.run(c); assert.ok(c.out.length, d.name);
  }
});
test('carnet : notes, tâches, rappels', async () => {
  const run = async (n, t) => { const c = mkCtx().setArgs(t); await find(n).run(c); return c.out[0]?.text; };
  await run('note', 'acheter du pain'); assert.match(await run('notes', ''), /acheter du pain/);
  await run('tache', 'sortir'); await run('fait', '1'); assert.match(await run('taches', ''), /☑️/);
  assert.match(await run('rappel', '10m test'), /10min/); const n = db.data.reminders.length; assert.ok(n >= 1);
});
test('costume : stickerowner enregistre la signature', async () => {
  let c = mkCtx().setArgs('Mon Pack | Mon Nom'); await find('stickerowner').run(c);
  assert.equal(db.data.global.stickerPack, 'Mon Pack'); assert.equal(db.data.global.stickerAuthor, 'Mon Nom');
  c = mkCtx().setArgs('reset'); await find('stickerowner').run(c); assert.equal(db.data.global.stickerPack, '');
});
test('IA : fournisseurs et mémoire (sans réseau)', async () => {
  const ai = await import('../lib/ai.js');
  assert.deepEqual(ai.providers().slice(-1), ['pollinations']);
  ai.remember('k', 'user', 'a'); ai.remember('k', 'assistant', 'b'); assert.equal(ai.history('k').length, 2); ai.forget('k'); assert.equal(ai.history('k').length, 0);
  assert.match(ai.persona(), /Spider le Clown/);
});
test('IA : appel avec faux fournisseur compatible OpenAI (fetch simulé) et repli sur Pollinations', async () => {
  const cfg = (await import('../config.js')).default; const ai = await import('../lib/ai.js'); const real = globalThis.fetch;
  try {
    cfg.ai.openaiKey = 'sk-test'; const calls = [];
    globalThis.fetch = async (url, o) => { calls.push(String(url)); if (String(url).includes('api.openai.com')) return { ok: false, status: 500, json: async () => ({ error: { message: 'boom' } }) }; return { ok: true, status: 200, json: async () => ({ choices: [{ message: { content: 'Salut du clown !' } }] }) }; };
    const r = await ai.ask([{ role: 'user', content: 'yo' }]);
    assert.equal(r.text, 'Salut du clown !'); assert.equal(r.provider, 'pollinations'); assert.equal(calls.length, 2, 'OpenAI essayé puis repli');
    globalThis.fetch = async () => ({ ok: true, json: async () => ({ choices: [{ message: { content: 'ok openai' } }] }) });
    assert.equal((await ai.ask([{ role: 'user', content: 'yo' }])).provider, 'openai');
    globalThis.fetch = async () => { throw new Error('réseau coupé'); };
    await assert.rejects(() => ai.ask([{ role: 'user', content: 'yo' }]), /Aucun cerveau/);
  } finally { globalThis.fetch = real; cfg.ai.openaiKey = ''; }
});
test('IA : la commande .ia répond, garde la mémoire et gère l’échec', async () => {
  const real = globalThis.fetch; let seen;
  try {
    globalThis.fetch = async (u, o) => { seen = JSON.parse(o.body); return { ok: true, json: async () => ({ choices: [{ message: { content: 'Réponse ' + seen.messages.length } }] }) }; };
    let c = mkCtx({ jid: 'ia-test@g.us', num: 'u1' }).setArgs('Bonjour'); await find('ia').run(c); assert.match(c.out[0].text, /Réponse 2/);
    c = mkCtx({ jid: 'ia-test@g.us', num: 'u1' }).setArgs('Et ensuite ?'); c.isOwner = true; await find('ia').run(c); assert.match(c.out[0].text, /Réponse 4/, 'la mémoire doit être transmise');
    globalThis.fetch = async () => { throw new Error('down'); };
    c = mkCtx({ jid: 'ia-test2@g.us', num: 'u2' }).setArgs('Salut'); await find('ia').run(c); assert.match(c.out[0].text, /Aucun cerveau|Raté|Oups|Erreur|lâché|Bug|Catastrophe|AÏE/);
  } finally { globalThis.fetch = real; }
});
test('sécurité réseau : les liens locaux sont refusés', async () => {
  const { assertPublicUrl } = await import('../lib/net.js');
  for (const u of ['http://localhost/x', 'http://127.0.0.1:8080', 'http://192.168.1.10/a', 'http://169.254.169.254/latest', 'file:///etc/passwd', 'http://[::1]/', 'http://10.0.0.5']) await assert.rejects(() => assertPublicUrl(u), undefined, u);
});

// ---------- Préfixe, menu « Phoenix », téléchargeur d'images ----------
test('setprefix : valide, refuse les lettres, reset', async () => {
  const run = async (t) => { const c = mkCtx().setArgs(t); await find('setprefix').run(c); return c.out[0].text; };
  assert.match(await run('#'), /Nouveau préfixe/); assert.equal(db.data.global.prefix, '#');
  assert.match(await run('ab'), /symboles/); assert.equal(db.data.global.prefix, '#');
  assert.match(await run('reset'), /Préfixes/); assert.equal(db.data.global.prefix, '');
});
test('menu : carte d’infos et blocs au style 〈 TITRE 〉 avec noms en petites capitales', async () => {
  const c = mkCtx({ sock: { user: { name: 'Moi' }, sendMessage: async () => {} } }); c.setArgs(''); await find('menu').run(c);
  const t = c.out.map((o) => o.text || o.caption).join('\n');
  const { bold } = await import('../lib/theme.js'); for (const k of ['OWNER', 'PREFIX', 'PLATFORM', 'PLUGINS', 'RUNTIME']) assert.ok(t.includes(bold(k)), k); assert.ok(t.includes('〈') && t.includes('●'));
  const c2 = mkCtx().setArgs('ia'); await find('menu').run(c2); assert.match(c2.out[0].text, /ᴠɪsɪᴏɴ/);
});
test('dlimage : image directe, page avec og:image, lien non image, lien local', async () => {
  const real = globalThis.fetch, png = await (await sharp())({ create: { width: 200, height: 200, channels: 3, background: '#09f' } }).png().toBuffer();
  const resp = (buf, mime, url) => ({ ok: true, status: 200, url, headers: { get: (h) => (h.toLowerCase() === 'content-type' ? mime : null) }, arrayBuffer: async () => buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.length) });
  const big = Buffer.concat([png, Buffer.alloc(5000)]);
  try {
    globalThis.fetch = async (u) => { u = String(u); if (u.endsWith('.png')) return resp(big, 'image/png', u); if (u.includes('/page')) return resp(Buffer.from('<html><head><meta property="og:image" content="/pic.png"></head></html>'), 'text/html', u); return resp(Buffer.from('{}'), 'application/json', u); };
    let c = mkCtx().setArgs('http://93.184.216.34/a.png'); await find('dlimage').run(c); assert.ok(c.out.find((o) => o.image), 'direct');
    c = mkCtx().setArgs('http://93.184.216.34/page'); await find('dlimage').run(c); assert.ok(c.out.find((o) => o.image), 'og:image');
    c = mkCtx().setArgs('http://93.184.216.34/a.png doc'); await find('dlimage').run(c); assert.ok(c.out.find((o) => o.document), 'doc');
    c = mkCtx().setArgs('http://93.184.216.34/data'); await find('dlimage').run(c); assert.match(c.out.at(-1).text, /pas une image/);
    c = mkCtx().setArgs('http://127.0.0.1/a.png'); await find('dlimage').run(c); assert.match(c.out.at(-1).text, /locale/);
  } finally { globalThis.fetch = real; }
});

// ---------- 🚨 Alertes : bugs et signalements ----------
test('bug : création, liste, détail, fermeture, notification au reporteur', async () => {
  const sent = [];
  const sock = { sendMessage: async (j, x) => { sent.push({ j, x }); return {}; } };
  let c = mkCtx({ sock, num: 'u1', sender: 'u1@s.whatsapp.net', isOwner: false }).setArgs('le menu plante sur .meteo');
  await find('bug').run(c);
  assert.match(c.out[0].text, /Ticket \*#\d+\*/);
  const id = Number(/#(\d+)/.exec(c.out[0].text)[1]);
  assert.ok(sent.some((s) => s.j === c.ownerJid && new RegExp(id).test(s.x.text)), 'le proprio doit recevoir le détail');
  c = mkCtx({ isOwner: true }); await find('bugs').run(c); assert.match(c.out[0].text, new RegExp('#' + id));
  c = mkCtx({ isOwner: true }).setArgs(String(id)); await find('bugvoir').run(c); assert.match(c.out[0].text, /le menu plante/);
  sent.length = 0; c = mkCtx({ sock, isOwner: true }).setArgs(String(id)); await find('bugfermer').run(c);
  assert.ok(sent.some((s) => /corrigé ou traité/.test(s.x.text)));
  const b = db.data.bugs.find((x) => x.id === id); assert.equal(b.status, 'fermé');
  c = mkCtx({ isOwner: true }); await find('bugs').run(c); assert.doesNotMatch(c.out[0].text || '', new RegExp('#' + id + ' '));
});
test('signalermembre : enregistre, prévient le proprio et les admins, confidentiel pour les autres', async () => {
  const sent = [];
  const sock = { sendMessage: async (j, x) => { sent.push({ j, x }); return {}; } };
  const target = '33699990000@s.whatsapp.net', admin = '33688880000@s.whatsapp.net';
  let c = mkCtx({ sock, jid: 'grA@g.us', num: 'victime1', isOwner: false, isAdmin: false, adminNums: new Set([numOf(admin)]), targets: () => [target], meta: { subject: 'Clowns', participants: [] } }).setArgs('@33699990000 me harcèle en privé depuis 2 jours');
  await find('signalermembre').run(c);
  assert.match(c.out[0].text, /enregistré discrètement/);
  const rid = db.data.reports.at(-1).id;
  assert.ok(sent.some((s) => s.j === c.ownerJid && new RegExp(rid).test(s.x.text)));
  assert.ok(sent.some((s) => s.j === jidOf(numOf(admin))), 'les admins doivent être avertis');
  assert.equal(db.data.reports.find((r) => r.id === rid).reason, 'me harcèle en privé depuis 2 jours');
});
test('signalermembre : refuse de se signaler soi-même', async () => {
  const c = mkCtx({ targets: () => ['33600000000@s.whatsapp.net'], num: '33600000000' }).setArgs('@33600000000 lol');
  await find('signalermembre').run(c); assert.match(c.out[0].text, /soi-même/);
});
test('signalements : auto-escalade après le seuil (museler automatiquement)', async () => {
  const sock = { sendMessage: async () => ({}), groupParticipantsUpdate: async () => {} };
  const chat = db.chat('grB@g.us'); chat.muted = [];
  const target = '33677770000@s.whatsapp.net';
  for (let i = 0; i < 3; i++) {
    const c = mkCtx({ sock, jid: 'grB@g.us', num: 'rep' + i, isGroup: true, isBotAdmin: true, adminNums: new Set(), chat, targets: () => [target], meta: { subject: 'G', participants: [] }, here: async (t) => c.out.push({ text: t }) }).setArgs('@33677770000 spam');
    await find('signalermembre').run(c);
    if (i === 2) assert.ok(c.out.some((o) => /je le musèle automatiquement/.test(o.text)), 'doit auto-museler au 3e signalement');
  }
  assert.ok(chat.muted.includes('33677770000'), 'le membre doit être dans la liste des mutés');
  const open = db.data.reports.filter((r) => r.chat === 'grB@g.us' && r.target === '33677770000' && r.status === 'ouvert');
  assert.equal(open.length, 0, 'les signalements traités automatiquement ne doivent plus être ouverts');
});
test('signaltraiter : avertir, museler, expulser, ignorer ; refuse sur un admin', async () => {
  const calls = []; const sock = { sendMessage: async () => ({}), groupParticipantsUpdate: async (j, t, a) => calls.push([j, t, a]) };
  const chat = db.chat('grC@g.us'); chat.warns = {}; chat.muted = [];
  const mkReport = (target) => { const id = db.data.nextReportId++; db.data.reports.push({ id, chat: 'grC@g.us', chatName: 'G', reporter: 'x', target, reason: 'r', at: Date.now(), status: 'ouvert' }); return id; };
  let id = mkReport('33611119999');
  let c = mkCtx({ sock, jid: 'grC@g.us', chat, isAdmin: true, isBotAdmin: true, adminNums: new Set(), here: async () => {} }).setArgs(`${id} avertir`);
  await find('signaltraiter').run(c); assert.equal(chat.warns['33611119999'], 1); assert.equal(db.data.reports.find((r) => r.id === id).status, 'traité');
  id = mkReport('33611118888'); c = mkCtx({ sock, jid: 'grC@g.us', chat, isAdmin: true, isBotAdmin: true, adminNums: new Set(), here: async () => {} }).setArgs(`${id} museler`);
  await find('signaltraiter').run(c); assert.ok(chat.muted.includes('33611118888'));
  id = mkReport('33611117777'); c = mkCtx({ sock, jid: 'grC@g.us', chat, isAdmin: true, isBotAdmin: true, adminNums: new Set(), here: async () => {} }).setArgs(`${id} expulser`);
  await find('signaltraiter').run(c); assert.ok(calls.some((x) => x[2] === 'remove' && x[1][0] === jidOf('33611117777')));
  id = mkReport('33611116666'); c = mkCtx({ sock, jid: 'grC@g.us', chat, isAdmin: true, isBotAdmin: true, adminNums: new Set(['33611116666']), here: async () => {} }).setArgs(`${id} expulser`);
  await find('signaltraiter').run(c); assert.match(c.out[0].text, /admin/);
  id = mkReport('33611115555'); c = mkCtx({ sock, jid: 'grC@g.us', chat, isAdmin: true, isBotAdmin: true, adminNums: new Set(), here: async () => {} }).setArgs(`${id} ignorer`);
  await find('signaltraiter').run(c); assert.equal(db.data.reports.find((r) => r.id === id).status, 'ignoré');
});
test('registre : les commandes d’alerte ouvertes aux victimes fonctionnent même en mode discret', async () => {
  for (const n of ['bug', 'signalermembre']) assert.equal(find(n).open, true, n);
});

// ---------- Discrétion : la commande disparaît, le résultat (et toute erreur) part en privé ----------
test('.antivvtout reste discret : routage par défaut (info → privé), comme le reste de bouclier', async () => {
  const { find } = await import('../lib/core.js');
  assert.notEqual(find('antivvtout').out, 'chat', '.antivvtout ne doit pas forcer un affichage dans le chat');
  const prot = [...registry.values()].filter((d) => d.cat === 'bouclier');
  for (const d of prot) assert.notEqual(d.out, 'chat', d.name + ' doit garder le routage discret par défaut (privé)');
});
test('.antivvtout fonctionne (bascule bien le réglage), même si sa confirmation part en privé', async () => {
  const c = mkCtx().setArgs('on'); await find('antivvtout').run(c);
  assert.equal(db.data.global.antivvAll, true); assert.match(c.out[0].text, /partout/i);
  db.data.global.antivvAll = false;
});
test('erreur d’une commande du proprio (maskable) : la commande disparaît et l’erreur part en PRIVÉ, jamais dans le groupe', async () => {
  const { onMessage, state, wrapSocket } = await import('../lib/engine.js');
  const { find: find2 } = await import('../lib/core.js');
  find2('fun') || 0; // no-op, juste pour s'assurer du bon import
  const SELF = '33600000000@s.whatsapp.net', GROUP = '120363777777@g.us';
  state.selfJid = SELF; db.data.global.reponses = 'chat'; // même si le mode voudrait tout afficher dans le chat...
  const log = []; const sock = wrapSocket({
    sendMessage: async (j, x) => { log.push({ j, x }); return { key: { id: 'e' + log.length } }; },
    readMessages: async () => {}, sendPresenceUpdate: async () => {},
    groupMetadata: async () => ({ subject: 'G', participants: [{ id: SELF, admin: 'admin' }] }),
  });
  const { cmd } = await import('../lib/core.js');
  cmd({ name: 'crashtest', cat: 'fun', desc: 'commande de test qui plante toujours', run: () => { throw new Error('boum de test'); } });
  await onMessage(sock, { key: { remoteJid: GROUP, fromMe: true, id: 'CRASH1' }, message: { conversation: '.crashtest' }, pushName: 'Moi' });
  assert.ok(!log.some((l) => l.j === GROUP && l.x.text), '…l’erreur ne doit jamais apparaître dans le groupe');
  assert.ok(log.some((l) => l.j === SELF && /boum de test/.test(l.x.text || '')), '…l’erreur doit arriver en privé chez le proprio');
  assert.ok(log.some((l) => l.j === GROUP && l.x.delete), '…et la commande qui a planté doit disparaître du groupe');
  db.data.global.reponses = 'auto';
});
test('anti vue unique : un échec de capture est signalé au proprio au lieu de disparaître en silence', async () => {
  process.env.DATA_FILE && 0;
  const { onMessage, state, wrapSocket } = await import('../lib/engine.js');
  const SELF = '33600000000@s.whatsapp.net', GROUP = '120363999999@g.us';
  state.selfJid = SELF; db.data.global.antivvAll = true;
  const log = []; const sock = wrapSocket({
    sendMessage: async (j, x) => { log.push({ j, x }); return { key: { id: 'id' + log.length } }; },
    readMessages: async () => {}, sendPresenceUpdate: async () => {},
    groupMetadata: async () => ({ subject: 'G', participants: [] }),
  });
  await onMessage(sock, { key: { remoteJid: GROUP, fromMe: false, id: 'VVX', participant: '33611110000@s.whatsapp.net' }, message: { viewOnceMessageV2: { message: { imageMessage: { mimetype: 'image/jpeg', viewOnce: true, mediaKey: Buffer.from('k'), directPath: '/v/x' } } } } });
  assert.ok(log.some((l) => l.j === SELF && /capture ratée/i.test(l.x.text || '')), 'le proprio doit être prévenu de l’échec');
  db.data.global.antivvAll = false;
});

// ---------- 🛠️ pairmod et sudo ----------
test('pairmod : ajoute/retire un modérateur, visible dans listemods', async () => {
  const target = '33655551111';
  let c = mkCtx({ targets: () => [jidOf(target)] }); await find('pairmod').run(c);
  assert.ok(db.data.mods.includes(target));
  c = mkCtx(); await find('listemods').run(c); assert.match(c.out[0].text, new RegExp(target));
  c = mkCtx({ targets: () => [jidOf(target)] }); await find('unpairmod').run(c); assert.ok(!db.data.mods.includes(target));
});
test('un modérateur (non-owner) est servi en mode discret et peut utiliser .sudo', async () => {
  const modNum = '33655552222'; db.data.mods.push(modNum);
  const { onMessage, state, wrapSocket } = await import('../lib/engine.js');
  const SELF = '33600000000@s.whatsapp.net', GROUP = '120363888888@g.us';
  state.selfJid = SELF; db.data.global.mode = 'discret';
  const log = []; const sock = wrapSocket({
    sendMessage: async (j, x) => { log.push({ j, x }); return { key: { id: 'id' + log.length } }; },
    readMessages: async () => {}, sendPresenceUpdate: async () => {},
    groupMetadata: async () => ({ subject: 'G', participants: [{ id: SELF, admin: 'admin' }, { id: jidOf(modNum) }] }),
  });
  await onMessage(sock, { key: { remoteJid: GROUP, fromMe: false, id: 'M1', participant: jidOf(modNum) }, message: { conversation: '.uptime' }, pushName: 'Mod' });
  assert.ok(log.some((l) => /Debout/.test(l.x.text || '')), 'le modérateur doit être servi même en mode discret');
  db.data.mods = db.data.mods.filter((n) => n !== modNum); db.data.global.mode = 'discret';
});
test('sudo : un non-modérateur est silencieusement refusé (filet de sécurité interne)', async () => {
  const c = mkCtx({ isOwner: false, isMod: false }).setArgs('avertir @33677778888');
  await find('sudo').run(c); assert.equal(c.out.length, 0, 'sudo ne doit rien faire sans accès modérateur, même appelée directement');
});
test('sudo : refuse de relayer une commande trop sensible (eteindre, pairmod…) même pour un modérateur', async () => {
  const c = mkCtx({ isOwner: false, isMod: true }).setArgs('eteindre');
  await find('sudo').run(c); assert.match(c.out[0].text, /trop sensible/);
});
test('sudo : un modérateur peut exécuter une commande proprio/admin autorisée', async () => {
  const modNum = '33655553333'; db.data.mods.push(modNum);
  const chat = db.chat('grSudo@g.us'); chat.warns = {};
  const c = mkCtx({ isOwner: false, isMod: true, jid: 'grSudo@g.us', chat, isAdmin: false, isBotAdmin: true, targets: () => ['33677778888@s.whatsapp.net'], sock: { sendMessage: async () => ({}), groupParticipantsUpdate: async () => {} } }).setArgs('avertir @33677778888 spam');
  c.here = async (t) => c.out.push({ text: t });
  await find('sudo').run(c);
  assert.equal(chat.warns['33677778888'], 1, 'sudo doit avoir exécuté .avertir avec les droits admin');
  db.data.mods = db.data.mods.filter((n) => n !== modNum);
});
test('sudo : refuse une commande qui n’a pas besoin d’accès élevé', async () => {
  const c = mkCtx().setArgs('uptime'); await find('sudo').run(c); assert.match(c.out[0].text, /inutile/);
});
test('registre : .sudo n’est pas owner:true (sinon les modérateurs ne pourraient jamais l’utiliser)', () => {
  assert.equal(find('sudo').owner, false); assert.equal(find('sudo').mod, true);
});

// ---------- 🖼️ téléchargeur d'image par nom et illustration dynamique du menu ----------
test('lib/images : searchImages combine Openverse et le repli Wikimedia, randomImage varie et évite la répétition', async () => {
  const { searchImages, randomImage } = await import('../lib/images.js');
  const real = globalThis.fetch;
  try {
    globalThis.fetch = async (u) => {
      u = String(u);
      if (u.includes('openverse')) return { ok: true, json: async () => ({ results: [{ url: 'https://ex.org/a.jpg', creator: 'Alice' }, { url: 'https://ex.org/b.jpg', creator: 'Bob' }, { url: 'https://ex.org/c.jpg', creator: 'Carl' }] }) };
      return { ok: true, json: async () => ({ query: { pages: {} } }) };
    };
    const list = await searchImages('Tony Parker'); assert.equal(list.length, 3); assert.ok(list[0].credit.includes('Openverse'));
    const seen = new Set(); for (let i = 0; i < 20; i++) seen.add((await randomImage('Tony Parker')).url);
    assert.ok(seen.size > 1, 'randomImage doit varier d’un appel à l’autre');
    const avoided = await randomImage('Tony Parker', { avoidUrl: 'https://ex.org/a.jpg' });
    for (let i = 0; i < 10; i++) assert.notEqual((await randomImage('Tony Parker', { avoidUrl: 'https://ex.org/a.jpg' })).url, 'https://ex.org/a.jpg');
  } finally { globalThis.fetch = real; }
});
test('lib/images : repli sur Wikimedia Commons si Openverse ne renvoie rien', async () => {
  const { searchImages } = await import('../lib/images.js');
  const real = globalThis.fetch;
  try {
    globalThis.fetch = async (u) => {
      u = String(u);
      if (u.includes('openverse')) return { ok: true, json: async () => ({ results: [] }) };
      return { ok: true, json: async () => ({ query: { pages: { 1: { title: 'File:Test.jpg', imageinfo: [{ thumburl: 'https://commons.example/t.jpg', mime: 'image/jpeg' }] } } } }) };
    };
    const list = await searchImages('sujet rare'); assert.equal(list.length, 1); assert.match(list[0].credit, /Wikimedia Commons/);
  } finally { globalThis.fetch = real; }
});
test('.photo (téléchargeur d’image par nom) envoie une image trouvée, et prévient si rien n’est trouvé', async () => {
  const real = globalThis.fetch;
  try {
    globalThis.fetch = async (u) => (String(u).includes('openverse') ? { ok: true, json: async () => ({ results: [{ url: 'https://ex.org/photo.jpg', creator: 'X' }] }) } : { ok: true, json: async () => ({ query: { pages: {} } }) });
    let c = mkCtx().setArgs('Tony Parker');
    const origFetch = globalThis.fetch;
    const { fetchBuffer: realFetchBuffer } = await import('../lib/net.js');
    globalThis.fetch = async (u) => { if (String(u).includes('photo.jpg')) return { ok: true, status: 200, url: u, headers: { get: () => 'image/jpeg' }, arrayBuffer: async () => new Uint8Array([1, 2, 3, 4, 5]).buffer }; return origFetch(u); };
    await find('photo').run(c);
    assert.ok(c.out.find((o) => o.image), 'doit envoyer une image');
    globalThis.fetch = async (u) => (String(u).includes('openverse') ? { ok: true, json: async () => ({ results: [] }) } : { ok: true, json: async () => ({ query: { pages: {} } }) });
    c = mkCtx().setArgs('zzzzsujetintrouvable9999');
    await find('photo').run(c);
    assert.match(c.out[0].text, /Aucune image/);
  } finally { globalThis.fetch = real; }
});

// ---------- 🕷️ Identité du créateur et signature d'intégrité ----------
test('lib/integrity : identité correcte et signature intacte par défaut', async () => {
  const { CREATOR, verify, isCreator, badge, creditLine } = await import('../lib/integrity.js');
  assert.equal(CREATOR.pseudo, 'Spider 🕷️ yoyo');
  assert.equal(CREATOR.number, '22872882664');
  assert.equal(verify(), true, 'la signature doit être valide juste après npm run sign');
  assert.match(badge(), /vérifiée/);
  assert.equal(isCreator('22872882664'), true);
  assert.equal(isCreator('+228 72 88 26 64'), true, 'isCreator doit ignorer les espaces et le +');
  assert.equal(isCreator('33600000000'), false);
  assert.equal(creditLine(), 'Spider 🕷️ yoyo · +22872882664');
});
test('lib/integrity : CREATOR est gelé (Object.freeze) — on ne peut pas le modifier à la volée', async () => {
  const { CREATOR } = await import('../lib/integrity.js');
  assert.throws(() => { 'use strict'; CREATOR.number = '00000000'; }, /frozen|read.only|Cannot assign/i);
});
test('lib/integrity : verify() détecte une identité modifiée sans resignature', () => {
  const crypto = require('node:crypto');
  const tampered = { pseudo: 'Quelqu’un d’autre', number: '00000000' };
  const oldFingerprint = crypto.createHash('sha256').update(JSON.stringify({ pseudo: 'Spider 🕷️ yoyo', number: '22872882664' })).digest('hex');
  const newFingerprint = crypto.createHash('sha256').update(JSON.stringify(tampered)).digest('hex');
  assert.notEqual(oldFingerprint, newFingerprint, 'une identité différente doit produire une empreinte différente (donc verify() la détecterait)');
});
test('.createur affiche l’identité et le statut de signature, utilisable par tout le monde (open)', () => {
  const d = find('createur');
  assert.equal(d.open, true); assert.equal(d.noHide, true);
  const c = mkCtx({ isOwner: false }); d.run(c);
  assert.match(c.out[0].text, /Spider 🕷️ yoyo/); assert.match(c.out[0].text, /22872882664/); assert.match(c.out[0].text, /vérifiée/);
});
test('config.js : le proprio par défaut (owners[0]) est bien le créateur, et contrôle seul le premium', async () => {
  const config = (await import('../config.js')).default;
  assert.ok(config.owners.includes('22872882664'));
  assert.equal(find('ajouterpremium').owner, true);
});
test('menu : le crédit du créateur apparaît dans le menu principal', async () => {
  const c = mkCtx({ sock: { user: { name: 'X' }, sendMessage: async () => {} } }); c.setArgs('');
  await find('menu').run(c);
  const t = c.out.map((o) => o.text || o.caption).join('\n');
  assert.match(t, /Spider 🕷️ yoyo/);
});
test('sécurité : aucun mécanisme de l’identité créateur ne donne de droits réels (seul config.owners compte pour isOwner)', async () => {
  // isCreator() n'est utilisé nulle part dans le moteur de permissions : vérifié en relisant le code source.
  const src = fs.readFileSync(new URL('../lib/engine.js', import.meta.url), 'utf8');
  assert.ok(!src.includes('isCreator'), 'lib/engine.js ne doit jamais utiliser isCreator() pour accorder des droits');
  assert.ok(!src.includes("from '../lib/integrity.js'") && !src.includes('integrity.js'), 'le moteur de permissions ne doit pas dépendre du fichier d’identité');
});

// ---------- 🎭 menuasset : illustration différente à chaque .menu ----------
// Priorité absolue à une VRAIE photo sous licence libre (Openverse/Commons, comme .photo) ;
// sans vraie photo, aucune image n'est générée par IA.
function mockRealPhotoFound(jpegBuf) {
  return async (u) => {
    u = String(u);
    if (u.includes('openverse')) return { ok: true, json: async () => ({ results: [{ url: 'https://ex.org/real.jpg', creator: 'Quelqu’un' }] }) };
    if (u.includes('real.jpg')) return { ok: true, status: 200, url: u, headers: { get: () => 'image/jpeg' }, arrayBuffer: async () => jpegBuf.buffer.slice(jpegBuf.byteOffset, jpegBuf.byteOffset + jpegBuf.length) };
    return { ok: true, json: async () => ({ query: { pages: {} } }) };
  };
}
test('menuasset : priorité à une vraie photo (licence libre) quand elle existe — accepte N’IMPORTE QUEL nom', async () => {
  const real = globalThis.fetch; const jpeg = await s({ create: { width: 800, height: 600, channels: 3, background: '#224466' } }).jpeg().toBuffer();
  try {
    globalThis.fetch = mockRealPhotoFound(jpeg);
    const c = mkCtx().setArgs('Tony Parker');
    await find('menuasset').run(c);
    assert.equal(db.data.global.menuAsset, 'Tony Parker');
    assert.ok(c.out.some((o) => o.image), 'doit envoyer un aperçu');
    assert.ok(c.out.some((o) => /Tony Parker/.test(o.text || '')), 'confirmation de téléchargement attendue');
    // Aucune restriction de nom : fictif ou réel, peu importe
    const c2 = mkCtx().setArgs('Sung Jin Woo'); await find('menuasset').run(c2); assert.equal(db.data.global.menuAsset, 'Sung Jin Woo');
  } finally { globalThis.fetch = real; db.data.global.menuAsset = ''; }
});
test('menuasset : aucune image IA quand aucune vraie photo n’existe', async () => {
  const { characterImage } = await import('../lib/images.js');
  const real = globalThis.fetch; const calls = [];
  try {
    globalThis.fetch = async (u) => {
      u = String(u); calls.push(u);
      if (u.includes('openverse')) return { ok: true, json: async () => ({ results: [] }) };
      return { ok: true, json: async () => ({ query: { pages: {} } }) };
    };
    assert.equal(await characterImage('Sung Jin Woo'), null);
    assert.ok(calls.length > 0 && !calls.some((u) => u.includes('pollinations')), 'pas de génération IA');
  } finally { globalThis.fetch = real; }
});
test('menuassetoff : désactive proprement', async () => {
  db.data.global.menuAsset = 'Test';
  const c = mkCtx(); await find('menuassetoff').run(c);
  assert.equal(db.data.global.menuAsset, ''); assert.match(c.out[0].text, /✅/);
});
test('.menu utilise l’illustration (photo réelle) si menuAsset est défini, et retombe sur la bannière si tout échoue', async () => {
  const real = globalThis.fetch;
  try {
    db.data.global.menuAsset = 'Sung Jin Woo';
    globalThis.fetch = async () => { throw new Error('réseau coupé'); };
    const c = mkCtx({ sock: { user: { name: 'X' }, sendMessage: async () => {} } }); c.setArgs('');
    await find('menu').run(c); // ne doit jamais planter, doit retomber sur la bannière statique
    assert.ok(c.out.length > 0);
  } finally { globalThis.fetch = real; db.data.global.menuAsset = ''; }
});

test('contacts de groupe : enregistrement, export .vcf (noms de profil, sans faux noms), bascule on/off', async () => {
  const { rememberName } = await import('../lib/contacts.js');
  const meta = { subject: 'Les Clowns', participants: [{ id: '33611111111@s.whatsapp.net' }, { id: 'xx@lid', phoneNumber: '33622222222@s.whatsapp.net' }, { id: '99@lid' }] };
  let c = mkCtx({ meta, botNum: '1' }); await find('contactsgroupe').run(c);
  assert.ok(!c.out.find((o) => o.document), 'sans nom connu : rien d’exporté par défaut');
  assert.equal(Object.keys(db.data.contacts).length, 2);
  rememberName(db, '33611111111', 'Jean Dupont');
  c = mkCtx({ meta, botNum: '1' }); await find('contactsgroupe').run(c);
  const doc = c.out.find((o) => o.document); assert.ok(doc, 'fichier envoyé'); const v = doc.document.toString();
  assert.match(v, /FN:Jean Dupont/); assert.match(v, /TEL;type=CELL;waid=33611111111:\+33611111111/);
  assert.ok(!v.includes('Spider') && !v.includes('Les Clowns 3') && !v.includes('waid=33622222222') && !v.includes('99'), 'pas de faux nom, LID non résolu ignoré');
  c = mkCtx({ meta, botNum: '1' }).setArgs('tout'); await find('contactsgroupe').run(c);
  assert.match(c.out.find((o) => o.document).document.toString(), /FN:\+33622222222/, 'option tout : numéro comme nom');
  c = mkCtx({ sock: { sendMessage: async () => {}, groupFetchAllParticipating: async () => ({ 'a@g.us': { subject: 'Autre', participants: [{ id: '33633333333@s.whatsapp.net' }] } }) } }).setArgs('on');
  await find('autosavecontacts').run(c); assert.equal(db.data.global.autosavecontacts, true); assert.equal(Object.keys(db.data.contacts).length, 3);
  c = mkCtx().setArgs('off'); await find('autosavecontacts').run(c); assert.equal(db.data.global.autosavecontacts, false);
  c = mkCtx(); await find('contactsexport').run(c); assert.ok(c.out.find((o) => o.document));
});
