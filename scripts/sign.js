// Régénère la signature d'intégrité de lib/integrity.js après un changement
// LÉGITIME de CREATOR (ex : tu changes de numéro). Usage : npm run sign
import fs from 'node:fs';
import crypto from 'node:crypto';
import { CREATOR } from '../lib/integrity.js';

const hash = crypto.createHash('sha256').update(JSON.stringify(CREATOR)).digest('hex');
const file = new URL('../lib/integrity.js', import.meta.url);
const src = fs.readFileSync(file, 'utf8');
if (!/const SIGNATURE = '[0-9a-f]*';/.test(src)) { console.error('❌ Motif SIGNATURE introuvable dans lib/integrity.js : le fichier a été restructuré, édite-le à la main.'); process.exit(1); }
const next = src.replace(/const SIGNATURE = '[0-9a-f]*';/, `const SIGNATURE = '${hash}';`);
if (next === src) console.log('✅ Signature déjà à jour pour :', CREATOR.pseudo, CREATOR.number);
else { fs.writeFileSync(file, next); console.log('✅ Signature mise à jour pour :', CREATOR.pseudo, CREATOR.number); }
console.log('   Empreinte :', hash);
