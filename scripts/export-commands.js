// Exporte la liste des commandes du bot (JSON) pour le site web.
// Lancé dans un processus à part par web/commands.js : le serveur web ne charge jamais tout le bot en mémoire.
import '../lib/env.js';
import '../commands/index.js';
import { registry, CATS } from '../lib/core.js';
import { GAMES } from '../lib/games/index.js';

const commands = [...registry.values()].map((d) => ({
  name: d.name,
  aliases: d.aliases || [],
  cat: d.cat,
  sub: d.sub || '',
  desc: d.desc || '',
  usage: d.usage || '',
  owner: !!d.owner,
  mod: !!d.mod,
  premium: !!d.premium,
  admin: !!d.admin,
  group: !!d.group,
  botAdmin: !!d.botAdmin,
  open: !!d.open,
  hidden: !!d.hidden,
}));
const cats = Object.fromEntries(Object.entries(CATS).map(([k, v]) => [k, { emoji: v[0], name: v[1], out: v[2], slogan: v[3] }]));
process.stdout.write(`\n@@SPIDER-COMMANDS@@${JSON.stringify({ commands, cats, games: GAMES.length })}\n`, () => process.exit(0));
