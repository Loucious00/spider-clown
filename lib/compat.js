// ============================================================
//  Compatibilité Node ancien — à importer en tout premier, avant tout le reste
// ============================================================
//  Beaucoup d'hébergeurs gratuits/bon marché imposent encore Node 16 ou 17.
//  Ce bot utilise `fetch` (natif seulement depuis Node 18) et `AbortSignal.timeout`
//  (natif seulement depuis Node 16.14 / stable 17.3). Sans cette rustine, la
//  moindre commande réseau (IA, téléchargeurs, web, anime…) plante aussitôt
//  avec une erreur du genre "fetch is not defined" ou "AbortSignal.timeout is
//  not a function" — ce qui peut laisser le bot comme bloqué après une seule
//  commande si rien n'avertit clairement de la cause.
// ============================================================

export const nodeMajor = Number(process.versions.node.split('.')[0]);
export const nodeVersion = process.versions.node;
export const warnings = [];

// ---- AbortSignal.timeout(ms) ----
if (typeof AbortSignal.timeout !== 'function') {
  AbortSignal.timeout = function timeout(ms) {
    const ctrl = new AbortController();
    const t = setTimeout(() => ctrl.abort(new Error('TimeoutError')), ms);
    if (t.unref) t.unref();
    return ctrl.signal;
  };
  warnings.push('AbortSignal.timeout() absent de ce Node — rustine appliquée.');
}

// ---- fetch / Headers / Request / Response ----
if (typeof globalThis.fetch !== 'function') {
  try {
    const nf = await import('node-fetch');
    globalThis.fetch = nf.default;
    globalThis.Headers = nf.Headers;
    globalThis.Request = nf.Request;
    globalThis.Response = nf.Response;
    warnings.push('fetch natif absent de ce Node — relais via node-fetch (npm install node-fetch).');
  } catch {
    warnings.push(
      '⚠️ fetch est absent de ce Node et node-fetch n’est pas installé : TOUTES les commandes réseau ' +
      '(.ia, .dl, .mp3, .meteo, .anime…) vont échouer. Lance « npm install node-fetch », ou passe à Node 18+.',
    );
  }
}

if (warnings.length) {
  console.warn(`\n🕷️ Compatibilité Node ${nodeVersion} :`);
  for (const w of warnings) console.warn('   ' + w);
  if (nodeMajor < 18) console.warn(`   💡 Recommandé : Node 18 ou plus récent si ton hébergeur le permet (évite ce genre de rustine).\n`);
  else console.warn('');
}
