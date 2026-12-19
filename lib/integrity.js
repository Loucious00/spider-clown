// ============================================================
//  🕷️ Identité du créateur — signature d'intégrité
// ============================================================
//  Ce fichier établit QUI a créé ce bot (crédit, affiché dans le bot)
//  et détecte si cette identité a été modifiée depuis la dernière signature.
//
//  Important, pour que ça reste honnête :
//  - Ceci ne donne AUCUN accès à distance à qui que ce soit. Le pouvoir réel
//    (qui est admin du bot, qui a le premium) reste entièrement dans
//    config.js → `owners`, que le déploiement choisit et voit clairement.
//  - Ceci ne chiffre ni n'empêche techniquement la modification du code :
//    n'importe qui avec accès aux fichiers peut éditer n'importe quel
//    fichier JavaScript, signature comprise, et la régénérer pour lui-même.
//    Ce que ça fait réellement : rendre une modification de l'identité
//    du créateur immédiatement visible (badge ⚠️ au lieu de silence),
//    au lieu de permettre à quelqu'un de simplement remplacer un nom
//    sans que ça se voie nulle part.
//
//  Pour changer légitimement ces informations (si c'est TON bot et que tu
//  changes de numéro, par exemple), modifie CREATOR ci-dessous puis lance :
//      npm run sign
// ============================================================
import crypto from 'node:crypto';

export const CREATOR = Object.freeze({
  pseudo: 'Spider 🕷️ yoyo',
  number: '22872882664',
});

// Empreinte attendue de CREATOR, régénérée par `npm run sign`. Ne pas éditer à la main.
const SIGNATURE = 'bc4eb1e8064ec364a42dc90cf71a37f9e8dca09f6766a47af053367d1ef2e7b2';

function fingerprint() {
  return crypto.createHash('sha256').update(JSON.stringify(CREATOR)).digest('hex');
}

// true si CREATOR n'a pas été modifié depuis la dernière signature (npm run sign)
export function verify() {
  return fingerprint() === SIGNATURE;
}

export function isCreator(num) {
  return String(num || '').replace(/\D/g, '') === CREATOR.number;
}

export function badge() {
  return verify() ? '✅ Identité vérifiée' : '⚠️ Identité modifiée depuis la signature (lance : npm run sign)';
}

export function creditLine() {
  return `${CREATOR.pseudo} · +${CREATOR.number}`;
}
