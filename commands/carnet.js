import { cmd } from '../lib/core.js';
import { numOf, parseDuration, duration } from '../lib/helpers.js';
import { ok, MSG } from '../lib/theme.js';
import { card } from '../lib/ui.js';

const P = (name, o) => cmd({ cat: 'carnet', ...o, name });
const idx = (c, list) => list[Number(c.args[0]) - 1];

P('note', { sub: 'Notes', desc: 'Ajoute une note personnelle', usage: 'texte', run: (c) => { if (!c.text) return c.reply(MSG.args); c.user.notes.push({ t: c.text, d: Date.now() }); c.db.save(); c.reply(`${ok()} Note n°${c.user.notes.length}.`); } });
P('notes', { sub: 'Notes', desc: 'Liste tes notes', run: (c) => c.reply(c.user.notes.length ? card('📓', 'Tes notes', c.user.notes.map((n, i) => `${i + 1}. ${n.t}`)) : '🕸️ Aucune note.') });
P('notedel', { sub: 'Notes', desc: 'Supprime une note (numéro) ou toutes (« tout »)', usage: 'numéro|tout', run: (c) => { if (/^tout$/i.test(c.args[0] || '')) { c.user.notes = []; c.db.save(); return c.reply(ok()); } const i = Number(c.args[0]) - 1; if (!c.user.notes[i]) return c.reply(MSG.args); c.user.notes.splice(i, 1); c.db.save(); c.reply(ok()); } });
P('tache', { sub: 'Tâches', aliases: ['todo'], desc: 'Ajoute une tâche', usage: 'texte', run: (c) => { if (!c.text) return c.reply(MSG.args); c.user.todos.push({ t: c.text, done: false }); c.db.save(); c.reply(`${ok()} Tâche n°${c.user.todos.length}.`); } });
P('taches', { sub: 'Tâches', desc: 'Liste tes tâches', run: (c) => c.reply(c.user.todos.length ? card('✅', 'Tes tâches', c.user.todos.map((t, i) => `${i + 1}. ${t.done ? '☑️' : '⬜'} ${t.t}`)) : '🕸️ Aucune tâche. Quel calme.') });
P('fait', { sub: 'Tâches', desc: 'Coche (ou décoche) une tâche', usage: 'numéro', run: (c) => { const t = idx(c, c.user.todos); if (!t) return c.reply(MSG.args); t.done = !t.done; c.db.save(); c.reply(ok()); } });
P('tachedel', { sub: 'Tâches', desc: 'Supprime une tâche, ou « finies » pour retirer les terminées', usage: 'numéro|finies', run: (c) => { if (/^fini/i.test(c.args[0] || '')) { c.user.todos = c.user.todos.filter((t) => !t.done); c.db.save(); return c.reply(ok()); } const i = Number(c.args[0]) - 1; if (!c.user.todos[i]) return c.reply(MSG.args); c.user.todos.splice(i, 1); c.db.save(); c.reply(ok()); } });
P('listeajouter', { sub: 'Liste du chat', desc: 'Ajoute un élément à la liste partagée du chat (courses, idées…)', usage: 'texte', out: 'chat', run: (c) => { if (!c.text) return c.reply(MSG.args); c.chat.notes.push(c.text); c.db.save(); c.reply(ok()); } });
P('listevoir', { sub: 'Liste du chat', desc: 'Affiche la liste du chat', out: 'chat', run: (c) => c.reply(c.chat.notes.length ? card('📝', 'Liste du chat', c.chat.notes.map((n, i) => `${i + 1}. ${n}`)) : '🕸️ La liste est vide.') });
P('listeretirer', { sub: 'Liste du chat', desc: 'Retire un élément (numéro) ou vide la liste (« tout »)', usage: 'numéro|tout', out: 'chat', run: (c) => { if (/^tout$/i.test(c.args[0] || '')) { c.chat.notes = []; c.db.save(); return c.reply(ok()); } const i = Number(c.args[0]) - 1; if (!c.chat.notes[i]) return c.reply(MSG.args); c.chat.notes.splice(i, 1); c.db.save(); c.reply(ok()); } });

P('rappel', { sub: 'Rappels', aliases: ['remind'], desc: 'Rappel dans un délai (10m, 2h, 1j, 1h30m)', usage: '10m texte', run: (c) => {
  const [d, ...t] = c.args, ms = parseDuration(d); if (!ms || !t.length) return c.reply('🤡 Format : *.rappel 30m sortir le chien*');
  if (ms > 365 * 864e5) return c.reply('🕸️ Un an maximum.');
  c.db.data.reminders.push({ jid: c.jid, dm: c.dest(), who: c.sender, at: Date.now() + ms, text: t.join(' ') }); c.db.save(); c.reply(`⏰ Rappel dans *${duration(ms)}* : ${t.join(' ')}`);
} });
P('rappels', { sub: 'Rappels', desc: 'Tes rappels en attente', run: (c) => { const l = c.db.data.reminders.filter((r) => r.who === c.sender); c.reply(l.length ? card('⏰', 'Rappels', l.map((r, i) => `${i + 1}. dans ${duration(r.at - Date.now())} — ${r.text}`)) : '🕸️ Aucun rappel.'); } });
P('rappeldel', { sub: 'Rappels', desc: 'Supprime un rappel', usage: 'numéro', run: (c) => { const t = idx(c, c.db.data.reminders.filter((r) => r.who === c.sender)); if (!t) return c.reply(MSG.args); c.db.data.reminders = c.db.data.reminders.filter((r) => r !== t); c.db.save(); c.reply(ok()); } });
P('afk', { sub: 'Présence', desc: 'Te met en absence : je préviens ceux qui te mentionnent', usage: '[raison]', out: 'chat', run: (c) => { c.user.afk = { since: Date.now(), reason: c.text || 'Pas là' }; c.db.save(); c.reply(`😴 @${c.num} part en absence : ${c.user.afk.reason}`, { mentions: [c.sender] }); } });
P('retour', { sub: 'Présence', desc: 'Termine ton absence', out: 'chat', run: (c) => { c.user.afk = null; c.db.save(); c.reply('👋 Bon retour dans la toile !'); } });
P('chrono', { sub: 'Chrono', desc: 'Démarre / arrête un chronomètre personnel', usage: 'start|stop', run: (c) => {
  if (/^(start|go|debut)/i.test(c.args[0] || '') || !c.user.chrono) { c.user.chrono = Date.now(); c.db.save(); return c.reply('⏱️ Chrono lancé.'); }
  const d = Date.now() - c.user.chrono; c.user.chrono = null; c.db.save(); c.reply(`⏱️ Temps écoulé : *${duration(d)}*`);
} });
