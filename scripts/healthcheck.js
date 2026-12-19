// Sonde Docker : le bot écrit data/.alive toutes les 30 s tant qu'il est connecté à WhatsApp.
import fs from 'node:fs';
import path from 'node:path';
const file = path.join(path.dirname(process.env.DATA_FILE || './data/db.json'), '.alive');
try {
  const age = Date.now() - fs.statSync(file).mtimeMs;
  process.exit(age < 180000 ? 0 : 1);
} catch { process.exit(1); }
