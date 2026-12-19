#!/usr/bin/env bash
# ============================================================
#  Installation sur un serveur Debian / Ubuntu (VPS, Raspberry Pi…) — sans Docker
#  Usage :  bash scripts/install-server.sh
# ============================================================
set -e
cd "$(dirname "$0")/.."
SUDO=""; [ "$(id -u)" -ne 0 ] && SUDO="sudo"
echo "🕷️ Installation serveur…"

$SUDO apt-get update -y
$SUDO apt-get install -y ffmpeg python3 python3-pip git curl ca-certificates fonts-dejavu-core build-essential
if ! command -v node >/dev/null || [ "$(node -p 'process.versions.node.split(".")[0]')" -lt 20 ]; then
  echo "Installation de Node 22 (NodeSource)…"
  curl -fsSL https://deb.nodesource.com/setup_22.x | $SUDO bash -
  $SUDO apt-get install -y nodejs
fi
$SUDO python3 -m pip install -U --break-system-packages yt-dlp 2>/dev/null || $SUDO python3 -m pip install -U yt-dlp

npm install --omit=dev --no-audit --no-fund
[ -f .env ] || cp .env.example .env
mkdir -p session data logs

cat <<'MSG'

✅ Installation terminée.

 1. Édite .env :  nano .env      (PAIRING_NUMBER et OWNERS)
 2. Premier lancement (pour entrer le code de jumelage) :  node index.js
 3. Ensuite, en continu — au choix :
      • PM2      :  npm i -g pm2 && pm2 start ecosystem.config.cjs && pm2 save && pm2 startup
      • systemd  :  voir scripts/spider.service (copier dans /etc/systemd/system/)
      • simple   :  sh scripts/run.sh   (dans tmux/screen)
 Une session WhatsApp = UN seul processus. N'allume pas le même bot ailleurs en même temps.
MSG
