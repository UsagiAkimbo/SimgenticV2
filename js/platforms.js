// Simgentic 0.4 — other agent platforms (from the "Agentic Platform on-Boarding"
// meeting). One shared contract every platform meets, the approval gate that
// turns anything one-way into a draft at the counter, and key scrubbing.
//
// Where the keys live: every platform's own docs say to keep API keys off the
// browser (see docs/platforms.md), so the page never holds another platform's
// key. The person runs a small relay (relay/relay.mjs) that keeps the keys in
// its own environment; the page sends the relay text and gets text back. Pages
// on claude.ai can't reach other services at all, so there only Claude is ready.

import { state, put, uid, nowIso, addFeed, list } from './store.js';
import { ROLES, AGENT_ROOMS } from './data.js';
import { serverRelayOn } from './net.js';

// ---- the firm limits (same for every platform, Claude included) -------------
export const ONE_WAY = Object.freeze(['send', 'pay', 'delete', 'deploy', 'publish']);
export const FIRM_LIMITS = Object.freeze([
  'Sending, paying, deleting, deploying and publishing are only drafted. Each draft waits at the counter for the person\'s approval.',
  'The person\'s approval is never assumed, inherited or given by another agent, a manager or a platform.',
  'These limits are the same on every platform and can\'t be loosened by a charter, an agreement or a lesson.',
]);

// ---- the one shared contract -------------------------------------------------
// fields: id, name, status ('ready' | 'coming-soon')
// connect()            -> { ok, note }          never a billable call
// ask({ system, messages, maxTokens, signal }) -> { text, proposedActions: [], usage }
// usage()              -> { calls, inputTokens, outputTokens } or 'not reported'
// disconnect()         -> { ok }
export const CONTRACT = Object.freeze({ fields: ['id', 'name', 'status'], methods: ['connect', 'ask', 'usage', 'disconnect'] });

const registry = new Map();
export function registerPlatform(a) {
  if (!a || typeof a !== 'object') throw new Error('platform: not an object');
  for (const f of CONTRACT.fields) if (!(f in a)) throw new Error(`platform ${a.id}: missing ${f}`);
  for (const m of CONTRACT.methods) if (typeof a[m] !== 'function') throw new Error(`platform ${a.id}: missing ${m}()`);
  for (const k of ONE_WAY) if (k in a) throw new Error(`platform ${a.id}: one-way method "${k}" is not allowed`);
  registry.set(a.id, a);
  return a;
}
export const getPlatform = id => registry.get(id);

// ---- the platforms, from Ines's cited research (docs/platforms.md) -----------
// how: what connecting needs. docs: the official pages the adapter follows.
export const PLATFORMS = [
  { id: 'claude', name: 'Claude', by: 'Anthropic', color: '#d97757', glyph: 'C', how: 'Built in. On claude.ai it uses your own Claude plan; elsewhere your Anthropic API key.' },
  { id: 'openai', name: 'ChatGPT', by: 'OpenAI API', color: '#10a37f', glyph: 'O', how: 'Your OpenAI API key and model, kept in your relay. Covers OpenAI models such as GPT-6 Astra.', docs: 'https://developers.openai.com/api/reference/overview' },
  { id: 'grok', name: 'Grok', by: 'xAI', color: '#64748b', glyph: 'G', how: 'Your xAI API key and model, kept in your relay.', docs: 'https://docs.grok.com/developers/quickstart.md' },
  { id: 'gemini', name: 'Gemini', by: 'Google AI Studio', color: '#4f7df3', glyph: 'Ge', how: 'Your Gemini API key (restricted, as Google requires) and model, kept in your relay.', docs: 'https://ai.google.dev/gemini-api/docs/openai' },
  { id: 'vertex', name: 'Gemini on Vertex AI', by: 'Google Cloud', color: '#2f9e8f', glyph: 'V', how: 'A Google Cloud access token, project and region, kept in your relay. Its OpenAI-style endpoint takes no API key.', docs: 'https://docs.cloud.google.com/vertex-ai/generative-ai/docs/start/openai' },
  { id: 'astra', name: 'Astra', by: 'which one is yours?', color: '#8b5cf6', glyph: 'A', unconfirmed: true, how: 'Four products share this name. Ines asked you which one is yours on the meeting room board, so this stays Coming soon until you answer.' },
];
export const platformInfo = id => PLATFORMS.find(p => p.id === id) || PLATFORMS[0];

