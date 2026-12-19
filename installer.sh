# Installe la V15 dans ton bot existant. config.js, .env, session/ et data/ sont gardés.
SRC=$(cd "$(dirname "$0")" && pwd -P)
pkill -f scripts/run.sh 2>/dev/null; pkill -f "node.*index.js" 2>/dev/null; sleep 1
LISTE="$HOME/.spider-bots"; CHOIX=""
find "$HOME" -maxdepth 6 \( -name node_modules -o -name '*sauvegarde*' -o -name maj-spider \) -prune -o -path '*/commands/bot.js' -print 2>/dev/null > "$LISTE"
while IFS= read -r f; do
  BOT=${f%/commands/bot.js}
  [ "$BOT" = "$SRC" ] && continue
  [ -f "$BOT/package.json" ] || continue
  echo "➜ Mise à jour de : $BOT"
  tar -czf "$BOT-avant-V15-$(date +%d%H%M%S).tar.gz" -C "$BOT" lib commands index.js 2>/dev/null
  cp -r "$SRC/lib" "$SRC/commands" "$SRC/scripts" "$SRC/assets" "$SRC/index.js" "$SRC/telegram.js" "$SRC/package.json" "$BOT/" || exit 1
  [ -f "$BOT/config.js" ] || cp "$SRC/config.js" "$BOT/"
  if [ -f "$BOT/session/creds.json" ] || [ -z "$CHOIX" ]; then CHOIX=$BOT; fi
done < "$LISTE"
[ -n "$CHOIX" ] || CHOIX=$SRC
cd "$CHOIX" || exit 1
[ -d node_modules ] || npm install || exit 1
echo "✅ V15 installée. Bot lancé depuis : $CHOIX"
[ -n "$NO_START" ] && exit 0
exec sh scripts/run.sh
