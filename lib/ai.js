// ============================================================
//  Cerveau du Clown — IA multi-fournisseurs
//  Ordre : Anthropic → OpenAI-compatible (OpenAI, Groq, OpenRouter, Mistral…) → Gemini → Pollinations (gratuit, sans clé)
// ============================================================
import config from '../config.js';
import { db } from './db.js';
import { level } from './theme.js';

const A = () => config.ai;
const TIMEOUT = () => (A().timeoutSec || 40) * 1000;

export function providers() {
  const a = A(), list = [];
  if (a.anthropicKey) list.push('anthropic');
  if (a.openaiKey) list.push('openai');
  if (a.geminiKey) list.push('gemini');
  list.push('pollinations');
  return list;
}

export function persona() {
  const custom = db.data.global.aiPersona;
  if (custom) return custom;
  const l = level();
  const style = l === 0 ? 'Ton sérieux et efficace, sans blague.' : l === 1 ? 'Ton chaleureux, une touche d’humour discrète.' : l === 2 ? 'Ton farceur : une petite blague ou une taquinerie légère par réponse, jamais au détriment de la précision.' : 'Ton de pitre total : jeux de mots, exagérations, clin d’œil Spider-Man/cirque, mais la réponse reste exacte.';
  return `Tu es Spider le Clown, assistant WhatsApp : un mélange de Spider-Man nonchalant et de clown farceur. Tu réponds en français, de façon concise (8 phrases maximum sauf demande contraire). ${style} Utilise le format WhatsApp (*gras*, _italique_), pas de titres Markdown (#), pas de tableaux. Si tu ne sais pas, dis-le. Tu n’es jamais méchant, tu refuses poliment (avec humour) ce qui est dangereux ou haineux.`;
}

const withTimeout = (ms) => AbortSignal.timeout(ms);

async function viaAnthropic(messages, system, images) {
  const a = A();
  const msgs = messages.map((m, i) => {
    if (images?.length && i === messages.length - 1 && m.role === 'user') {
      return { role: 'user', content: [...images.map((im) => ({ type: 'image', source: { type: 'base64', media_type: im.mime, data: im.buffer.toString('base64') } })), { type: 'text', text: m.content }] };
    }
    return m;
  });
  const r = await fetch('https://api.anthropic.com/v1/messages', {
    method: 'POST', signal: withTimeout(TIMEOUT()),
    headers: { 'content-type': 'application/json', 'x-api-key': a.anthropicKey, 'anthropic-version': '2023-06-01' },
    body: JSON.stringify({ model: a.anthropicModel, max_tokens: 1200, system, messages: msgs }),
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error('Anthropic : ' + (j.error?.message || r.status));
  return (j.content || []).filter((b) => b.type === 'text').map((b) => b.text).join('\n').trim();
}

function openaiMessages(messages, system, images) {
  const out = [{ role: 'system', content: system }];
  messages.forEach((m, i) => {
    if (images?.length && i === messages.length - 1 && m.role === 'user') {
      out.push({ role: 'user', content: [{ type: 'text', text: m.content }, ...images.map((im) => ({ type: 'image_url', image_url: { url: `data:${im.mime};base64,${im.buffer.toString('base64')}` } }))] });
    } else out.push(m);
  });
  return out;
}

async function viaOpenAI(messages, system, images) {
  const a = A();
  const r = await fetch(a.openaiBase.replace(/\/$/, '') + '/chat/completions', {
    method: 'POST', signal: withTimeout(TIMEOUT()),
    headers: { 'content-type': 'application/json', authorization: 'Bearer ' + a.openaiKey },
    body: JSON.stringify({ model: a.openaiModel, messages: openaiMessages(messages, system, images), max_tokens: 1200 }),
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error('OpenAI : ' + (j.error?.message || r.status));
  return String(j.choices?.[0]?.message?.content || '').trim();
}

async function viaGemini(messages, system, images) {
  const a = A();
  const contents = messages.map((m, i) => {
    const parts = [{ text: m.content }];
    if (images?.length && i === messages.length - 1 && m.role === 'user') for (const im of images) parts.push({ inline_data: { mime_type: im.mime, data: im.buffer.toString('base64') } });
    return { role: m.role === 'assistant' ? 'model' : 'user', parts };
  });
  const r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${a.geminiModel}:generateContent?key=${a.geminiKey}`, {
    method: 'POST', signal: withTimeout(TIMEOUT()), headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ systemInstruction: { parts: [{ text: system }] }, contents }),
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error('Gemini : ' + (j.error?.message || r.status));
  return (j.candidates?.[0]?.content?.parts || []).map((p) => p.text || '').join('').trim();
}

async function viaPollinations(messages, system, images) {
  const r = await fetch('https://text.pollinations.ai/openai', {
    method: 'POST', signal: withTimeout(TIMEOUT()), headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ model: 'openai', messages: openaiMessages(messages, system, images), private: true }),
  });
  if (!r.ok) throw new Error('Pollinations : HTTP ' + r.status);
  const j = await r.json().catch(() => null);
  const txt = String(j?.choices?.[0]?.message?.content || '').trim();
  if (!txt) throw new Error('Pollinations : réponse vide');
  return txt;
}

const IMPL = { anthropic: viaAnthropic, openai: viaOpenAI, gemini: viaGemini, pollinations: viaPollinations };

// messages : [{ role: 'user'|'assistant', content }]. images : [{ buffer, mime }] (vision, dernier message)
export async function ask(messages, { system = persona(), images = null } = {}) {
  const errors = [];
  for (const p of providers()) {
    try {
      const txt = await IMPL[p](messages, system, images);
      if (txt) return { text: txt, provider: p };
      errors.push(p + ' : vide');
    } catch (e) { errors.push(String(e.message || e).slice(0, 140)); }
  }
  throw new Error('Aucun cerveau disponible. ' + errors.join(' | '));
}

// Question simple (sans mémoire) avec consigne ponctuelle
export const once = (instruction, content, opts = {}) => ask([{ role: 'user', content: `${instruction}\n\n${content}` }], opts).then((r) => r.text);

// ---- Mémoire de conversation par chat (en RAM) ----
const memory = new Map();
export function remember(key, role, content) {
  const m = memory.get(key) || [];
  m.push({ role, content: String(content).slice(0, 2000) });
  while (m.length > A().memoryTurns * 2) m.shift();
  memory.set(key, m);
}
export const history = (key) => memory.get(key) || [];
export const forget = (key) => memory.delete(key);

// ---- Génération d'images (Pollinations, sans clé) ----
export function imageUrl(prompt, { width = 1024, height = 1024, model = 'flux' } = {}) {
  const seed = Math.floor(Math.random() * 1e9);
  return `https://image.pollinations.ai/prompt/${encodeURIComponent(prompt.slice(0, 900))}?width=${width}&height=${height}&model=${model}&seed=${seed}&nologo=true&private=true`;
}
