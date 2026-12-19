// ============================================================
//  Écritures de fichiers « à l'épreuve des plantages »
//  Un fichier n'est jamais écrit « en place » : on écrit à côté puis on renomme.
//  Si le processus est tué en plein milieu (Android qui coupe Termux, manque de
//  mémoire, coupure de courant du conteneur…), l'ancien fichier reste intact au
//  lieu de devenir un JSON tronqué — cause classique de sessions WhatsApp perdues,
//  de « Bad MAC » et de messages « en attente ».
// ============================================================
import fs from 'node:fs';
import path from 'node:path';

let counter = 0;
const tmpName = (file) => `${file}.tmp-${process.pid}-${++counter}`;

export function writeFileAtomicSync(file, data, { sync = false } = {}) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = tmpName(file);
  try {
    const fd = fs.openSync(tmp, 'w');
    try { fs.writeSync(fd, data); if (sync) { try { fs.fsyncSync(fd); } catch {} } } finally { fs.closeSync(fd); }
    fs.renameSync(tmp, file);
  } catch (e) { try { fs.unlinkSync(tmp); } catch {} throw e; }
}

export async function writeFileAtomic(file, data, { sync = false } = {}) {
  await fs.promises.mkdir(path.dirname(file), { recursive: true });
  const tmp = tmpName(file);
  try {
    const fh = await fs.promises.open(tmp, 'w');
    try { await fh.writeFile(data); if (sync) { try { await fh.sync(); } catch {} } } finally { await fh.close(); }
    await fs.promises.rename(tmp, file);
  } catch (e) { try { await fs.promises.unlink(tmp); } catch {} throw e; }
}

// Lit un JSON ; si le fichier principal est absent/abîmé, essaie la copie « .bak ».
export function readJsonSafe(file, reviver) {
  for (const f of [file, file + '.bak']) {
    try { return { data: JSON.parse(fs.readFileSync(f, 'utf8'), reviver), from: f }; } catch {}
  }
  return { data: null, from: null };
}

// Copie « .bak » seulement si le fichier courant est un JSON valide (on ne propage jamais une corruption)
export function backupJson(file, { minIntervalMs = 0, state = {} } = {}) {
  try {
    if (minIntervalMs && Date.now() - (state.t || 0) < minIntervalMs) return false;
    const raw = fs.readFileSync(file, 'utf8');
    JSON.parse(raw);
    writeFileAtomicSync(file + '.bak', raw);
    state.t = Date.now();
    return true;
  } catch { return false; }
}

export function rmrf(p) { try { if (p) fs.rmSync(p, { recursive: true, force: true }); } catch {} }

// Supprime les fichiers/dossiers d'un dossier dont le nom correspond et plus vieux que maxAgeMs
export function pruneOld(dir, test, maxAgeMs) {
  let n = 0;
  try {
    for (const name of fs.readdirSync(dir)) {
      if (!test(name)) continue;
      const p = path.join(dir, name);
      try { if (Date.now() - fs.statSync(p).mtimeMs > maxAgeMs) { rmrf(p); n++; } } catch {}
    }
  } catch {}
  return n;
}
