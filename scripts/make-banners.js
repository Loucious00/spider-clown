// Génère les visuels du bot : une bannière de menu (JPG) et un logo (PNG) par thème.
// Usage : npm run banners
import fs from 'node:fs';
import path from 'node:path';
import { sharp, setupFonts, ASSETS } from '../lib/img.js';
import { THEMES } from '../lib/theme.js';

setupFonts();
const FONT = "Poppins, 'DejaVu Sans', Arial, sans-serif";

// La mascotte : une araignée-clown (masque rouge à toile en haut, visage blanc de clown en bas)
function mascot(cx, cy, k, t) {
  const A = t.colors.a, B = t.colors.b, C = t.colors.c;
  const dark = '#0b0b12', face = '#fffaf0';
  const legs = [];
  for (const side of [-1, 1]) for (const [i, [dx, dy, ex, ey]] of [[150, -70, 330, -170], [190, 10, 360, -20], [175, 90, 340, 130], [130, 160, 260, 290]].entries()) {
    const x1 = cx + side * 70 * k, y1 = cy + (40 + i * 14) * k, mx = cx + side * dx * 0.75 * k * 1.3, my = cy + (dy - 60) * k, x2 = cx + side * ex * 0.7 * k, y2 = cy + ey * 0.85 * k;
    legs.push(`<path d="M${x1} ${y1} Q${mx} ${my} ${x2} ${y2}" stroke="${dark}" stroke-width="${26 * k}" fill="none" stroke-linecap="round"/><path d="M${x1} ${y1} Q${mx} ${my} ${x2} ${y2}" stroke="${A}" stroke-width="${16 * k}" fill="none" stroke-linecap="round"/>`);
    legs.push(`<circle cx="${x2}" cy="${y2}" r="${15 * k}" fill="${C}" stroke="${dark}" stroke-width="${5 * k}"/>`); // pompon au bout de chaque patte
  }
  const R = 120 * k, web = [];
  for (let a = -160; a <= -20; a += 28) web.push(`<line x1="${cx}" y1="${cy - 4 * k}" x2="${cx + Math.cos((a * Math.PI) / 180) * R * 1.1}" y2="${cy - 4 * k + Math.sin((a * Math.PI) / 180) * R * 1.1}" stroke="${dark}" stroke-width="${3 * k}"/>`);
  for (const r of [0.45, 0.75, 1.0]) web.push(`<path d="M${cx - Math.cos(0.35) * R * r * 1.1} ${cy - 4 * k - Math.sin(0.35) * R * r * 1.1} Q${cx} ${cy - 4 * k - R * r * 1.45} ${cx + Math.cos(0.35) * R * r * 1.1} ${cy - 4 * k - Math.sin(0.35) * R * r * 1.1}" stroke="${dark}" stroke-width="${2.6 * k}" fill="none"/>`);
  return `
  <g>
    ${legs.join('')}
    <ellipse cx="${cx}" cy="${cy + 150 * k}" rx="${95 * k}" ry="${105 * k}" fill="${B}" stroke="${dark}" stroke-width="${7 * k}"/>
    ${[[-35, 120], [30, 150], [-10, 190], [45, 205], [-50, 175]].map(([x, y]) => `<circle cx="${cx + x * k}" cy="${cy + y * k}" r="${10 * k}" fill="${C}"/>`).join('')}
    <circle cx="${cx - 128 * k}" cy="${cy - 70 * k}" r="${42 * k}" fill="${C}" stroke="${dark}" stroke-width="${6 * k}"/>
    <circle cx="${cx + 128 * k}" cy="${cy - 70 * k}" r="${42 * k}" fill="${C}" stroke="${dark}" stroke-width="${6 * k}"/>
    <clipPath id="head${Math.round(cx)}"><circle cx="${cx}" cy="${cy}" r="${R}"/></clipPath>
    <circle cx="${cx}" cy="${cy}" r="${R}" fill="${face}"/>
    <g clip-path="url(#head${Math.round(cx)})"><rect x="${cx - R}" y="${cy - R}" width="${R * 2}" height="${R + 4 * k}" fill="${A}"/>${web.join('')}</g>
    <circle cx="${cx}" cy="${cy}" r="${R}" fill="none" stroke="${dark}" stroke-width="${7 * k}"/>
    ${[-1, 1].map((s) => `<g transform="rotate(${s * -16} ${cx + s * 50 * k} ${cy - 8 * k})"><ellipse cx="${cx + s * 50 * k}" cy="${cy - 8 * k}" rx="${42 * k}" ry="${27 * k}" fill="#fff" stroke="${dark}" stroke-width="${6 * k}"/><circle cx="${cx + s * 54 * k}" cy="${cy - 6 * k}" r="${9 * k}" fill="${dark}"/></g>`).join('')}
    <circle cx="${cx}" cy="${cy + 38 * k}" r="${27 * k}" fill="#e8252b" stroke="${dark}" stroke-width="${5 * k}"/>
    <circle cx="${cx - 9 * k}" cy="${cy + 28 * k}" r="${8 * k}" fill="#fff" fill-opacity=".6"/>
    <path d="M${cx - 62 * k} ${cy + 72 * k} Q${cx} ${cy + 125 * k} ${cx + 62 * k} ${cy + 72 * k}" stroke="#e8252b" stroke-width="${11 * k}" fill="none" stroke-linecap="round"/>
    <circle cx="${cx - 80 * k}" cy="${cy + 48 * k}" r="${13 * k}" fill="#ff8aa0" fill-opacity=".7"/><circle cx="${cx + 80 * k}" cy="${cy + 48 * k}" r="${13 * k}" fill="#ff8aa0" fill-opacity=".7"/>
  </g>`;
}

