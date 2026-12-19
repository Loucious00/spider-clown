// PM2 :  npm i -g pm2 && pm2 start ecosystem.config.cjs && pm2 save && pm2 startup
module.exports = {
  apps: [{
    name: 'spider',
    script: 'index.js',
    node_args: '--max-old-space-size=512',
    autorestart: true,
    exp_backoff_restart_delay: 1000, // 1 s, puis de plus en plus long si ça plante en boucle
    max_memory_restart: '700M',      // redémarrage propre avant de se faire tuer
    kill_timeout: 20000,             // laisse le temps de sauvegarder la session à l'arrêt
    stop_exit_codes: [0],            // .eteindre (code 0) arrête vraiment ; .redemarrer (code 2) relance
    env: { NODE_ENV: 'production' },
  }],
};
