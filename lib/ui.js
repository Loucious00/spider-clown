// Éléments d'interface : cartes, lignes, barres. Les réponses ne sont jamais un bloc compact :
// un titre, des lignes courtes, un pied de carte.
import { frame, bold, T, caps } from './theme.js';

const arr = (x) => (Array.isArray(x) ? x : String(x ?? '').split('\n'));

export function card(emoji, title, body = [], footer = '') {
  const f = frame();
  const lines = [`${f.top.slice(0, 2)}〔 ${emoji} ${bold(String(title).toUpperCase())} 〕`];
  for (const l of arr(body)) lines.push(l === '' ? f.side : l.startsWith(f.mid) ? l : `${f.side} ${l}`);
  lines.push(`${f.bot}${f.rule.repeat(9)}⬣`);
  if (footer) lines.push(`  ✦ _${String(footer).trim()}_`);
  return lines.join('\n');
}

export const section = (label) => `${frame().mid}${frame().rule}❖ ${bold(label)}`;
export const kv = (k, v) => `◈ ${caps(k)} ➜ ${v}`;
export const dot = (txt) => `✦ ${txt}`;
export const onOff = (v) => (v ? '🟢 ON' : '⚫ OFF');
export const bar = (value, total, width = 10) => {
  const n = Math.round((Math.max(0, Math.min(total, value)) / (total || 1)) * width);
  return '▰'.repeat(n) + '▱'.repeat(width - n);
};
export const medal = (i) => ['🥇', '🥈', '🥉'][i] || `${i + 1}.`;
export const hr = () => frame().rule.repeat(14);
export const head = (c) => `${T.duo} ${bold(T.name)}`;
