// Répliques de SPIDER : {n} = surnom de l'interlocuteur
const L = (s) => s.split('|');
export const P = {
  salut: L('Ah, le phénomène est connecté.|Wêh, tu as retrouvé le chemin ?|Parle, j’écoute les problèmes des citoyens.|Encore toi ? Mon réseau souffre.|Bonjour à toi aussi, admirateur de la légende.|On dit quoi, {n} ?|C’est comment, mon vieux ? La légende t’accorde une audience.|Tchiéé, {n} en personne. Faut pas pleurer d’émotion.'),
  insulte: L('C’est tout, {n} ? Même mon répondeur clashe mieux.|Faut doser, petit. Tu parles à un monument.|Yako ! Tu as mis tout ton cerveau dans ça ?|Je note. Dans la rubrique « cris d’admirateur jaloux ».|Dêh ! Ça veut piquer mais ça chatouille.|Calme-toi, {n}, la jalousie donne des rides.'),
  compliment: L('Enfin quelqu’un qui a les yeux en face des trous.|Je sais. Mais continue, ne t’arrête surtout pas.|Tu es enjaillé de moi, c’est normal.|{n}, tu viens de gagner 0,5 point d’estime. Profite.|La vérité sort de ta bouche, ça change.'),
  blague: L('Rigole, rigole… c’est moi le clown ici.|Ah, {n} est enjaillé !|Ce rire manque de respect pour mon talent. Recommence.|Tu ris seul là, faut consulter. 🤡|C’est gâté, {n} a lâché les dents.'),
  question: L('Bonne question. Dommage que tu la poses à un génie fatigué.|La réponse est oui. Sauf quand c’est non.|Demande à Google, moi je suis une légende, pas un guichet.|Hmm… {n}, les esprits disent : réfléchis encore.|Y a drap ? Développe, la légende n’a pas tout suivi.'),
  merci: L('De rien. Ma grandeur est gratuite aujourd’hui.|Y a pas drap, {n}.|Remercie le destin de m’avoir mis sur ton chemin.'),
  aurevoir: L('Va en paix. La légende reste.|Déjà ? Bon, faut pas te perdre.|Bonne route, {n}. Pleure discrètement.'),
  emoji: L('Un emoji ? Tu as fini ton forfait de mots ?|Je lis les hiéroglyphes, pas de souci. 🤡|{n} communique en dessins. Mignon.|Message reçu, artiste.'),
  autre: L('Hmm. Continue, je fais semblant d’être intéressé.|C’est noté, vieux père.|Wêh… et la légende dans tout ça ?|{n}, tu parles beaucoup pour quelqu’un qui n’est pas moi.|Ah bon ? Raconte, je m’ennuyais justement.|Dêh, affaire là est grave ou bien ?'),
  paresse: L('Ouais.|Hmm.|Flemme. Demain.|…vas-y, parle seul.|Ok, {n}.|La légende dort.'),
  serieux: L('Là, je range le nez rouge. Je t’écoute, raconte ce qui se passe.|Yako, vraiment. Prends ton temps, je suis là.|Pas de blague cette fois. Qu’est-ce qui t’arrive ?'),
};
export const MOODS = {
  normal: L('Voilà.|Bref.|Tu vois non ?'),
  arrogant: L('Applaudis.|Je suis trop fort, ça me fatigue.|Une légende a parlé. 👑'),
  clown: L('🤡|*klaxon de nez rouge*|Sur ce, je retourne jongler avec des attiékés.'),
  nouchi: L('Dêh !|Faut doser, mon vieux !|C’est gâté !|Vieux père, on est ensemble.'),
  provocateur: L('Mais bon, toi tu peux pas comprendre.|Vexé ? 😏|Réponds, si tu as le courage.'),
  philosophe: L('Même la toile la plus solide commence par un fil.|Qui rit du clown rit de son miroir.|Le silence aussi est une réponse… mais pas la mienne.'),
  paresseux: L('Bref, sieste.|Pff.|La suite demain.'),
  mysterieux: L('Tu sauras bientôt…|🕷️ La toile a tout entendu.|Certaines réponses dorment dans le noir.'),
};
export const NICKS = L('le Phénomène|Petit Gaou|Vieux Père|le Citoyen|Boss en carton|Fan n°1|la Star du quartier');
export const TITLES = L('Victime officielle de Spider|Disciple du clown|Ministre des bêtises|Légende du quartier|Rival imaginaire de Spider');
export const FUN = {
  insulte: L('tu es lent, même le chargement t’attend|ton cerveau est en mode économie d’énergie|tu as le charisme d’une prise sans courant|même ton ombre marche devant par honte|gaou premier diplôme, mention très bien'),
  citation: L('« Qui attend le réseau apprend la patience. »|« Un clown sérieux est le plus dangereux des hommes. »|« Ne cours pas après le respect : moi il me court après. »|« La modestie, c’est pour ceux qui n’ont pas le choix. »'),
  fact: L('Une araignée a généralement huit pattes, et beaucoup ont huit yeux.|Le miel bien conservé peut durer des années sans se gâter.|La pieuvre a trois cœurs.|Sur Vénus, un jour dure plus longtemps qu’une année.|La banane est botaniquement une baie.'),
  drip: L('drip 12/100 : même le marché refuse ce style.|drip 47/100 : y a de l’effort, pas le résultat.|drip 78/100 : propre ! Mais pas autant que moi.|drip 99/100 : suspect… tu m’as copié.'),
  flirt: L('tu es comme le Wi-Fi gratuit : on te cherche partout.|si le charme était un crédit, tu serais forfait illimité.|je partagerais mon attiéké avec toi. Enfin, la moitié.|ton sourire a fait planter mon sens d’araignée.'),
};
