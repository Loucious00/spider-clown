import { cmd } from '../lib/core.js';
import { numOf } from '../lib/helpers.js';
import { card } from '../lib/ui.js';

// Même duo + même jour = même résultat : relancer ne change rien
const note = (cle) => { let h = 2166136261; for (const ch of cle + new Date().toDateString()) h = Math.imul(h ^ ch.codePointAt(0), 16777619); h ^= h >>> 15; return (h >>> 0) % 101; };
const jauge = (p) => '▰'.repeat(Math.round(p / 10)) + '▱'.repeat(10 - Math.round(p / 10));
const LIEUX = ['Assinie', 'Kpalimé', 'Grand-Bassam', 'Aného', 'Paris', 'dans le salon'];

const JEUX = {
  compatibilite: { aliases: ['compat'], emoji: '💞', titre: 'Compatibilité', desc: 'Chances que ça marche entre deux personnes', criteres: ['❤️ Amour', '💬 Communication', '🤝 Confiance', '😂 Complicité'], verdicts: ['❌ La toile dit non.', '🟠 C’est compliqué…', '🟡 Ça peut marcher, avec des efforts.', '✅ Ça marche, foncez !'] },
  amitie: { aliases: ['bff'], emoji: '🤝', titre: 'Test d’amitié', desc: 'Solidité d’une amitié', criteres: ['🛡️ Loyauté', '😂 Fous rires', '🤫 Secrets gardés', '🍲 Partage'], verdicts: ['Faux frère détecté. 🚨', 'Connaissances, sans plus.', 'Bons potes, faut entretenir.', 'Frères de toile à vie ! 🕸️'] },
  mariage: { emoji: '💍', titre: 'Mariage', desc: 'Probabilité de mariage entre deux personnes', criteres: ['💍 Demande', '🏠 Familles d’accord', '💰 Gestion des sous', '⏳ Durée'], verdicts: ['Restez célibataires. 😂', 'La belle-famille hésite.', 'Commencez à économiser.', 'Envoyez les invitations ! 🎉'], bonus: (k) => [`👶 Enfants prévus : ${note(k + 'e') % 6}`, `🏖️ Lune de miel : ${LIEUX[note(k + 'l') % LIEUX.length]}`] },
  dispute: { emoji: '🥊', titre: 'Risque de dispute', desc: 'Risque de dispute entre deux personnes', criteres: ['📱 Messages ignorés', '😤 Ego', '🙄 Jalousie'], verdicts: ['Paix totale. 🕊️', 'Petites piques seulement.', 'Ça va chauffer…', 'C’est gâté ! Sortez les gants.'] },
};

for (const [name, j] of Object.entries(JEUX)) cmd({ name, aliases: j.aliases || [], cat: 'fun', sub: 'Affinités', desc: j.desc, usage: '@ami [@autre]', run: (c) => {
  const t = c.targets(), a = t.length > 1 ? t[0] : c.sender, b = t.length > 1 ? t[1] : t[0];
  if (!b) return c.reply(`${j.emoji} Mentionne quelqu’un : ${c.prefix}${name} @ami`);
  if (numOf(a) === numOf(b)) return c.reply('🤡 Avec toi-même ? Faut doser.');
  const cle = name + [numOf(a), numOf(b)].sort().join('-');
  const notes = j.criteres.map((k) => [k, note(cle + k)]);
  const total = Math.round(notes.reduce((s, [, n]) => s + n, 0) / notes.length);
  const text = card(j.emoji, j.titre, [`@${numOf(a)} + @${numOf(b)}`, '', ...notes.flatMap(([k, n]) => [`${k} : ${n} %`, jauge(n)]), '', `*Résultat : ${total} %*`, j.verdicts[Math.min(3, Math.floor(total / 25))], ...(j.bonus?.(cle) || [])]);
  return c.send({ text, mentions: [a, b] });
} });
