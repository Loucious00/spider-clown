// ============================================================
//  🩺 Santé du bot : réparer les « messages en attente », lire les journaux
// ============================================================
import { cmd } from '../lib/core.js';
import config from '../config.js';
import { ok, err } from '../lib/theme.js';
import { card, kv } from '../lib/ui.js';
import { tail, counters, recentAlerts } from '../lib/log.js';
import { listKeyIds, idUser } from '../lib/session.js';
import { dropMeta } from '../lib/engine.js';
import { numOf } from '../lib/helpers.js';

const O = (name, o) => cmd({ cat: 'owner', owner: true, ...o, name });
const safe = (fn) => async (c) => { try { await fn(c); } catch (e) { await c.reply(`${err()}\n_${String(e.message).slice(0, 200)}_`); } };

// Supprime des clés par l'API de Baileys (garde le cache en mémoire cohérent avec le disque)
async function dropKeys(sock, type, ids) {
  if (!ids.length) return 0;
  await sock.authState.keys.set({ [type]: Object.fromEntries(ids.map((id) => [id, null])) });
  return ids.length;
}

O('reparer', { sub: 'Santé', aliases: ['repair', 'fixattente', 'reparermessages'], desc: 'Répare les « messages en attente » : dans un groupe → relance la distribution des clés ; avec un numéro → repart d’une session neuve avec cette personne ; « tout » → tous les groupes', usage: '[numéro|tout]', run: safe(async (c) => {
  const sock = c.sock, dir = config.sessionDir, arg = (c.args[0] || '').toLowerCase();
  const out = [];
  if (arg === 'tout') {
    const n = await dropKeys(sock, 'sender-key-memory', listKeyIds(dir, 'sender-key-memory'));
    out.push(`🔑 Distribution des clés de groupe relancée pour ${n} groupe(s).`);
  } else if (/^\+?\d{6,15}$/.test(c.args[0] || '') || c.targets?.().length) {
    const num = (/^\+?\d{6,15}$/.test(c.args[0] || '') ? c.args[0] : numOf(c.targets()[0])).replace(/\D/g, '');
    const ids = listKeyIds(dir, 'session').filter((id) => idUser(id) === num);
    const n = await dropKeys(sock, 'session', ids);
    out.push(n ? `♻️ Session chiffrée avec +${num} réinitialisée (${n} appareil(s)). Elle se refera toute seule au prochain message ; demande-lui de renvoyer ce qui est « en attente ».` : `ℹ️ Aucune session enregistrée pour +${num} (rien à réparer de ce côté).`);
  } else if (c.isGroup) {
    const n = await dropKeys(sock, 'sender-key-memory', [c.jid]);
    dropMeta(c.jid);
    out.push(n ? '🔑 Clés de ce groupe renvoyées à tous les membres au prochain message.' : '🔑 Rien à relancer : le bot va renvoyer ses clés à tous les membres au prochain message.');
  } else {
    return c.reply('🛠️ *.reparer* dans un groupe, ou *.reparer 33612345678*, ou *.reparer tout*.\nSi « en attente » persiste : arrête le bot, supprime le dossier *session/* et reconnecte-toi.');
  }
  c.reply(card('🛠️', 'Réparation', out, 'Ça ne casse rien : seules des clés temporaires sont refaites'));
}) });

O('logs', { sub: 'Santé', aliases: ['journal', 'logbot'], desc: 'Dernières lignes des journaux (« baileys » pour les erreurs de chiffrement/connexion)', usage: '[baileys] [nombre]', run: safe(async (c) => {
  const which = /baileys|crypt|wa/i.test(c.text) ? 'baileys.log' : 'bot.log';
  const n = Math.min(40, Math.max(5, Number((c.text.match(/\d+/) || [])[0]) || 15));
  const lines = tail(which, n).map((l) => l.slice(0, 220));
  const k = counters;
  const head = [kv('Illisibles', k.undecryptable), kv('Bad MAC', k.badMac), kv('Session absente', k.noSession), kv('Envois ratés', k.sendFail), kv('Limites', k.rateLimit + k.restricted)];
  c.reply(card('📜', which, [...head, '', ...(lines.length ? lines : ['(vide — bonne nouvelle)'])], recentAlerts().length ? `${recentAlerts().length} alerte(s) récente(s)` : 'Aucune alerte'));
}) });
