> 🌐 **Site web officiel** (connexion par code de jumelage ou QR, tableau de bord, admin) : voir [DEPLOIEMENT.md](DEPLOIEMENT.md).

# 🕷️🤡 Spider le Clown — V6.9 (pack V12)

Bot WhatsApp **discret** et **farceur** (Spider-Man version clown) : IA, téléchargeurs, anime, stickers signés, studio photo/son, jeux de société (Loup-Garou, Uno, Yams, et deux jeux jouables **seul contre une IA**), protections de groupe, statuts de groupe, anti vue unique, alertes (bugs + signalements), modérateurs et commandes premium.

## 🆕 V6.9 (pack V12) — 11 jeux de mots et de soirée

Mots éclair (une lettre, 45 s), Petit Bac, Chaîne de mots (aussi contre l'IA), Course de frappe, Calcul mental, Qui veut gagner (solo, jokers), Duel de réflexes, Patate chaude, Drapeaux, Action ou vérité, Course de chevaux. Liste complète avec `.jeux`, règles avec `.regle <jeu>`.

**Dictionnaire facultatif** : dépose un fichier `data/mots.txt` (un mot par ligne, au moins 1000 mots) et *Mots éclair* et *Chaîne de mots* ne valideront plus que de vrais mots. Sans fichier, le bot filtre seulement les faux mots évidents ; l'hôte ou un admin peut annuler un mot avec `.refusemot mot`, et valider un mot inconnu du Petit Bac avec `.acceptemot mot`.

## V6.8 (pack V11) — 7 nouveaux jeux

Bataille navale (solo contre une IA ou à deux), Quiz (90+ questions), Memory, 2048, Démineur, Anagramme et Plus ou moins. Détails dans la section *Jeux de société* plus bas. Un jeu **solo** (2048) démarre tout de suite, sans salle d'attente.

## V6.7 — Ce qui change (corrige « message en attente » et les plantages sur les médias)

**Pourquoi « message en attente » et plantages ?** Les causes réelles trouvées dans la V6.6 :
1. **Baileys 6.x** ne relie pas le numéro de téléphone d'une personne à son identifiant LID (WhatsApp utilise les deux depuis 2025) → clés de chiffrement qui ne correspondent plus (« Bad MAC ») → l'autre voit **« En attente de ce message »**. → mise à jour vers **Baileys 7.0.0-rc14**.
2. **Médias chargés entièrement en mémoire** (vidéo 60 Mo copiée 3-4 fois) → sur Termux/petit serveur le système **tue** le bot, parfois en pleine écriture de session → session abîmée → messages en attente. → les médias restent maintenant **sur le disque** (téléchargement → ffmpeg → envoi), 1 tâche lourde à la fois sur petite machine, taille vérifiée **avant** téléchargement.
3. **Écritures de session non protégées** : un arrêt brutal laissait un fichier de clé tronqué (ou un `creds.json` vide = session perdue). → écritures **atomiques**, réparation automatique au démarrage, copie de secours de `creds.json`, attente des écritures avant de quitter.
4. **WhatsApp ne pouvait pas redemander un message envoyé** (le bot ne s'en souvenait plus après un redémarrage) → mémoire persistante des messages envoyés (`getMessage`), **jamais de faux message vide**.
5. **Deux instances sur la même session** (ex : Termux ET serveur) → elles se chassent mutuellement (erreur 440). → **verrou** : un seul processus par session ; si WhatsApp signale « session ouverte ailleurs », le bot s'arrête de se reconnecter et l'explique.
6. Sur Termux : `sharp` et `wa-sticker-formatter` **n'existent pas pour Android** et les processus enfants (ffmpeg, yt-dlp) sont tués par Android. → stickers faits par **ffmpeg** (aucune dépendance native), messages d'erreur clairs (« ffmpeg interrompu (SIGKILL)… »), guide Termux ci-dessous.

⚠️ *Aucun programme ne peut promettre « zéro message en attente » à vie : WhatsApp peut en afficher lors d'une vraie panne réseau. Mais les causes ci-dessus (celles du bot) sont traitées, et si ça arrive, `.reparer` et `.logs baileys` disent quoi faire.*

### Nouveautés WhatsApp prises en charge (nov. 2026) — `.nouveautes`
| Nouveauté WhatsApp | Dans le bot |
|---|---|
| Messages programmés (10 min → 14 j) | `.planifier` (texte, photo, vidéo) · `.planifies` · `.annulerplan` — ex : `.planifier demain 9h Bon courage`, `.planifier 25/12 08:00 Joyeux Noël`, `.planifier 2h30m …` |
| Groupes jusqu'à 1 500 membres | `.capacite` ; `.membres` et `.tagall` envoient la liste en plusieurs messages (200 par message) |
| Messages texte à vue unique | l'anti vue unique tente de les capturer (WhatsApp les protège : si l'appareil lié ne reçoit pas le texte, rien à capturer) |
| Étiquettes de membre | `.etiquettemoi` (expérimental) |
| Réactions-stickers | reçues sans erreur |
| Stickers sonores (déc. 2026) | 🟡 `.stickeraudio` (alias `.sa`, `.sticker son`) : une vidéo → sticker animé qui joue le son de la vidéo. Envoi **expérimental** (format non publié par WhatsApp, reconstitué par la communauté) ; s'il est refusé, le bot envoie le sticker et son son séparément |
| Zaps, sauvegarde cloud, thèmes partagés | ❌ réservés aux applications officielles, non exposés par l'API utilisée |

Nouvelles commandes de santé (propriétaire) : **`.reparer`** (dans un groupe, `.reparer 336…` ou `.reparer tout`), **`.logs`** / **`.logs baileys`**, et un **`.diagnostic`** enrichi (version de Baileys, mémoire, files d'attente, incidents de chiffrement).

## Installation

```bash
npm install            # Node 20 ou plus (Baileys 7)
cp .env.example .env   # puis édite : PAIRING_NUMBER et OWNERS
npm run doctor         # vérifie ffmpeg, yt-dlp, Node, dossiers, réseau… et dit quoi corriger
sh scripts/run.sh      # lance le bot ET le relance s'il s'arrête (ou : npm start)
```
Au premier lancement le bot affiche un **code de jumelage** (WhatsApp ▸ Appareils connectés ▸ Associer avec un numéro) ou un QR code si `PAIRING_NUMBER` est vide.

### 📱 Termux (Android)
```bash
pkg install git -y && git clone … && cd spider-le-clown-v6   # ou copie le dossier
sh scripts/install-termux.sh      # nodejs-lts, ffmpeg, python, yt-dlp, dépendances
nano .env                         # PAIRING_NUMBER=… OWNERS=…
sh scripts/run.sh
```
Le bot détecte Termux et passe en **mode économe** (1 tâche lourde à la fois, médias ≤ 48 Mo, redémarrage propre avant de manquer de mémoire). **Pour que ça ne plante plus :**
- Réglages Android ▸ Applications ▸ **Termux ▸ Batterie ▸ Sans restriction** ; garde la notification *wake lock* de Termux.
- **Android 14+** : Options pour les développeurs ▸ **« Désactiver les restrictions de processus enfants »**.
- **Android 12/13** (le « phantom process killer » tue ffmpeg/yt-dlp : `Process completed (signal 9)`), via ADB :
  `adb shell "settings put global settings_enable_monitor_phantom_procs false"` puis
  `adb shell "device_config set_sync_disabled_for_tests persistent"` et `adb shell "device_config put activity_manager max_phantom_processes 2147483647"`.
- `sharp` (effets sur images : `.flou`, `.meme`…) n'existe pas pour Android : ces commandes l'indiquent clairement ; **stickers, audio, vidéo, téléchargeurs marchent sans**. Essai facultatif : `WITH_SHARP=1 sh scripts/install-termux.sh`.

### 🖥️ Serveur
- **Docker** (le plus simple) : `cp .env.example .env && docker compose up -d --build` · code de jumelage : `docker compose logs -f spider` · arrêt : `docker compose stop`. Les dossiers `session/`, `data/`, `logs/` sont conservés sur le disque.
- **Debian/Ubuntu sans Docker** : `bash scripts/install-server.sh`, puis **PM2** (`pm2 start ecosystem.config.cjs && pm2 save && pm2 startup`) ou **systemd** (`scripts/spider.service`).
- Petit VPS (512 Mo – 1 Go) : mets `LOW_MEMORY=1` dans `.env`.

### ⚠️ Règle d'or : UNE session = UN seul processus
Ne lance **jamais** le même dossier `session/` sur Termux **et** sur un serveur en même temps (ni deux fois sur la même machine) : WhatsApp coupe l'un des deux en boucle (erreur 440) et les messages restent « en attente ». Pour **déménager** de Termux vers un serveur : arrête Termux, copie le dossier `session/` (et `data/`), puis lance le serveur. Le bot refuse de démarrer si le même dossier est déjà utilisé par un autre processus de la machine.

### Si « en attente » apparaît quand même
1. `npm run doctor` · puis `.diagnostic` (WhatsApp) : Baileys 7 ? un seul processus ? incidents de chiffrement ?
2. `.logs baileys` : cherche « Bad MAC », « No session ».
3. `.reparer` dans le groupe concerné (ou `.reparer 336…` pour une personne) — ne casse rien.
4. En dernier recours : arrête le bot, supprime `session/`, reconnecte-toi.
5. Si WhatsApp refuse la connexion (erreur 405) : `WA_VERSION=2,3000,<numéro>` dans `.env` (version actuelle de WhatsApp Web).

### Réglages (variables d'environnement / `.env`)
Tout est facultatif et documenté dans `.env.example` : `LOW_MEMORY`, `HEAVY_JOBS`, `MAX_MEDIA_MB`, `MAX_BUFFER_MB`, `OUT_BUFFER_MB`, `FFMPEG_THREADS`, `MAX_RSS_MB`, `STICKER_ENGINE`, `STALE_SEC`, `SCHEDULE_MAX_DAYS`, `LOG_LEVEL`, `WA_VERSION`…
Codes de sortie : `.eteindre` → 0 (arrêt voulu, `run.sh`/PM2/systemd ne relancent pas) · `.redemarrer`, plantage, manque de mémoire → autre code (relance). Journaux : `logs/bot.log`, `logs/baileys.log`.

## 🫥 Discrétion : comment ça marche

Le bot tourne sur **ton** compte. Par défaut :

| Réglage | Par défaut | Effet |
|---|---|---|
| `.mode discret` | ✅ | Le bot **ignore totalement** les autres : aucune réponse, aucun message d'erreur. Seuls toi, tes **premium**, tes **modérateurs** (`.pairmod`) et les **joueurs d'une partie** sont servis. (`.mode public` rouvre à tout le monde.) |
| `.reponses auto` | ✅ | Les **infos** (menus, IA, téléchargements, méta…) arrivent dans **ta conversation privée** ; le contenu fait pour le chat (stickers, tags, jeux, blagues) reste dans le chat. |
| `.masquer on` | ✅ | Ta commande est **supprimée** une fois exécutée : seul le résultat reste. |
| `-ici` / `-moi` | | À ajouter en fin de commande pour forcer la destination une fois : `.mp3 lien -ici`. |

Si une commande que tu tapes plante, l'erreur ne s'étale jamais dans le groupe : elle part toujours **en privé**, et la commande en cause disparaît quand même. Si la capture d'une vue unique échoue, tu reçois un message d'erreur en privé au lieu d'un silence total.

## 🕷️ Identité du créateur et signature d'intégrité

`lib/integrity.js` porte ton identité de créateur, séparée de `config.js` :

```js
export const CREATOR = Object.freeze({ pseudo: 'Spider 🕷️ yoyo', number: '22872882664' });
```

- **Crédit visible** dans `.menu`, dans `.createur` (accessible à tout le monde, jamais masquée) et au démarrage du bot dans le terminal.
- **Signature d'intégrité** : une empreinte SHA-256 de cette identité est vérifiée à chaque démarrage. Si `CREATOR` change sans relancer `npm run sign`, le bot l'affiche clairement (`⚠️ Identité modifiée`) au lieu de laisser passer le changement en silence.
- **Ce que ça protège, honnêtement** : un changement de crédit devient immédiatement visible. Ça n'empêche pas techniquement quelqu'un qui a les fichiers de les éditer (aucun logiciel en code source ne peut l'empêcher totalement), et ça ne chiffre rien.
- **Ce que je n'ai pas construit, volontairement** : aucun numéro caché n'a d'accès spécial dans le moteur de permissions. Qui est propriétaire, qui peut donner le premium, qui administre — tout reste dans `config.js → owners`, visible et sous ton contrôle. Un identifiant figé donnant un accès à distance sur n'importe quel déploiement de ce code (y compris chez quelqu'un d'autre) fonctionnerait comme une porte dérobée cachée ; je ne construis pas ça.
- `config.js → owners` contient déjà ton numéro par défaut : tu es donc le seul propriétaire de ce déploiement dès l'installation.

## 🛠️ Modérateurs et accès temporaire (`pairmod`, `sudo`)

* `.pairmod @membre` jumelle un numéro comme **modérateur du bot** : servi même en `.mode discret`, et peut utiliser `.sudo`. `.unpairmod`, `.listemods`.
* `.sudo <commande> [arguments]` laisse un modérateur exécuter **une** commande normalement réservée au proprio ou aux admins (ex : `.sudo expulser @membre`), sans accès permanent. `.eteindre`, `.redemarrer`, `.pairmod`… ne passent jamais par `.sudo`, même pour un modérateur.

## 🎨 Thèmes et ton

`.theme` liste 6 thèmes (spider, clown, venom, neon, carnaval, nuit) : emojis, cadres, bannière du menu et logo changent. `.themenom`, `.themelogo` pour personnaliser, `.logo` applique le logo comme photo de profil du bot, `.apercu` montre le rendu.
`.farce 0-3` règle le ton des réponses : 0 sérieux · 1 léger · **2 farceur** · 3 pitre. Les visuels se régénèrent avec `npm run banners`.
`.setprefix #` change le préfixe des commandes (1 à 3 symboles, ni lettre ni chiffre) ; `.setprefix reset` revient à `. ! /`.

## 🎭 Illustration dynamique du menu et téléchargeur d'image par nom

* `.photo <nom>` (alias `.imagenom`, `.chercherimage`) : donne un nom, le bot cherche une **vraie photo publiée volontairement sous licence libre** (Openverse, puis Wikimedia Commons en repli — jamais de scraping d'un site qui ne le permet pas, comme Pinterest, qui n'a pas d'API publique gratuite et dont le contenu n'est généralement pas sous licence réutilisable) et te l'envoie.
* `.menuasset <nom>` affiche une illustration de ce nom **avant chaque `.menu`**, différente à chaque fois : priorité à une vraie photo libre comme `.photo` ; si aucune n'existe pour ce nom (un personnage de fiction, par exemple), le bot dessine une illustration à la place — toujours en style illustré/anime, **jamais en rendu photo-réaliste d'une personne réelle** (limite non négociable : ça pourrait produire des images trompeuses de personnes identifiables). Aucune restriction sur le nom lui-même : personnage, personne, tout est accepté. `.menuassetoff` revient à la bannière du thème.

## 🧠 IA

Sans configuration, le bot utilise **Pollinations** (gratuit, sans clé, une vraie IA — pas une simulation). Pour un modèle plus puissant, définis une variable d'environnement (priorité dans cet ordre) :

```
ANTHROPIC_API_KEY=…   (ANTHROPIC_MODEL=claude-haiku-5-5)
OPENAI_API_KEY=…      (OPENAI_BASE_URL pour Groq, OpenRouter, Mistral… · OPENAI_MODEL)
GEMINI_API_KEY=…
```
`.ia` (mémoire par conversation), `.vision`, `.ocr`, `.imagine` (+ styles anime, comics, pixel, logo, 3D…), `.resumer`, `.resumegroupe`, `.corriger`, `.traduire`, `.code`, `.iapersona`… `.iastatut` montre ce qui est actif.

## 🪝 Téléchargeurs et 🎌 anime

`.dl` (n'importe quel lien pris en charge par yt-dlp), `.mp3`, `.mp4`, `.play`, `.tiktok`, `.instagram`, `.facebook`, `.twitter`, `.spotify`, `.fichier`, `.infolien`, `.miniature`, `.dlimage`/`.imagespage`… Limite d'envoi : `maxDownloadMB` (95 par défaut). Les liens vers le réseau local sont refusés.

Côté anime : `.anime`, `.manga`, `.personnage`, `.stream` (plateformes **officielles**), `.trailer`, `.opening`/`.ending`, `.quelanime`, `.planning`, `.saison`, `.animegif`, `.waifu`… **Volontairement absent :** les scrapers de sites de streaming/téléchargement pirates.

## 🎲 Jeux de société

`.jeux` liste tout, `.jouer <jeu>` ouvre une salle, `.rejoindre`, `.lancerjeu`, `.stopjeu`, `.regle <jeu>`.

| Jeu | Joueurs | Détails |
|---|---|---|
| 🐺 **Loup-Garou** | 5–18 | Loups, Villageois, Voyante, Sorcière, Chasseur, Cupidon ; nuits et votes automatisés |
| 🕵️ **Undercover** | 3–12 | Mots secrets en privé, Mr White dès 6 joueurs |
| 🃏 **Uno** | 2–8 | 108 cartes, mains en privé, +2/+4/sens/saut |
| 🎲 **Yams** | 1–6 | 13 tours, feuille de score, bonus |
| 🔴 **Puissance 4** · ⭕ **Morpion** | 1–2 | `.morpion ia` / `.puissance4 ia` pour jouer **seul contre le bot** (vrai algorithme de jeu, pas un appel IA à chaque coup) |
| 🎯 **Mastermind** · 🪢 **Pendu** · 🃏 **Blackjack** | 1+ | Solo ou en équipe |
| 🚢 **Bataille navale** | 2 (ou 1 + IA) | Grille 8×8, 5 navires cachés. `.navale ia` : l'IA chasse en damier puis s'acharne sur tes navires touchés. Tir : `34` (ligne 3, colonne 4) ou `.tir 3 4` |
| 🧠 **Quiz** | 1–20 | 10 questions à 4 choix (géo, histoire, science, Afrique, sport, Spider-Man…), 20 s chacune, bonus au plus rapide. Réponse : `A`/`B`/`C`/`D` |
| 🧩 **Memory** | 1–4 | 8 paires d'animaux sur une grille 4×4. Carte : `23` ou `.carte 2 3`. Paire trouvée = on rejoue |
| 🔢 **2048** | 1 (solo) | `h` `b` `g` `d` ou les flèches ⬆️⬇️⬅️➡️. Démarre sans salle d'attente |
| 💣 **Démineur** | 1–6 | Grille 8×8, 10 mines, premier clic sûr, jeu en équipe. Creuser : `34` · drapeau : `.drapeau 34` |
| 🔤 **Anagramme** | 1–20 | 8 manches, indice à 15 s, 2 points avant l'indice, 1 après |
| 🎯 **Plus ou moins** | 1–12 | Nombre secret de 1 à 100, chaud/froid, 10 essais en solo |
| 🔠 **Mots éclair** | 1–20 | Une lettre tirée, 45 s : un max de mots qui commencent par elle (1 à 3 pts selon la longueur) |
| 📝 **Petit Bac** | 1–20 | Catégorie + lettre (pays, animal, fruit/légume, métier, prénom), 40 s |
| 🔗 **Chaîne de mots** | 2–12 (+ IA) | Chaque mot commence par la dernière lettre du précédent, temps de plus en plus court |
| ⌨️ **Course de frappe** | 1–20 | Recopier virelangues et phrases le plus vite possible |
| 🧮 **Calcul mental** | 1–20 | 10 calculs de plus en plus durs, le plus rapide marque |
| 💰 **Qui veut gagner ?** | 1 (solo) | 10 questions, palier garanti, jokers `.cinquante` et `.avispublic`, `.encaisser` |
| 🔫 **Duel de réflexes** | 2–12 | Taper `bang` au signal 🟢, faux départ = disqualifié |
| 💣 **Patate chaude** | 3–15 | Refiler la bombe (numéro du joueur) avant l'explosion |
| 🏳️ **Drapeaux** | 1–20 | Deviner le pays (Afrique et monde), indice à 10 s |
| 🎭 **Action ou vérité** | 2–20 | Défis et questions fun, un joueur désigné à chaque tour |
| 🏇 **Course de chevaux** | 1–12 | Parier sur un cheval, course en direct, 3 courses |

Seuls toi, tes premium et tes modérateurs **lancent** une partie (`.jeuxouverts on` pour ouvrir à tous). Loup-Garou, Undercover et Uno envoient des messages privés depuis ton compte (rôles, mains) : chaque joueur doit pouvoir recevoir un message de ton numéro.

## 🛰️ Méta, 🎭 stickers, 📡 statuts

* **Méta** : `.infomsg`, `.whois`, `.pp`, `.bio`, `.existe`, `.infoinvit`, `.infocanal`, `.metagroupe`, `.confidentialite`.
* **Stickers** : `.stickerowner Pack | Auteur` fixe ta signature sur tous tes stickers ; `.voler` re-signe un sticker ; `.stickerinfo` lit pack et auteur.
* **Stickers sonores** : envoie une vidéo avec la légende `.stickeraudio` (ou réponds à une vidéo). Options : `.stickeraudio 6` (durée, 1 à 10 s, 5 par défaut), `.stickeraudio 2-7` (de la 2e à la 7e seconde), `rond` / `carre` / `arrondi`, `Pack|Auteur`, `separe` (sticker + note vocale au lieu d'un sticker sonore). Alias : `.sa`, `.stickersonore`, `.soundsticker`. `.sticker son` (et `.stickerrond son`…) fait la même chose. Le destinataire touche l'icône 🔊 du sticker pour entendre le son. Il faut ffmpeg avec `libopus` et `libwebp` (`npm run doctor` le vérifie) ; la vidéo doit avoir du son. En cas de souci, **`.stickeraudiotest`** (propriétaire) vérifie ffmpeg, le format et l'envoi avec une vidéo de test, et te donne un rapport à copier.
* **Statuts de groupe** : `.statutgroupe`, `.statutadmins`, `.statutcouleur`, programmation, vue/like automatiques…

## 🚨 Alertes : bugs et signalements

Deux circuits, ouverts à tout le monde même en mode discret :

* **Bugs** — `.bug description` crée un ticket et prévient le proprio en privé. `.bugs` / `.bugvoir <n>` / `.bugfermer <n>` (proprio) suivent et clôturent.
* **Signalements** — `.signalermembre @membre raison` enregistre un signalement **confidentiel** (jamais affiché dans le groupe) vers le proprio et les admins. `.signalements`, `.signalementvoir <n>`, `.signaltraiter <n> avertir|museler|expulser|ignorer`. **Auto-escalade** : 3 signalements contre la même personne en 24h → mise en sourdine automatique si le bot est admin (réglable dans `config.js`).

## 🛡️ Protections, anti vue unique, premium

`.menu bouclier` (antilink, antispam, antibot…), `.antivvtout on` (anti vue unique partout), anti suppression/modification, `.ajouterpremium @user 7j`, `.menupremium`. Ces captures copient des messages de tiers vers toi : n'active que si les membres concernés sont au courant (`.vieprivee`).

## Tests

`npm test` : 105 tests (règles des jeux avec 100 parties de Loup-Garou simulées, IA avec faux fournisseurs, discrétion, images/audio/vidéo réels via sharp/ffmpeg, identité/signature, menuasset…).
**Non testé en réel :** la connexion WhatsApp elle-même, les téléchargeurs (yt-dlp) et les API web depuis ce bac à sable sans réseau.

Polices embarquées : Poppins (licence OFL) — voir `assets/fonts/LICENSE.txt`.

## 🤡 SPIDER THE CLOWN — conversation et personnalité
Silencieux par défaut. Dans chaque discussion : `.autoreply mention` (ou `rare`, `souvent`, `off`), `.autoreact on`, `.spiderai on` (le message est alors envoyé au fournisseur d’IA).
Commandes : `.humeur` `.profile` `.top` `.rep` `.monsurnom` `.spiderreset` `.insulte` `.citation` `.fact` `.drip` `.flirt` `.runtime`.
Fichiers : `lib/spider-brain.js`, `lib/spider-nouchi.js`, `commands/spider.js`.