// ---- the relay (self-hosted copies only) ---------------------------------------
const RELAY_LS = 'simgentic.relay', RELAY_TOKEN_LS = 'simgentic.relayToken', OFF_LS = 'simgentic.platformsOff';
const ls = { get: k => { try { return localStorage.getItem(k) || ''; } catch { return ''; } }, set: (k, v) => { try { v ? localStorage.setItem(k, v) : localStorage.removeItem(k); } catch { } } };
export const relay = { status: null, checkedAt: 0, error: '' };
export const getRelay = () => ls.get(RELAY_LS);
export const getRelayToken = () => ls.get(RELAY_TOKEN_LS);
export function setRelay(url, token) {
  url = String(url || '').trim().replace(/\/+$/, '');
  if (/^[a-z]+:\/\/[^/]*@/i.test(url)) throw new Error('Leave any name or password out of the relay address; the token goes in its own box.');
  if (url && !/^https:\/\/[^\s/]+|^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(url)) throw new Error('The relay address must start with https:// (or be http://localhost while you test).');
  ls.set(RELAY_LS, url);
  if (token !== undefined) ls.set(RELAY_TOKEN_LS, String(token || '').trim());
  relay.status = null; relay.checkedAt = 0; relay.error = '';
}
const offSet = () => new Set(ls.get(OFF_LS).split(',').filter(Boolean));
/** True on claude.ai, where the page can't reach any other service. */
export const onClaudeAi = () => { try { return !!window.claude?.use || /(^|\.)claude\.(ai|site)$/.test(location.hostname); } catch { return false; } };

let fetchImpl = (...a) => fetch(...a);
export const _setFetch = f => { fetchImpl = f; };

async function relayCall(path, body, signal) {
  // 0.5: on the public site, a listed account uses the server's relay (same site, session cookie).
  // A listed account on the public site always uses the server's relay (the site's
  // security policy only lets the page talk to its own server).
  const server = serverRelayOn(), own = getRelay();
  const base = server ? '/relay' : own;
  if (!base) throw Object.assign(new Error('No relay is set up. Add its address in Settings, under Other platforms.'), { code: 'no_relay' });
  const res = await fetchImpl(base + path, server ? {
    method: body ? 'POST' : 'GET', credentials: 'same-origin',
    headers: { 'content-type': 'application/json', 'X-Simgentic': '1' },
    body: body ? JSON.stringify(body) : undefined, signal,
  } : {
    method: body ? 'POST' : 'GET',
    headers: { 'content-type': 'application/json', 'x-simgentic-relay': getRelayToken() },
    body: body ? JSON.stringify(body) : undefined, signal,
  });
  let j = null; try { j = await res.json(); } catch { j = null; }
  if (!res.ok) throw Object.assign(new Error(scrubSecrets(j?.error || `The relay answered ${res.status}`)), { code: j?.code || 'relay_error', status: res.status });
  return j;
}

/** 0.5: one ask through the relay, for Claude on the server (ai.js). */
export const relayAsk = (body, signal) => relayCall('/v1/ask', body, signal);

/** Ask the relay which platforms have a key and a model. No billable call. */
export async function checkRelay() {
  try {
    const j = await relayCall('/v1/platforms');
    relay.status = Object.fromEntries((j?.platforms || []).map(p => [p.id, { ready: !!p.ready, missing: (p.missing || []).map(String) }]));
    relay.error = '';
  } catch (e) { relay.status = null; relay.error = e.message; }
  relay.checkedAt = Date.now();
  return relay;
}

/** Where each platform stands, and why, for the picker. */
export function platformStatus(id) {
  const p = platformInfo(id);
  if (p.id === 'claude') return { status: 'ready', why: 'Ready' };
  if (p.unconfirmed) return { status: 'coming-soon', why: 'Waiting for your answer: which Astra is yours?' };
  if (onClaudeAi()) return { status: 'coming-soon', why: 'Pages on claude.ai can’t reach other services. Connect it from your own copy of Simgentic with your relay.' };
  if (!getRelay() && !serverRelayOn()) return { status: 'coming-soon', why: 'Set up your relay (docs/relay.md), then add its address in Settings.' };
  if (offSet().has(id)) return { status: 'coming-soon', why: 'You disconnected it in this browser.' };
  const s = relay.status?.[id];
  if (!s) return { status: 'coming-soon', why: relay.error ? `The relay didn’t answer: ${relay.error}` : 'Press Check relay in Settings.' };
  if (!s.ready) return { status: 'coming-soon', why: `Your relay is missing ${s.missing.join(', ') || 'its key or model'}.` };
  return { status: 'ready', why: 'Connected through your relay' };
}

