// ============================================================
//  Magasin de messages pour getMessage() de Baileys
// ============================================================
//  Quand un téléphone n'arrive pas à lire un message que le bot a envoyé, WhatsApp
//  demande au bot de le renvoyer (« retry »). Baileys rappelle alors getMessage(key) :
//  si on ne sait plus quel était ce message, il ne peut rien renvoyer et le
//  destinataire voit « En attente de ce message… » pour toujours.
//  Ici : on garde en mémoire tout ce que le bot envoie/reçoit, et on sauvegarde
//  sur disque (de façon atomique) les derniers messages ENVOYÉS, pour que les
//  retries restent possibles même après un redémarrage ou un plantage.
//  RÈGLE IMPORTANTE : en cas de trou on renvoie `undefined`, jamais un faux message vide
//  (un message vide « brûle » le retry et laisse l'attente éternelle).
// ============================================================
import fs from 'node:fs';
import { writeFileAtomic, writeFileAtomicSync, readJsonSafe } from './fsx.js';

export function createMsgStore({ file = '', BufferJSON = null, max = 2500, maxDisk = 250, ttlMs = 72 * 3600 * 1000, flushEveryMs = 20000 } = {}) {
  const map = new Map(); // id → { k: { remoteJid, id, fromMe, participant }, m: message, t }
  let dirty = false, timer = null, writing = false;
  const replacer = BufferJSON?.replacer, reviver = BufferJSON?.reviver;

  function load() {
    if (!file) return 0;
    const { data } = readJsonSafe(file, reviver);
    let n = 0;
    if (Array.isArray(data)) {
      const now = Date.now();
      for (const e of data) if (e?.k?.id && e.m && now - (e.t || 0) < ttlMs) { map.set(e.k.id, e); n++; }
    }
    return n;
  }

  function trim() {
    while (map.size > max) map.delete(map.keys().next().value);
  }

  function set(key, message) {
    if (!key?.id || !message) return;
    map.delete(key.id); // ré-insère en fin = plus récent
    map.set(key.id, { k: { remoteJid: key.remoteJid, id: key.id, fromMe: !!key.fromMe, participant: key.participant }, m: message, t: Date.now() });
    trim();
    if (key.fromMe) { dirty = true; schedule(); }
  }

  const get = (key) => {
    const e = key?.id ? map.get(key.id) : null;
    return e ? e.m : undefined; // jamais de faux message
  };

  const snapshot = () => {
    const out = [];
    for (const e of map.values()) if (e.k.fromMe) out.push(e);
    return JSON.stringify(out.slice(-maxDisk), replacer);
  };

  function schedule() {
    if (!file || timer) return;
    timer = setTimeout(() => { timer = null; flush().catch(() => {}); }, flushEveryMs);
    timer.unref?.();
  }

  async function flush() {
    if (!file || !dirty || writing) return false;
    writing = true; dirty = false;
    try { await writeFileAtomic(file, snapshot()); return true; }
    catch { dirty = true; return false; }
    finally { writing = false; }
  }

  function flushSync() {
    if (!file) return false;
    try { writeFileAtomicSync(file, snapshot()); dirty = false; return true; } catch { return false; }
  }

  return { load, set, get, flush, flushSync, size: () => map.size, clear: () => { map.clear(); dirty = true; }, has: (key) => map.has(key?.id) };
}
