// Simgentic 0.5: the 0.4 relay, inside the public server. Same adapters, same
// rules (no tools sent, nothing a model proposes is carried out, keys scrubbed),
// but authorised by the signed-in session instead of a shared token, and only
// for handles listed in RELAY_HANDLES. Keys live in the server's settings
// (App Service settings or Key Vault references), never in a browser.

import { ADAPTERS as RELAY_ADAPTERS } from '../relay/relay.mjs';

// Claude, through the official SDK. The model is never guessed: set ANTHROPIC_MODEL.
const claude = {
  need: ['ANTHROPIC_API_KEY', 'ANTHROPIC_MODEL'],
  async ask(r, e) {
    const { default: Anthropic } = await import('@anthropic-ai/sdk');
    const client = new Anthropic({ apiKey: e.ANTHROPIC_API_KEY, ...(e.ANTHROPIC_BASE ? { baseURL: e.ANTHROPIC_BASE } : {}), maxRetries: 2, timeout: 120_000 });
    let msg;
    try {
      msg = await client.messages.create({ model: e.ANTHROPIC_MODEL, max_tokens: r.maxTokens, ...(r.system ? { system: r.system } : {}), messages: r.messages });
    } catch (err) {
      throw Object.assign(new Error(`Claude answered ${err?.status || 'with an error'}${err?.error?.error?.message ? ': ' + String(err.error.error.message).slice(0, 300) : ''}`), { status: err?.status });
    }
    if (msg.stop_reason === 'refusal') return { text: 'Claude declined this request.', proposedActions: [], usage: null };
    const text = (msg.content || []).filter(b => b.type === 'text').map(b => b.text).join('');
    return { text, proposedActions: [], usage: msg.usage ? { inputTokens: msg.usage.input_tokens ?? null, outputTokens: msg.usage.output_tokens ?? null } : null };
  },
};
export const ADAPTERS = { ...RELAY_ADAPTERS, claude };
export const readiness = e => Object.entries(ADAPTERS).map(([id, a]) => { const missing = a.need.filter(n => !e[n]); return { id, ready: !missing.length, missing }; });

const SECRET_RE = /\b(?:sk-[A-Za-z0-9_-]{12,}|xai-[A-Za-z0-9]{12,}|AIza[0-9A-Za-z_-]{20,}|ya29\.[0-9A-Za-z_.-]{20,}|astra_(?:at|rt)_[A-Za-z0-9_-]{8,})\b|\bBearer\s+[A-Za-z0-9._~+/=-]{12,}/g;
export function scrub(s, e) {
  let out = String(s ?? '').replace(SECRET_RE, '[key removed]');
  for (const k of Object.keys(e)) if (/(_KEY|_TOKEN|_SECRET|CONNECTION_STRING)$/.test(k) && e[k] && e[k].length >= 8) out = out.split(e[k]).join('[key removed]');
  return out;
}

/** Scrub every string (and key) inside a value, leaving its shape alone. */
export function scrubDeep(v, e = {}, depth = 0) {
  if (typeof v === 'string') return scrub(v, e);
  if (depth > 40 || v === null || typeof v !== 'object') return v;
  if (Array.isArray(v)) return v.map(x => scrubDeep(x, e, depth + 1));
  const out = {};
  for (const [k, x] of Object.entries(v)) out[scrub(k, e)] = scrubDeep(x, e, depth + 1);
  return out;
}

/** Validate and run one ask. Returns { status, body }. */
export async function relayAsk(body, e) {
  const a = ADAPTERS[body?.platform];
  if (!a) return { status: 400, body: { error: 'Unknown platform.', code: 'platform' } };
  const missing = a.need.filter(n => !e[n]);
  if (missing.length) return { status: 409, body: { error: `The server is missing ${missing.join(', ')}.`, code: 'not_ready' } };
  const messages = (Array.isArray(body.messages) ? body.messages : []).slice(-40).map(m => ({ role: m?.role === 'assistant' ? 'assistant' : 'user', content: String(m?.content ?? '').slice(0, 200_000) }));
  if (!messages.length) return { status: 400, body: { error: 'No messages.', code: 'empty' } };
  const r = { system: String(body.system || '').slice(0, 200_000), messages, maxTokens: Math.max(256, Math.min(32_000, +body.maxTokens || 8000)) };
  try {
    const out = await a.ask(r, e);
    return { status: 200, body: { text: scrub(out.text, e), proposedActions: (out.proposedActions || []).map(p => scrubDeep(p, e)), usage: out.usage } };
  } catch (err) {
    return { status: err?.status === 429 ? 429 : 502, body: { error: scrub(err?.message || 'The platform call failed.', e), code: err?.status === 429 ? 'rate_limited' : 'upstream' } };
  }
}