// Toile d'araignée en fond (coin haut droit)
function webBg(x, y, r, color, op) {
  const lines = [], rings = [];
  for (let a = 90; a <= 180; a += 15) lines.push(`<line x1="${x}" y1="${y}" x2="${x + Math.cos((a * Math.PI) / 180) * r}" y2="${y + Math.sin((a * Math.PI) / 180) * r}"/>`);
  for (let k = 1; k <= 7; k++) { const rr = (r * k) / 7, pts = []; for (let a = 90; a <= 180; a += 15) pts.push(`${(x + Math.cos((a * Math.PI) / 180) * rr * (1 - 0.06 * Math.sin(k))).toFixed(1)},${(y + Math.sin((a * Math.PI) / 180) * rr * (1 - 0.06 * Math.sin(k))).toFixed(1)}`); rings.push(`<polyline points="${pts.join(' ')}" fill="none"/>`); }
  return `<g stroke="${color}" stroke-opacity="${op}" stroke-width="2">${lines.join('')}${rings.join('')}</g>`;
}
const confetti = (w, h, t, n = 46) => { let seed = 7; const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647); return Array.from({ length: n }, () => { const x = rnd() * w, y = rnd() * h, c = [t.colors.a, t.colors.c, '#ffffff', t.colors.b === '#ffffff' ? t.colors.a : '#20e3ff'][Math.floor(rnd() * 4)]; return `<rect x="${x.toFixed(0)}" y="${y.toFixed(0)}" width="${8 + rnd() * 8}" height="${14 + rnd() * 10}" rx="3" fill="${c}" fill-opacity=".75" transform="rotate(${(rnd() * 180).toFixed(0)} ${x.toFixed(0)} ${y.toFixed(0)})"/>`; }).join(''); };

function bannerSvg(id, t) {
  const W = 1280, H = 720, A = t.colors.a, B = t.colors.b, C = t.colors.c;
  const bg = B.toLowerCase() === '#ffffff' ? '#8a0f16' : B;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}">
  <defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${bg}"/><stop offset="1" stop-color="#05050a"/></linearGradient>
  <radialGradient id="glow" cx="0.78" cy="0.5" r="0.5"><stop offset="0" stop-color="${A}" stop-opacity=".45"/><stop offset="1" stop-color="${A}" stop-opacity="0"/></radialGradient></defs>
  <rect width="${W}" height="${H}" fill="url(#g)"/><rect width="${W}" height="${H}" fill="url(#glow)"/>
  ${webBg(W, 0, 560, '#ffffff', 0.13)}${webBg(0, H, 320, '#ffffff', 0.08).replace(/x2="([\d.]+)"/g, 'x2="$1"')}
  ${confetti(W, H, t)}
  <rect x="0" y="0" width="22" height="${H}" fill="${A}"/>
  <line x1="${W - 250}" y1="0" x2="${W - 250}" y2="150" stroke="#fff" stroke-opacity=".7" stroke-width="3"/>
  ${mascot(W - 250, 300, 1.05, t)}
  <text x="80" y="225" font-family="${FONT}" font-weight="700" font-size="120" fill="#fff" stroke="#000" stroke-opacity=".35" stroke-width="9" paint-order="stroke">SPIDER</text>
  <text x="80" y="345" font-family="${FONT}" font-weight="700" font-size="120" fill="${A}" stroke="#000" stroke-width="9" paint-order="stroke">LE CLOWN</text>
  <rect x="84" y="378" width="330" height="9" rx="4" fill="${C}"/>
  <text x="84" y="450" font-family="${FONT}" font-weight="500" font-size="31" fill="#fff" fill-opacity=".92">${t.hello.replace(/&/g, '&amp;')}</text>
  <g font-family="${FONT}" font-weight="700" font-size="27" fill="#fff">
    ${(() => { let x = 84; return ['IA', 'TÉLÉCHARGEURS', 'ANIME', 'JEUX', 'STICKERS'].map((w, i) => { const bw = w.length * 19 + 40, out = `<rect x="${x}" y="500" rx="22" ry="22" width="${bw}" height="48" fill="${i % 2 ? C : A}" fill-opacity=".95"/><text x="${x + bw / 2}" y="534" text-anchor="middle" fill="${i % 2 ? '#111' : '#fff'}">${w}</text>`; x += bw + 12; return out; }).join(''); })()}
  </g>
  <text x="84" y="676" font-family="${FONT}" font-weight="500" font-size="24" fill="#fff" fill-opacity=".6">${t.name.toUpperCase()} · V6</text>
</svg>`;
}
const logoSvg = (t) => `<svg xmlns="http://www.w3.org/2000/svg" width="512" height="512"><defs><radialGradient id="r" cx="0.5" cy="0.45" r="0.7"><stop offset="0" stop-color="${t.colors.b === '#ffffff' ? '#8a0f16' : t.colors.b}"/><stop offset="1" stop-color="#05050a"/></radialGradient></defs><rect width="512" height="512" fill="url(#r)"/>${webBg(512, 0, 420, '#fff', 0.15)}<line x1="256" y1="0" x2="256" y2="70" stroke="#fff" stroke-opacity=".7" stroke-width="3"/>${mascot(256, 190, 0.78, t)}</svg>`;

const s = await sharp();
const out = path.join(ASSETS, 'banners');
fs.mkdirSync(out, { recursive: true });
for (const [id, t] of Object.entries(THEMES)) {
  await s(Buffer.from(bannerSvg(id, t))).jpeg({ quality: 88 }).toFile(path.join(out, `${id}.jpg`));
  await s(Buffer.from(logoSvg(t))).png().toFile(path.join(out, `logo-${id}.png`));
  console.log('✔', id);
}
