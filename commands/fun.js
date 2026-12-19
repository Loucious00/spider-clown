import { cmd } from '../lib/core.js';
import { pick, rand, numOf, shuffle } from '../lib/helpers.js';
import { MSG, level } from '../lib/theme.js';
import { card } from '../lib/ui.js';

const F = (name, o) => cmd({ cat: 'fun', sub: o.sub || 'Pitreries', ...o, name });
const target = (c) => c.targets()[0];
const tg = (j) => '@' + numOf(j);

const JOKES = [
  'Pourquoi les plongeurs plongent-ils toujours en arrière ? Parce que sinon ils tombent dans le bateau.',
  'Que dit un escargot sur le dos d’une tortue ? « Wouhou, on va vite ! »',
  'Quel est le comble pour un électricien ? De ne pas être au courant.',
  'Pourquoi Spider-Man est nul au restaurant ? Il passe son temps à chercher la toile… de la serveuse.',
  'Un clown entre dans un bar. Le barman dit : « Pourquoi cette tête ? » Il répond : « C’est mon métier. »',
  'Que fait une fraise sur un cheval ? Tagada tagada.',
  'Pourquoi les araignées sont de bons développeurs ? Elles adorent le web.',
  'Quel est le sport préféré des insectes ? Le cricket.',
  'Comment appelle-t-on un chat tombé dans un pot de peinture le jour de Noël ? Un chat-peint de Noël.',
  'Que dit le 0 au 8 ? « Sympa, ta ceinture ! »',
  'Qu’est-ce qui est jaune et qui attend ? Jonathan.',
  'Pourquoi les poissons détestent l’ordinateur ? À cause du net.',
  'Quel est le futur de « je baille » ? « Je dors ».',
  'Pourquoi les squelettes ne vont jamais à la fête ? Ils n’ont personne avec qui danser… ni de corps pour ça.',
  'J’ai voulu faire une blague sur les constructeurs, mais elle n’est pas encore terminée.',
  'Mon sens d’araignée m’a prévenu qu’une mauvaise blague arrivait. C’était celle-ci.',
];
const RIDDLES = [
  ['Plus on en prend, plus on en laisse derrière soi. Qu’est-ce que c’est ?', 'Des pas'],
  ['Je tombe sans jamais me blesser. Qui suis-je ?', 'La pluie (ou la nuit)'],
  ['J’ai des villes mais pas de maisons, des montagnes mais pas d’arbres, de l’eau mais pas de poissons.', 'Une carte'],
  ['Qu’est-ce qui monte et ne redescend jamais ?', 'Ton âge'],
  ['Je parle sans bouche et j’entends sans oreilles. Qui suis-je ?', 'Un écho'],
  ['Qu’est-ce qui a des dents mais ne mord jamais ?', 'Un peigne'],
  ['Plus il y en a, moins on voit. Qu’est-ce que c’est ?', 'L’obscurité'],
  ['Je suis toujours devant toi mais on ne peut pas me voir. Qui suis-je ?', 'Le futur'],
  ['Qu’est-ce qui appartient à toi mais que les autres utilisent plus que toi ?', 'Ton prénom'],
  ['Je grimpe aux murs, je lance des fils, je ne suis pas un insecte. Qui suis-je ?', 'Spider-Man (une araignée n’est pas un insecte !)'],
];
const ROASTS = ['a l’énergie d’un lundi matin sans café', 'est la preuve que le Wi-Fi peut aussi lâcher les humains', 'a un sens de l’orientation digne d’un GPS en grève', 'rit à ses propres blagues… et il a raison, personne d’autre ne le fera', 'répond « je lis » alors qu’il a mis le groupe en muet depuis 2021', 'a déjà perdu une partie de morpion contre un bot (moi)', 'pense que « je suis là dans 5 minutes » est une unité de temps', 'a la discrétion d’un clown dans une bibliothèque'];
const COMPLIMENTS = ['a le sourire qui fait fondre ma toile', 'est le genre de personne qui rend un groupe meilleur', 'a de bonnes idées… et parfois même de bonnes blagues', 'est plus rare qu’un éclat de rire sincère un lundi', 'mérite un nez rouge d’honneur'];
const ACTIONS = ['Fais ton meilleur cri de singe dans un vocal.', 'Envoie ta dernière photo de la galerie (sans trier).', 'Écris ton prochain message uniquement avec des emojis.', 'Imite un animal pendant 10 secondes en vocal.', 'Change ta photo de profil pour une photo de clown pendant 1 heure.', 'Raconte une blague nulle avec un visage sérieux (vocal).', 'Envoie un vocal où tu chantes l’alphabet à l’envers.', 'Dis « je suis un clown » en 3 langues.', 'Fais un compliment sincère à la 3e personne de la liste des membres.', 'Écris un haïku sur ton dernier repas.'];
const TRUTHS = ['Quelle est ta pire honte en public ?', 'Quel est le dernier mensonge que tu as dit ?', 'Quel est ton talent caché le plus inutile ?', 'Quelle appli as-tu honte d’utiliser ?', 'Quel membre du groupe ferait le meilleur super-héros ? Et le pire ?', 'Quel est le message que tu regrettes d’avoir envoyé ?', 'Quelle est la chose la plus bizarre que tu as mangée ?', 'Quel est ton plus grand défaut, honnêtement ?', 'Qui du groupe appellerais-tu à 3 h du matin ?', 'Quelle chanson écoutes-tu en cachette ?'];
const BALL = ['Oui, évidemment.', 'Non, même pas la peine.', 'Peut-être. Ma toile frémit.', 'Les signes disent oui.', 'Les signes disent non (et mon sens d’araignée aussi).', 'Redemande plus tard, je digère mon beignet.', 'Franchement, oui.', 'Je ne parierais pas dessus, même un cookie.', 'C’est écrit dans les étoiles… un peu flou, mais écrit.'];
const SURN = [['Le', 'Monsieur', 'Capitaine', 'Docteur', 'Professeur'], ['Funambule', 'Grimpeur', 'Soyeux', 'Plafond', 'Nonchalant', 'Jongleur', 'Moustachu'], ['du Toit', 'des Ruelles', 'de la Toile', 'du Chapiteau', 'du Métro', 'de la Piste']];

