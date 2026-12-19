#!/usr/bin/env sh
# ============================================================
#  Lanceur « qui ne meurt pas » — Termux, VPS, Raspberry Pi…
#  Relance le bot s'il s'arrête (plantage, mémoire, .redemarrer).
#  Arrêt voulu : .eteindre depuis WhatsApp, ou Ctrl+C.
# ============================================================
cd "$(dirname "$0")/.." || exit 1

if [ -n "$TERMUX_VERSION" ] || [ -d /data/data/com.termux ]; then
  : "${NODE_OPTIONS:=--max-old-space-size=256}"          # petit tas JS : on évite de se faire tuer par Android
  command -v termux-wake-lock >/dev/null 2>&1 && termux-wake-lock   # empêche Android d'endormir Termux
else
  : "${NODE_OPTIONS:=--max-old-space-size=512}"
fi
export NODE_OPTIONS

STOP_FILE="${STOP_FILE:-data/.stop}"
mkdir -p data logs
rm -f "$STOP_FILE"
STOPPING=""
trap 'STOPPING=1' INT TERM

delay=2
while true; do
  started=$(date +%s)
  node index.js
  code=$?
  if [ -n "$STOPPING" ]; then echo "🕷️ Arrêt."; exit 0; fi
  if [ -f "$STOP_FILE" ]; then echo "🕷️ Arrêt demandé (.eteindre)."; rm -f "$STOP_FILE"; exit 0; fi
  now=$(date +%s)
  # Tenu plus d'une minute : on repart de zéro. Sinon on ralentit (évite une boucle folle si quelque chose est cassé).
  if [ $((now - started)) -gt 60 ]; then delay=2; else delay=$((delay * 2)); [ "$delay" -gt 60 ] && delay=60; fi
  echo "🕷️ Le bot s'est arrêté (code $code). Relance dans ${delay} s… (Ctrl+C pour abandonner)"
  sleep "$delay"
done