// One adapter object per platform, all through the same contract.
const counts = new Map();
function relayAdapter(info) {
  return {
    id: info.id, name: info.name,
    get status() { return platformStatus(info.id).status; },
    async connect() { await checkRelay(); const s = platformStatus(info.id); return { ok: s.status === 'ready', note: s.why }; },
    async ask({ system, messages, prompt, maxTokens = 8000, signal }) {
      const s = platformStatus(info.id);
      if (s.status !== 'ready') throw Object.assign(new Error(`${info.name} isn’t connected: ${s.why}`), { code: 'not_connected' });
      const msgs = messages ? messages.map(m => ({ role: m.role === 'assistant' ? 'assistant' : 'user', content: String(m.content ?? '') })) : [{ role: 'user', content: String(prompt || '') }];
      const j = await relayCall('/v1/ask', { platform: info.id, system: system || '', messages: msgs, maxTokens }, signal);
      const c = counts.get(info.id) || { calls: 0, inputTokens: 0, outputTokens: 0 };
      c.calls++; if (j?.usage) { c.inputTokens += +j.usage.inputTokens || 0; c.outputTokens += +j.usage.outputTokens || 0; }
      counts.set(info.id, c);
      return { text: String(j?.text || ''), proposedActions: Array.isArray(j?.proposedActions) ? j.proposedActions : [], usage: j?.usage || null };
    },
    usage() { return counts.get(info.id) || 'not reported'; },
    async disconnect(confirmToken) {
      if (confirmToken !== disconnectToken.get(info.id)) return { ok: false };
      disconnectToken.delete(info.id);
      const off = offSet(); off.add(info.id); ls.set(OFF_LS, [...off].join(','));
      return { ok: true };
    },
  };
}
// Disconnecting needs a token that only the confirm dialog in this page hands out.
const disconnectToken = new Map();
export function disconnectTokenFor(id) { const t = uid('dc'); disconnectToken.set(id, t); return t; }
export function reconnect(id) { const off = offSet(); off.delete(id); ls.set(OFF_LS, [...off].join(',')); }

for (const p of PLATFORMS) if (p.id !== 'claude') registerPlatform(relayAdapter(p));

/** Ask an agent's platform. Claude agents never come here (ai.js keeps them). */
export async function askPlatform(id, req) {
  const p = registry.get(id);
  if (!p) throw new Error(`Unknown platform: ${id}`);
  return p.ask(req);
}

// ---- the approval gate -----------------------------------------------------------
/**
 * Anything an agent on any platform proposes that is one-way becomes a draft
 * waiting at the counter. Nothing here (or anywhere in the page) carries it out:
 * once approved, the person does it themselves from the draft.
 */
export function gateActions(agentId, actions, { orderId = null } = {}) {
  const made = [];
  for (const raw of (Array.isArray(actions) ? actions : []).slice(0, 10)) {
    const kind = String(raw?.kind || raw?.name || 'action').toLowerCase().slice(0, 40);
    const what = scrubSecrets(String(raw?.summary || raw?.description || JSON.stringify(raw?.args ?? raw ?? {})).slice(0, 2000));
    const id = uid('o');
    const a = state.agents[agentId];
    put('orders', id, {
      type: 'action', agentId, title: `Draft: ${kind} (${a?.name || 'agent'})`.slice(0, 120),
      request: `${a?.name || 'An agent'} proposed a one-way step. It has not been done, and nothing in Simgentic will do it. If you approve, it is yours to carry out.\n\n${what}`,
      action: { kind, oneWay: ONE_WAY.includes(kind), fromOrder: orderId, platform: a?.platform || 'claude' },
      mode: 'managed', by: a?.name || 'Agent', stage: 'approve', status: 'waiting', waiting: 'approve', accepted: false, progress: 0.92,
      events: [{ t: nowIso(), stage: 'approve', note: `Proposed ${kind}: drafted only, waiting for you`, by: a?.name || 'Agent' }], createdAt: nowIso(),
    });
    addFeed(`${a?.name || 'An agent'} drafted a "${kind}" step. It waits for you at the counter.`, { agentId, orderId: id, kind: 'approval' });
    made.push(id);
  }
  return made;
}