F('blague', { aliases: ['joke', 'rigole'], desc: 'Une blague (pas toujours drôle, toujours assumée)', run: (c) => c.reply('🤡 ' + pick(JOKES)) });
F('devinette', { aliases: ['enigme'], desc: 'Une devinette : la réponse arrive 30 secondes après', run: async (c) => {
  const [q, a] = pick(RIDDLES); await c.reply(`🧩 *Devinette*\n${q}\n\n_Réponse dans 30 secondes…_`);
  setTimeout(() => c.sock.sendMessage(c.dest(), { text: `💡 La réponse : *${a}*` }).catch(() => {}), 30000);
} });
F('taquiner', { aliases: ['roast', 'clash'], desc: 'Taquine gentiment quelqu’un (sans méchanceté)', usage: '@membre', run: (c) => { const t = target(c); c.reply(`🔥 ${t ? tg(t) : 'Toi'} ${pick(ROASTS)}. _(Avec tendresse, hein.)_`, { mentions: t ? [t] : [] }); } });
F('compliment', { aliases: ['flatter'], desc: 'Un compliment sincère (ou presque)', usage: '@membre', run: (c) => { const t = target(c); c.reply(`💐 ${t ? tg(t) : 'Toi'} ${pick(COMPLIMENTS)}.`, { mentions: t ? [t] : [] }); } });
F('punchline', { aliases: ['replique'], desc: 'Une réplique de clown-araignée', run: (c) => c.reply('🕷️ ' + pick(['Avec de grands pouvoirs viennent de grandes siestes.', 'Je balance des toiles, pas des soucis.', 'Je sauve la ville entre deux pauses café.', 'Le masque cache mes cernes, pas mon style.', 'Les héros portent des capes, moi une perruque.', 'Un grand sens d’araignée implique de grosses responsabilités. Et des tartines.'])) });
F('boule', { aliases: ['8ball', 'oracle'], desc: 'La boule magique répond à ta question', usage: 'question', run: (c) => c.text ? c.reply('🎱 ' + pick(BALL)) : c.reply(MSG.args) });
F('verdict', { desc: 'Verdict officiel du tribunal du clown', usage: 'affaire', run: (c) => c.text ? c.reply(`⚖️ *Affaire :* ${c.text}\n${pick(['🟢 Innocent… par manque de motivation du juge.', '🔴 Coupable ! Peine : payer une tournée de cacahuètes.', '🟡 Non-lieu : le clown s’est endormi.', '🔴 Coupable, circonstances atténuantes : il avait faim.'])}`) : c.reply(MSG.args) });
F('pileouface', { aliases: ['coinflip', 'pf'], desc: 'Pile ou face', run: (c) => c.reply(`🪙 *${Math.random() < 0.5 ? 'Pile' : 'Face'}*`) });
F('de', { aliases: ['dice', 'des'], desc: 'Lance un dé (nombre de faces au choix, défaut 6)', usage: '[faces]', run: (c) => { const n = Math.min(Math.max(parseInt(c.args[0], 10) || 6, 2), 1000); c.reply(`🎲 d${n} : *${rand(1, n)}*`); } });
F('choisir', { aliases: ['choose', 'tranche'], desc: 'Choisit parmi des options séparées par |', usage: 'a | b | c', run: (c) => { const o = c.text.split('|').map((s) => s.trim()).filter(Boolean); if (o.length < 2) return c.reply('🤡 Format : *.choisir pizza | sushi | burger*'); c.reply(`🕷️ J’ai choisi : *${pick(o)}*`); } });
F('ppc', { aliases: ['pierrepapierciseaux'], desc: 'Pierre, papier, ciseaux contre le bot', usage: 'pierre|papier|ciseaux', run: (c) => {
  const m = ['pierre', 'papier', 'ciseaux'], u = (c.args[0] || '').toLowerCase(); if (!m.includes(u)) return c.reply('🤡 Choisis : pierre, papier ou ciseaux.');
  const b = pick(m), win = { pierre: 'ciseaux', papier: 'pierre', ciseaux: 'papier' }; c.reply(`✊✋✌️ J’ai pris *${b}*. ${u === b ? 'Égalité.' : win[u] === b ? 'Tu gagnes (je suis un bon perdant).' : 'Je gagne ! Je m’en vante pendant 3 jours.'}`);
} });
F('chance', { aliases: ['chancedujour'], desc: 'Ton pourcentage de chance du jour', run: (c) => { let h = 0; for (const ch of new Date().toDateString() + c.num) h = (h * 31 + ch.charCodeAt(0)) % 101; c.reply(`🍀 Chance du jour : *${h} %* ${h > 80 ? '— joue au loto !' : h < 20 ? '— reste au lit.' : ''}`); } });
F('surnom', { desc: 'Génère un surnom de clown-araignée', usage: '[@membre]', run: (c) => { const t = target(c); c.reply(`🕸️ ${t ? tg(t) : 'Ton'} surnom : *${SURN.map(pick).join(' ')}*`, { mentions: t ? [t] : [] }); } });
F('couple', { aliases: ['ship', 'love'], desc: 'Compatibilité amoureuse entre deux personnes', usage: '@a @b', run: (c) => {
  const t = c.targets(); if (t.length < 2) return c.reply('💘 Mentionne deux personnes : *.couple @a @b*');
  const k = [numOf(t[0]), numOf(t[1])].sort().join(''); let h = 0; for (const ch of k) h = (h * 17 + ch.charCodeAt(0)) % 101;
  c.reply(`💘 ${tg(t[0])} + ${tg(t[1])} = *${h} %*\n${h > 85 ? 'Mariage au chapiteau !' : h > 55 ? 'Ça peut matcher…' : h > 25 ? 'Amis, restons amis.' : 'Même la toile n’y croit pas.'}`, { mentions: t.slice(0, 2) });
} });
F('quiest', { aliases: ['tirageau'], group: true, desc: 'Désigne au hasard qui, dans le groupe, correspond à la question', usage: 'le plus drôle…', run: (c) => {
  const p = pick(c.meta.participants), j = p.id; c.reply(`🔮 Qui est ${c.text || 'le plus mystérieux'} ? C’est… ${tg(p.phoneNumber || j)} !`, { mentions: [j] });
} });
F('actionverite', { aliases: ['av'], group: true, desc: 'Tire un membre et lui donne une action ou une vérité', run: (c) => {
  const p = pick(c.meta.participants), act = Math.random() < 0.5;
  c.reply(`🎭 ${tg(p.phoneNumber || p.id)} : *${act ? 'ACTION' : 'VÉRITÉ'}*\n${pick(act ? ACTIONS : TRUTHS)}`, { mentions: [p.id] });
} });
F('action', { desc: 'Une action à relever', run: (c) => c.reply('🎬 *Action* : ' + pick(ACTIONS)) });
F('verite', { desc: 'Une vérité à avouer', run: (c) => c.reply('🗣️ *Vérité* : ' + pick(TRUTHS)) });
F('melangeequipes', { aliases: ['equipes', 'teams'], group: true, desc: 'Forme des équipes au hasard avec les membres', usage: 'nombre d’équipes', run: (c) => {
  const k = Math.min(Math.max(parseInt(c.args[0], 10) || 2, 2), 8), ps = shuffle(c.meta.participants.filter((p) => numOf(p.id) !== c.botNum)), teams = Array.from({ length: k }, () => []);
  ps.forEach((p, i) => teams[i % k].push(p));
  c.reply(card('🏆', `${k} équipes`, teams.flatMap((t, i) => [`*Équipe ${i + 1}*`, ...t.map((p) => '▸ ' + tg(p.phoneNumber || p.id)), '']).slice(0, -1)), { mentions: ps.map((p) => p.id) });
} });
