// ============================================================
//  Page « Commandes » : la liste vient du VRAI registre du bot (aucune liste écrite à la main)
// ============================================================
import { execFile } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

export function permissionOf(d) {
  if (d.owner) return 'owner';
  if (d.mod) return 'mod';
  if (d.premium) return 'premium';
  if (d.admin) return 'admin';
  if (d.open) return 'everyone';
  return 'standard';
}
export const PERMISSION_LABELS = {
  owner: 'Propriétaire uniquement',
  mod: 'Modérateurs et propriétaire',
  premium: 'Premium',
  admin: 'Admins du groupe',
  everyone: 'Tout le monde',
  standard: 'Selon le mode du bot',
};

// Catégories « virtuelles » : quelques commandes de la catégorie « spider » regroupées à part
const VIRTUAL = {
  nouchi: { emoji: '🗣️', name: 'Nouchi & humeur', slogan: 'Le bot parle comme toi, avec l’humeur du jour', names: ['nouchi', 'humeur', 'clown', 'resetmood'] },
  profil: { emoji: '👤', name: 'Profil & classement', slogan: 'Ton profil Spider, ton rang, ta réputation', names: ['profile', 'top', 'rep', 'monsurnom', 'spiderreset'] },
};

const GROUPS = [
  { id: 'general', label: 'Général', emoji: '🏠', cats: ['bot', 'meta', 'web', 'outils', 'maj'] },
  { id: 'divertissement', label: 'Divertissement', emoji: '🎉', cats: ['fun', 'jeux', 'anime', 'sticker', 'image', 'audio', 'dl', 'ia'] },
  { id: 'nouchi', label: 'Nouchi', emoji: '🗣️', cats: [], virtual: ['nouchi'] },
  { id: 'personnalite', label: 'Personnalité', emoji: '🤡', cats: ['spider'] },
  { id: 'profil', label: 'Profil utilisateur', emoji: '👤', cats: ['carnet'], virtual: ['profil'] },
  { id: 'groupes', label: 'Groupes', emoji: '👥', cats: ['toile', 'statut'] },
  { id: 'administration', label: 'Administration', emoji: '🛡️', cats: ['bouclier', 'alerte', 'owner'] },
  { id: 'configuration', label: 'Configuration', emoji: '⚙️', cats: ['costume', 'auto'] },
];

export function buildView(raw) {
  const cmds = (raw.commands || []).filter((d) => !d.hidden);
  const reserved = new Map();
  for (const [vid, v] of Object.entries(VIRTUAL)) for (const n of v.names) reserved.set(n, vid);
  const entry = (d) => {
    const permission = permissionOf(d);
    return {
      name: d.name,
      aliases: d.aliases || [],
      desc: d.desc || '',
      usage: `.${d.name}${d.usage ? ` ${d.usage}` : ''}`,
      sub: d.sub || '',
      permission,
      permissionLabel: PERMISSION_LABELS[permission],
      premium: !!d.premium,
      groupOnly: !!d.group,
    };
  };
  const placed = new Set();
  const groups = [];
  for (const g of GROUPS) {
    const categories = [];
    for (const key of g.cats) {
      const c = raw.cats?.[key];
      if (!c) continue;
      const list = cmds.filter((d) => d.cat === key && !reserved.has(d.name));
      list.forEach((d) => placed.add(d.name));
      categories.push({ id: key, emoji: c.emoji, name: c.name, slogan: c.slogan, commands: list.map(entry) });
    }
    for (const vid of g.virtual || []) {
      const v = VIRTUAL[vid];
      const list = cmds.filter((d) => reserved.get(d.name) === vid);
      list.forEach((d) => placed.add(d.name));
      categories.push({ id: vid, emoji: v.emoji, name: v.name, slogan: v.slogan, commands: list.map(entry) });
    }
    groups.push({ id: g.id, label: g.label, emoji: g.emoji, categories: categories.filter((c) => c.commands.length) });
  }
  // Filet de sécurité : une catégorie inconnue (future) n'est jamais perdue
  const rest = cmds.filter((d) => !placed.has(d.name));
  if (rest.length) groups.push({ id: 'autres', label: 'Autres', emoji: '✨', categories: [{ id: 'autres', emoji: '✨', name: 'Autres commandes', slogan: '', commands: rest.map(entry) }] });
  const out = groups.filter((g) => g.categories.length);
  const total = out.reduce((n, g) => n + g.categories.reduce((m, c) => m + c.commands.length, 0), 0);
  return { ok: true, total, games: raw.games || 0, groups: out };
}

// Lance scripts/export-commands.js dans un processus séparé (aucun fichier du vrai bot n'est touché)
export function loadCommands({ root, timeoutMs = 90000 } = {}) {
  return new Promise((resolve, reject) => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'spider-cmds-'));
    const env = {
      PATH: process.env.PATH, HOME: process.env.HOME || tmp, ENV_FILE: '/dev/null', LOW_MEMORY: '1',
      DATA_FILE: path.join(tmp, 'db.json'), SESSION_DIR: path.join(tmp, 'session'), LOG_DIR: path.join(tmp, 'logs'),
      NODE_OPTIONS: '--max-old-space-size=200',
    };
    execFile(process.execPath, [path.join(root, 'scripts', 'export-commands.js')], { cwd: root, env, timeout: timeoutMs, maxBuffer: 32 * 1024 * 1024 }, (err, stdout) => {
      fs.rm(tmp, { recursive: true, force: true }, () => {});
      if (err) return reject(new Error(`export des commandes impossible : ${String(err.message).split('\n')[0]}`));
      const i = stdout.lastIndexOf('@@SPIDER-COMMANDS@@');
      if (i < 0) return reject(new Error('export des commandes : sortie inattendue'));
      try { resolve(buildView(JSON.parse(stdout.slice(i + '@@SPIDER-COMMANDS@@'.length)))); } catch (e) { reject(new Error(`export des commandes illisible : ${e.message}`)); }
    });
  });
}
