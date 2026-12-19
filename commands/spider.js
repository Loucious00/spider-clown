import { cmd, find, aliases } from '../lib/core.js';
import { numOf, pick } from '../lib/helpers.js';
import { card } from '../lib/ui.js';
import { FUN, MOODS, TITLES } from '../lib/spider-nouchi.js';
import { cfg, mood, prof, nick, levelOf, fresh } from '../lib/spider-brain.js';

const S = (name, desc, run, o = {}) => cmd({ name, cat: 'spider', sub: 'La Légende', desc, run, ...o });
const say = (c, title, body) => c.reply(card('🤡', title, body, 'La légende ne se présente pas deux fois. 🤡'));
const title = (xp) => TITLES[Math.min(TITLES.length - 1, Math.floor((levelOf(xp) - 1) / 3))];
const boss = (c) => !c.isGroup || c.isAdmin || c.isOwner;

for (const [name, desc] of [['insulte', 'Pique amicale façon Spider'], ['citation', 'Citation de la légende'], ['fact', 'Un fait étonnant au hasard'], ['drip', 'Note ton style vestimentaire'], ['flirt', 'Drague humoristique et légère']])
  S(name, desc, (c) => {
    const t = c.targets()[0], line = fresh(c.jid + name, FUN[name]);
    return t ? c.send({ text: `🤡 @${numOf(t)}, ${line}`, mentions: [t] }) : c.reply('🤡 ' + line);
  });

S('runtime', 'Durée d’activité du bot', (c) => { const s = Math.floor(process.uptime()); return c.reply(`⏱️ La légende veille depuis ${Math.floor(s / 3600)} h ${Math.floor(s / 60) % 60} min ${s % 60} s.`); });

function setMood(c, m) {
  if (!boss(c)) return c.reply('🤡 Seul un admin peut toucher à mon humeur.');
  const s = cfg(c.chat); s.fixed = m !== 'auto'; if (s.fixed) s.mood = m; else s.until = 0; c.db.save();
  return c.reply(`🎭 Humeur : *${m === 'auto' ? 'automatique' : m}*`);
}
S('humeur', 'Voir ou changer l’humeur de Spider', (c) => {
  const a = (c.args[0] || '').toLowerCase().normalize('NFD').replace(/\p{M}/gu, '');
  if (!a) return say(c, 'Humeur', [`Actuelle : ${mood(c.chat)}`, `Choix : ${Object.keys(MOODS).join(', ')}, auto`]);
  return a === 'auto' || Object.hasOwn(MOODS, a) ? setMood(c, a) : c.reply('🤡 Humeur inconnue. Tape .humeur');
}, { usage: 'arrogant|clown|nouchi|auto' });
S('nouchi', 'Passer Spider en mode Nouchi', (c) => setMood(c, 'nouchi'));
S('clown', 'Passer Spider en mode clown', (c) => setMood(c, 'clown'));
S('resetmood', 'Rendre l’humeur automatique', (c) => setMood(c, 'auto'));
S('ego', 'Spider se vante', (c) => c.reply('👑 ' + fresh(c.jid + 'ego', MOODS.arrogant) + ' Mon ego a son propre code postal.'));
S('personality', 'Carte de personnalité de Spider', (c) => say(c, 'Spider The Clown', ['Narcissique · nonchalant · moqueur', `Humeur : ${mood(c.chat)}`, `Utilisateur : ${nick(c.user)}`, `Niveau : ${levelOf(prof(c.user).xp)}`, '', 'LA LÉGENDE NE FAIT PAS LA QUEUE.']));

S('profile', 'Ton profil, niveau et XP', (c) => { const p = prof(c.user); return say(c, 'Profil', [`Surnom : ${nick(c.user)}`, `Niveau : ${levelOf(p.xp)}`, `XP : ${p.xp}`, `Interactions : ${p.n}`, `Réputation : ${p.rep}`, `Titre : ${title(p.xp)}`]); }, { aliases: ['level', 'xp', 'rank'] });
S('top', 'Classement XP de la discussion', (c) => {
  const ids = c.isGroup ? new Set(c.meta.participants.flatMap((x) => [x.id, x.phoneNumber].filter(Boolean).map(numOf))) : null;
  const l = Object.entries(c.db.data.users).filter(([n, u]) => u.sp?.xp && (!ids || ids.has(n))).sort((a, b) => b[1].sp.xp - a[1].sp.xp).slice(0, 10);
  return say(c, 'Classement', l.length ? l.map(([, u], i) => `${i + 1}. ${u.sp.nick || 'Anonyme'} — ${u.sp.xp} XP`) : ['Personne. La légende est seule au sommet.']);
});
S('rep', 'Donner 1 point de réputation par jour', (c) => {
  const t = c.targets()[0]; if (!t || numOf(t) === c.num) return c.reply('🤡 Mentionne quelqu’un d’autre : .rep @nom');
  const me = prof(c.user), day = new Date().toDateString();
  if (me.repDay === day) return c.reply('🤡 Un seul .rep par jour. Faut doser.');
  me.repDay = day; prof(c.db.user(numOf(t))).rep++; c.db.save();
  return c.send({ text: `⭐ +1 réputation pour @${numOf(t)}`, mentions: [t] });
}, { usage: '@membre' });
S('monsurnom', 'Choisir ton surnom auprès de Spider', (c) => { const n = c.text.replace(/[@\n*_~`]/g, '').trim().slice(0, 20); if (!n) return c.reply('🤡 .monsurnom TonNom'); prof(c.user).nick = n; c.db.save(); return c.reply(`🤡 Noté, ${n}.`); }, { usage: 'nom' });
S('spiderreset', 'Effacer ta mémoire Spider (surnom, XP)', (c) => { delete c.user.sp; c.db.save(); return c.reply('🧽 Mémoire effacée. Tu redeviens un inconnu.'); });

S('autoreply', 'Fréquence des réponses de Spider', (c) => {
  const s = cfg(c.chat), a = (c.args[0] || '').toLowerCase();
  if (!['off', 'mention', 'rare', 'souvent'].includes(a)) return c.reply(`🤡 Actuel : ${s.mode}\n.autoreply off | mention | rare | souvent`);
  s.mode = a; c.db.save(); return c.reply(`🕷️ Réponses Spider : *${a}*`);
}, { admin: true, usage: 'off|mention|rare|souvent' });
for (const [name, key, desc] of [['autoreact', 'react', 'Réactions emoji automatiques'], ['spiderai', 'ai', 'Réponses générées par l’IA']])
  S(name, desc, (c) => {
    const s = cfg(c.chat), a = (c.args[0] || '').toLowerCase();
    if (a === 'on' || a === 'off') { s[key] = a === 'on'; c.db.save(); }
    return c.reply(`🕷️ ${desc} : ${s[key] ? 'ON' : 'OFF'}`);
  }, { admin: true, usage: 'on|off' });

// Noms demandés pour des commandes qui existaient déjà
for (const [a, old] of [['ban', 'bannir'], ['unban', 'debannir'], ['warnings', 'warns'], ['linkgroup', 'link'], ['setbio', 'setbotbio']]) {
  const d = find(old); if (d && !find(a)) aliases.set(a, d.name);
}
