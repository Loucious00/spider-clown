# 🕷️🤡 SPIDER THE CLOWN — Mettre le site en ligne (guide pas à pas)

Guide écrit pour un débutant : fais les étapes **dans l'ordre**. Compte environ 1 h la première fois
(la construction sur Render prend 8 à 12 minutes, c'est normal).

---

## 0. Comprendre ce que tu as (2 minutes)

```
Visiteur (navigateur)
        │   https://ton-site.onrender.com
        ▼
web/server.js ──► sert les pages (web/public) et l'API du site
        │
web/manager.js ─► lance UN robot (index.js = ton bot Spider habituel, inchangé) par numéro lié
        │
        ▼
MongoDB Atlas ──► garde les sessions WhatsApp (chiffrées) pour qu'elles survivent aux redémarrages
```

- Chaque visiteur est **le propriétaire de son propre robot**, sur son propre numéro.
- Toi (YOANN) : ton numéro est reconnu comme **propriétaire du site** (badge 👑 sur le tableau de bord + page `/admin`).
  Tu n'as **aucun accès** aux WhatsApp des autres visiteurs.
- Où modifier quoi : textes → `web/public/index.html` · couleurs → début de `web/public/css/site.css` ·
  photos de fond → `scripts/fetch-photos.js` · réglages → `render.yaml`.

---

## 1. Préparer le dossier (Termux)

⚠️ Dézippe dans un **nouveau** dossier : ton bot actuel (`~/spider-V15`) et sa session ne doivent pas être touchés.

```sh
cd ~
unzip -o spider-V15-site.zip -d spider-site
cd spider-site/spider-V15
```

(Si le zip est ailleurs, change le chemin, par exemple `~/storage/downloads/spider-V15-site.zip`.)
Ne copie **pas** `session/` ni `.env` ici : le site fabrique ses propres sessions.

## 2. (Optionnel) Essayer sur ton téléphone avant de publier

```sh
npm install
ADMIN_PASSWORD=unmotdepasse8car npm run web
```

Ouvre `http://localhost:3000` dans le navigateur du téléphone. Arrête avec `Ctrl + C`.

⚠️ Si tu relies **ton** numéro ici pendant que ton bot Termux tourne aussi, WhatsApp aura deux robots sur le même
numéro et tu auras des **doubles réponses**. Arrête l'autre d'abord, ou utilise un autre numéro pour les essais.

## 3. Mettre le code sur GitHub (Render lit GitHub)

1. Crée un compte sur <https://github.com> (dans le navigateur).
2. Dans Termux :

```sh
pkg install git gh
git config --global user.name "TonNom"
git config --global user.email "ton@email.com"
gh auth login
```

   Réponds : `GitHub.com` → `HTTPS` → `Y` → `Login with a web browser`. Termux affiche un code : ouvre
   <https://github.com/login/device> dans ton navigateur, entre le code, valide.

3. Envoie le projet (dépôt **privé**) :

```sh
git init -b main
git add .
git commit -m "Site Spider"
gh repo create spider-clown --private --source=. --push
```

Le fichier `.gitignore` empêche d'envoyer `session/`, `.env`, `data/db.json` et `web-data/`. **Ne mets jamais**
de mot de passe ou d'adresse MongoDB dans un fichier du projet.

## 4. MongoDB Atlas (la mémoire du site, gratuit)

Sans lui, Render efface les sessions à chaque redémarrage et chaque visiteur devrait se reconnecter.

1. Crée un compte sur <https://www.mongodb.com/cloud/atlas> puis un cluster **M0 (gratuit)**, région proche de
   Render (Frankfurt / Paris).
2. Menu **Database Access** → *Add New Database User* : nom `spider`, mot de passe fait **uniquement de lettres et
   de chiffres** (pas de `@ : / ?`), rôle *Read and write to any database*.
3. Menu **Network Access** → *Add IP Address* → **Allow access from anywhere** (`0.0.0.0/0`).
   (Render gratuit n'a pas d'adresse IP fixe ; la base reste protégée par le mot de passe.)
4. **Database → Connect → Drivers** : copie l'adresse qui ressemble à
   `mongodb+srv://spider:<password>@cluster0.xxxxx.mongodb.net/?retryWrites=true&w=majority`
   puis remplace `<password>` par ton mot de passe (sans les `<` `>`). Garde-la pour l'étape 5.

## 5. Render (l'hébergement)

1. Crée un compte sur <https://render.com> (tu peux te connecter avec GitHub).
2. **New +** → **Blueprint** → choisis le dépôt `spider-clown` (autorise l'accès à GitHub si Render le demande).
3. Render lit `render.yaml` et te demande **deux valeurs secrètes** — tape-les directement dans Render :
   - `ADMIN_PASSWORD` : ton mot de passe pour la page `/admin` (8 caractères minimum) ;
   - `MONGODB_URI` : l'adresse de l'étape 4.
4. Clique **Apply**. Attends la fin de la construction (8 à 12 min). Quand l'état passe à **Live**, ouvre l'adresse
   `https://….onrender.com`.

> Ne change **jamais** `SESSION_SECRET` ensuite (Render l'a généré) : les sessions sauvegardées deviendraient
> illisibles.

**Si Render refuse le Blueprint (carte bancaire demandée, etc.)** — méthode manuelle : **New + → Web Service** →
ton dépôt → *Runtime* **Docker**, *Dockerfile Path* `./Dockerfile.web`, *Instance Type* **Free**, *Health Check Path*
`/healthz`. Ajoute dans *Environment* : `ADMIN_PASSWORD`, `MONGODB_URI`, `SESSION_SECRET` (une longue suite de
caractères au hasard, 32 minimum, à ne plus jamais changer), `OWNER_NAME=YOANN`, `MAX_SESSIONS=2`.

**Mettre à jour plus tard** : modifie les fichiers puis `git add . && git commit -m "maj" && git push` — Render
reconstruit tout seul.

## 6. Garder le site éveillé

Sur l'offre gratuite, Render endort le service après ~15 minutes sans visite. Le site se ping lui-même toutes les
10 minutes, mais mets aussi un **moniteur externe** :

1. Compte gratuit sur <https://uptimerobot.com> → **Add New Monitor** → type *HTTP(s)*.
2. URL : `https://ton-site.onrender.com/healthz` · intervalle : 5 minutes.

Réalité à connaître : Render peut changer ses règles sur les services gratuits, et un service endormi met 10 à
40 secondes à se réveiller (les robots se reconnectent seuls, car leurs sessions sont dans MongoDB).
Le plan gratuit offre environ 750 heures par mois : un seul service allumé 24 h/24 tient dedans.

## 7. Premier test

1. Ouvre le site → **Connecter WhatsApp** → choisis ton pays, écris ton numéro, coche la case → **Générer mon code**.
2. Dans WhatsApp : *Paramètres → Appareils connectés → Associer un appareil → Associer avec un numéro de téléphone
   à la place* → tape le code de 8 caractères affiché sur le site.
3. Quand le site affiche « Spider est connecté », ouvre dans WhatsApp ta discussion **avec toi-même** et envoie `.menu`.
4. Va sur `/dashboard` : statut, messages, commandes, dernière activité.

**Être reconnu comme propriétaire** : le site te reconnaît quand le numéro lié est `OWNER_NUMBER`. Par défaut c'est le
numéro du créateur déjà inscrit dans le bot (`22872882664`). Si le tien est différent, ajoute `OWNER_NUMBER`
(chiffres seulement, indicatif compris, ex. `22890123456`) dans Render → *Environment*. Page admin : `/admin`
(mot de passe `ADMIN_PASSWORD`) : voir les connexions, relancer, déconnecter, bannir.

**Mode du bot** : par défaut il est en mode *discret* (il ignore les autres personnes). Pour qu'il réponde à tout le
monde : `.mode public` (ou `.mode groupes`).

## 8. Les réglages (variables d'environnement)

| Nom | Rôle |
|---|---|
| `ADMIN_PASSWORD` | mot de passe de `/admin` (8 caractères minimum, sinon l'admin est désactivé) |
| `MONGODB_URI` | adresse de la base Atlas (sinon : stockage local, perdu au redémarrage sur Render) |
| `SESSION_SECRET` | clé de chiffrement des sessions — **ne jamais changer** |
| `OWNER_NAME` / `OWNER_NUMBER` | nom affiché (YOANN) / numéro reconnu comme propriétaire |
| `MAX_SESSIONS` | nombre de robots en même temps (2 par défaut ; 1 place est réservée au propriétaire) |
| `ACCESS_CODE` | (facultatif) code à demander aux visiteurs, pour limiter à tes amis |
| `KEEP_ALIVE` | `0` pour couper le ping automatique |

Chaque robot consomme 150 à 190 Mo de mémoire : l'offre gratuite (512 Mo) en tient **2** au maximum.

## 9. Si ça ne marche pas

| Symptôme | Que faire |
|---|---|
| La construction échoue | Render → *Logs*. Vérifie *Dockerfile Path* = `./Dockerfile.web`. |
| « Complet pour le moment » | `MAX_SESSIONS` atteint. Déconnecte quelqu'un depuis `/admin` ou augmente la valeur (attention à la mémoire). |
| `/admin` affiche « Fichiers locaux » | MongoDB non connecté : vérifie `MONGODB_URI`, le mot de passe (lettres et chiffres), le *Network Access* `0.0.0.0/0`. |
| `/admin` refuse l'entrée | `ADMIN_PASSWORD` absent ou trop court (8 caractères minimum). |
| WhatsApp refuse le code | Il expire vite : clique **Nouveau code** (après ~75 s) et tape-le tout de suite. Mets WhatsApp à jour. |
| Le bot répond deux fois | Le même numéro est lié ici **et** dans Termux : arrête l'un des deux. |
| `.play` échoue sur Render | YouTube bloque souvent les serveurs d'hébergement : c'est une limite de l'hébergeur, pas un bug du site. |
| Pas de photos de fond | Wikimedia était injoignable pendant la construction : fonds dégradés. Relance un déploiement (*Manual Deploy*). |

## 10. Limites à connaître (honnêteté)

- **Rien n'a été testé avec un vrai WhatsApp, un vrai Render ou un vrai MongoDB Atlas** : j'ai testé le site avec un
  faux robot, un faux pilote MongoDB et un vrai navigateur (17 tests automatiques, `npm test`). Le premier vrai essai
  sera le tien — si quelque chose cloche, copie-moi le message d'erreur de Render (*Logs*).
- **Photos** : choisies sur Wikimedia Commons (licences libres CC0 / domaine public / CC BY / CC BY-SA, vérifiées par
  `scripts/fetch-photos.js` pendant la construction, avec la section « Crédits photos » générée toute seule).
  Je n'ai pas pu les regarder : si une image ne te plaît pas, change son nom dans ce fichier et relance `npm run photos`.
- **WhatsApp** : les robots non officiels peuvent faire restreindre un compte, surtout avec beaucoup de visiteurs.
  Le site le dit clairement avant chaque connexion, et chaque visiteur peut se déconnecter depuis le site ou depuis
  WhatsApp → Appareils connectés.
- **Confidentialité** : les clés de session sont stockées **chiffrées** sur le serveur ; l'administrateur du serveur
  (toi) pourrait techniquement les utiliser. Le site l'annonce dans la case de consentement. Ne les utilise jamais.
- Une commande `.eteindre` envoyée par un visiteur ne fait que relancer son robot.
