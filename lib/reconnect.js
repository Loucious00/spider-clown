// ============================================================
//  Politique de reconnexion (pure, testable sans WhatsApp)
// ============================================================
//  Codes de fermeture WhatsApp (DisconnectReason de Baileys) :
//   401 déconnecté depuis le téléphone · 403 refusé · 408 délai dépassé/connexion perdue
//   411 incompatibilité multi-appareils · 428 connexion fermée · 440 session ouverte ailleurs
//   500 session abîmée · 503 service indisponible · 515 redémarrage demandé (normal après un jumelage)
// ============================================================
export const CODES = { loggedOut: 401, forbidden: 403, timedOut: 408, multideviceMismatch: 411, connectionClosed: 428, connectionReplaced: 440, badSession: 500, unavailable: 503, restartRequired: 515 };

// 2 s, 4 s, 8 s, 16 s, 32 s, puis 60 s max, avec un peu d'aléa pour ne pas marteler les serveurs
export function backoff(attempt, rnd = Math.random) {
  const base = Math.min(60000, 2000 * 2 ** Math.min(Math.max(attempt - 1, 0), 5));
  return base + Math.floor(rnd() * 1000);
}

// → { action: 'retry' | 'restart' | 'logout' | 'halt', delay, reason }
export function decide(code, attempt = 1, rnd = Math.random) {
  switch (code) {
    case CODES.restartRequired:
      return { action: 'restart', delay: 0, reason: 'Redémarrage demandé par WhatsApp (normal juste après un jumelage)' };
    case CODES.loggedOut:
      return { action: 'logout', delay: 0, reason: 'Session déconnectée depuis le téléphone (Appareils connectés)' };
    case CODES.connectionReplaced:
      return { action: 'halt', delay: 0, reason: "Cette session WhatsApp est déjà utilisée par UN AUTRE programme : le même dossier session lancé deux fois (ex : Termux ET serveur en même temps, ou deux bots). Deux instances sur la même session = plantages et messages « en attente » garantis. Arrête l'autre instance, puis relance celle-ci." };
    case CODES.forbidden:
      return { action: 'retry', delay: Math.max(60000, backoff(attempt, rnd)), reason: 'Accès refusé (403) : le numéro est peut-être restreint par WhatsApp. Nouvelle tentative dans un moment.' };
    case CODES.badSession:
      return { action: 'retry', delay: backoff(attempt, rnd), reason: 'Session abîmée (500)', heal: attempt >= 3 };
    default:
      return { action: 'retry', delay: backoff(attempt, rnd), reason: `Connexion perdue (${code ?? 'inconnu'})` };
  }
}
