#!/data/data/com.termux/files/usr/bin/sh
# ============================================================
#  Installation de Spider le Clown sur Termux (Android)
#  Usage :  sh scripts/install-termux.sh        (à lancer dans le dossier du bot)
# ============================================================
set -e
cd "$(dirname "$0")/.."
echo "🕷️ Installation pour Termux…"

pkg update -y && pkg upgrade -y
pkg install -y nodejs-lts ffmpeg python git
major=$(node -p "process.versions.node.split('.')[0]")
if [ "$major" -lt 20 ]; then echo "Node $major trop ancien, installation de la dernière version…"; pkg install -y nodejs; fi

# yt-dlp : téléchargeurs (.dl, .mp3, .play…)
python -m pip install -U yt-dlp 2>/dev/null || pip install -U yt-dlp || echo "⚠️ yt-dlp non installé : les commandes de téléchargement seront désactivées."

# Dépendances du bot. sharp/wa-sticker-formatter sont FACULTATIFS (pas de binaire pour Android) : leur échec ne bloque pas.
npm install --omit=dev --no-audit --no-fund

if [ "${WITH_SHARP:-0}" = "1" ]; then
  echo "Tentative d'installation de sharp (effets sur images) — long, peut échouer sans gravité…"
  pkg install -y libvips binutils build-essential pkg-config || true
  GYP_DEFINES="android_ndk_path=''" SHARP_FORCE_GLOBAL_LIBVIPS=1 npm install --build-from-source --no-audit --no-fund sharp || echo "⚠️ sharp indisponible (normal) : stickers, audio et vidéo marchent quand même."
fi

[ -f .env ] || cp .env.example .env
mkdir -p session data logs

cat <<'MSG'

✅ Installation terminée.

PROCHAINES ÉTAPES
 1. Édite .env :  nano .env     → mets PAIRING_NUMBER=ton_numero (avec indicatif, sans +) et OWNERS=ton_numero
 2. Lance le bot : sh scripts/run.sh
 3. WhatsApp ▸ Appareils connectés ▸ Associer avec un numéro ▸ entre le code affiché

POUR QUE ÇA NE PLANTE PLUS (Android)
 • Réglages Android ▸ Applications ▸ Termux ▸ Batterie ▸ « Sans restriction » (pas d'optimisation).
 • Android 14+ : Options pour les développeurs ▸ « Désactiver les restrictions de processus enfants ».
 • Android 12/13 : le « phantom process killer » tue ffmpeg/yt-dlp (« Process completed (signal 9) ») → voir README, section Termux.
 • Garde Termux ouvert (notification « wake lock » active). Ne lance le bot QUE sur un appareil à la fois.
MSG