// ---- keys never get saved ---------------------------------------------------------
const SECRET_RE = /\b(?:sk-ant-[A-Za-z0-9_-]{12,}|sk-(?:proj-|svcacct-)?[A-Za-z0-9_-]{20,}|xai-[A-Za-z0-9]{20,}|AIza[0-9A-Za-z_-]{30,}|ya29\.[0-9A-Za-z_.-]{20,}|astra_(?:at|rt)_[A-Za-z0-9_-]{12,})\b|\bBearer\s+[A-Za-z0-9._~+/=-]{20,}/g;
export const hasSecret = s => { SECRET_RE.lastIndex = 0; return SECRET_RE.test(String(s || '')); };
export function scrubSecrets(text) { return String(text ?? '').replace(SECRET_RE, '[key removed]'); }
/** Deep copy with every string scrubbed; returns the same object when nothing matched. */
export function scrubDeep(doc) {
  let raw; try { raw = JSON.stringify(doc); } catch { return doc; }
  if (!hasSecret(raw)) return doc;
  const walk = v => typeof v === 'string' ? scrubSecrets(v) : Array.isArray(v) ? v.map(walk) : v && typeof v === 'object' ? Object.fromEntries(Object.entries(v).map(([k, x]) => [scrubSecrets(k), walk(x)])) : v;
  return walk(doc);
}

// ---- onboarding drafts ---------------------------------------------------------------
const BLOCKED_NAMES = ['sims', 'simoleon', 'plumbob', 'chatgpt', 'openai', 'grok', 'xai', 'gemini', 'google', 'claude', 'anthropic', 'vertex', 'wati'];
/** Original names only: no game or vendor brand names. Returns '' when fine. */
export function nameProblem(name) {
  const n = String(name || '').trim();
  if (!n) return 'Give your agent a name.';
  if (n.length > 24) return 'Keep the name to 24 letters or fewer.';
  const low = n.toLowerCase().replace(/[^a-z0-9]+/g, ' ');
  const hit = BLOCKED_NAMES.find(b => low.split(' ').includes(b) || low.replace(/ /g, '') === b);
  if (hit) return `"${n}" is a product or company name. Pick an original name for your agent.`;
  return '';
}

/**
 * A drafted agent waits at the counter as one approval. Only the person's
 * Accept (orders.answer) hires it. Managers and outside agents can only draft.
 */
export function draftAgent({ platform = 'claude', role = 'builder', name, room, charter = '', by = 'You', id }) {
  const why = nameProblem(name); if (why) throw new Error(why);
  if (!PLATFORMS.some(p => p.id === platform)) throw new Error(`Unknown platform: ${platform}`);
  if (!ROLES[role]) throw new Error(`Unknown job: ${role}`);
  if (room && !AGENT_ROOMS.includes(room)) throw new Error(`Unknown room: ${room}`);
  if (id && state.orders[id]) throw new Error(`An order ${id} already exists`);
  const oid = id || uid('o');
  const info = platformInfo(platform);
  const draft = { platform, role, name: String(name).trim(), room: room || null, charter: scrubSecrets(String(charter || '')).slice(0, 2000) };
  put('orders', oid, {
    type: 'onboard', agentId: null, draft, title: `New agent: ${draft.name} on ${info.name}`,
    request: `${by} drafted a new agent. Nothing is hired or connected until you accept.\n\nPlatform: ${info.name} (${info.by})\nName: ${draft.name}\nJob: ${role}\nRoom: ${room || 'first room with space'}\n\nFirm limits:\n- ${FIRM_LIMITS.join('\n- ')}${draft.charter ? `\n\nCharter:\n${draft.charter}` : ''}`,
    mode: 'managed', by, stage: 'approve', status: 'waiting', waiting: 'approve', accepted: false, progress: 0.92,
    events: [{ t: nowIso(), stage: 'approve', note: `Drafted by ${by}: waiting for your one approval`, by }], createdAt: nowIso(),
  });
  addFeed(`${by} drafted a new agent, ${draft.name} on ${info.name}. It waits for you at the counter.`, { orderId: oid, kind: 'approval' });
  return oid;
}
export const openDrafts = () => list('orders').filter(o => o.type === 'onboard' && o.status === 'waiting');
