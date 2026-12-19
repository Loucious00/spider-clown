# Spider le Clown — image serveur (Docker)
FROM node:22-bookworm-slim

ENV NODE_ENV=production \
    TZ=Europe/Paris \
    LANG=C.UTF-8 \
    NODE_OPTIONS=--max-old-space-size=512

RUN apt-get update \
 && apt-get install -y --no-install-recommends ffmpeg python3 python3-pip git ca-certificates fonts-dejavu-core tini \
 && pip3 install --no-cache-dir --break-system-packages -U yt-dlp \
 && rm -rf /var/lib/apt/lists/*

WORKDIR /app
COPY package.json ./
RUN npm install --omit=dev --no-audit --no-fund && npm cache clean --force
COPY . .
RUN mkdir -p session data logs && chown -R node:node /app
USER node

VOLUME ["/app/session", "/app/data", "/app/logs"]
HEALTHCHECK --interval=60s --timeout=10s --start-period=90s CMD node scripts/healthcheck.js || exit 1
# tini transmet bien SIGTERM : arrêt propre (la session est sauvegardée avant de quitter)
ENTRYPOINT ["/usr/bin/tini", "--"]
CMD ["node", "index.js"]
