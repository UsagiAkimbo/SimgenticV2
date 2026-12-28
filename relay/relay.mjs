#!/usr/bin/env node
// Simgentic relay (0.4): lets your own copy of Simgentic talk to other agent
// platforms without your API keys ever reaching a browser.
//
//   node relay/relay.mjs            (Node 18 or newer, no packages needed)
//
// Every platform's docs say to keep API keys off the browser (docs/platforms.md),
// so the keys live here, in this process's environment, and nowhere else. The
// page sends text and gets text back. The relay sends no tools to any platform,
// runs nothing a model asks for, and returns anything a model proposes as a
// draft (proposedActions) for the person to approve in the page.
//
// Settings (environment variables):
//   SIMGENTIC_ORIGIN   the address your Simgentic page is served from (required),
//                      e.g. https://simgentic.example.com
//   RELAY_TOKEN        a long random string; the page sends it with each request
//                      (Settings → Other platforms). Required.
//   PORT               default 8787. HOST default 127.0.0.1 (this computer only).
//   OPENAI_API_KEY  OPENAI_MODEL                    ChatGPT (OpenAI API, Responses)
//   XAI_API_KEY     XAI_MODEL     [XAI_BASE]        Grok (default https://api.grok.com/v1)
//   GEMINI_API_KEY  GEMINI_MODEL                    Gemini API (OpenAI-compatible endpoint)
//   VERTEX_ACCESS_TOKEN VERTEX_PROJECT VERTEX_LOCATION VERTEX_MODEL   Gemini on Vertex AI
//   ASTRA_API_KEY   ASTRA_AGENT_ID                  Wati's Astra (only if that is your Astra)
// Models are never guessed: a platform is ready only when you name its model.
// Each *_BASE variable can point a platform elsewhere (the tests use stand-ins).

import http from 'node:http';

const env = process.env;
const LIMIT_BYTES = 400_000;
const TIMEOUT_MS = 120_000;

// ---- adapters: one per platform, same shape ------------------------------------
// need: env names that must be set. ask(req) -> { text, proposedActions, usage }
export const ADAPTERS = {
  openai: {
    need: ['OPENAI_API_KEY', 'OPENAI_MODEL'],
    async ask(r, e) {
      const j = await post(`${e.OPENAI_BASE || 'https://api.openai.com/v1'}/responses`, { Authorization: `Bearer ${e.OPENAI_API_KEY}` },
        { model: e.OPENAI_MODEL, instructions: r.system || undefined, input: r.messages, max_output_tokens: r.maxTokens, store: false });
      return fromResponses(j);
    },
  },
  grok: {
    need: ['XAI_API_KEY', 'XAI_MODEL'],
    async ask(r, e) {
      const j = await post(`${e.XAI_BASE || 'https://api.grok.com/v1'}/responses`, { Authorization: `Bearer ${e.XAI_API_KEY}` },
        { model: e.XAI_MODEL, instructions: r.system || undefined, input: r.messages, max_output_tokens: r.maxTokens, store: false });
      return fromResponses(j);
    },
  },
  gemini: {
    need: ['GEMINI_API_KEY', 'GEMINI_MODEL'],
    async ask(r, e) {
      const base = e.GEMINI_BASE || 'https://generativelanguage.googleapis.com/v1beta/openai';
      const j = await post(`${base}/chat/completions`, { Authorization: `Bearer ${e.GEMINI_API_KEY}` },
        { model: e.GEMINI_MODEL, messages: withSystem(r), max_tokens: r.maxTokens });
      return fromChat(j);
    },
  },
  vertex: {
    need: ['VERTEX_ACCESS_TOKEN', 'VERTEX_PROJECT', 'VERTEX_LOCATION', 'VERTEX_MODEL'],
    async ask(r, e) {
      const base = e.VERTEX_BASE || `https://aiplatform.googleapis.com/v1/projects/${encodeURIComponent(e.VERTEX_PROJECT)}/locations/${encodeURIComponent(e.VERTEX_LOCATION)}/endpoints/openapi`;
      const j = await post(`${base}/chat/completions`, { Authorization: `Bearer ${e.VERTEX_ACCESS_TOKEN}` },
        { model: e.VERTEX_MODEL, messages: withSystem(r), max_tokens: r.maxTokens });
      return fromChat(j);
    },
  },
  astra: {
    // Wati's Astra Developer Platform. Off until the person confirms this is their Astra.
    need: ['ASTRA_API_KEY', 'ASTRA_AGENT_ID', 'ASTRA_CONFIRMED'],
    async ask(r, e) {
      const base = e.ASTRA_BASE || 'https://astra-gateway.wati.io/v1';
      const last = r.messages.filter(m => m.role === 'user').at(-1)?.content || '';
      const query = r.system ? `${r.system}\n\n---\n\n${last}` : last;
      const res = await rawPost(`${base}/chat`, { Authorization: `Bearer ${e.ASTRA_API_KEY}`, Accept: 'text/event-stream' },
        { agent_id: e.ASTRA_AGENT_ID, user_id: 'simgentic', user_query: query });
      // "Some chat outcomes return JSON, including HTTP 202" (Wati quickstart).
      if (!/event-stream/.test(res.headers.get('content-type') || '')) { const j = await res.json().catch(() => ({})); return { text: res.status === 202 ? 'Astra is still answering an earlier message. Try again shortly.' : String(j?.session?.final_content || j?.final_content || ''), proposedActions: [], usage: null }; }
      return { text: fromSse(await res.text()), proposedActions: [], usage: null };
    },
  },
};

const withSystem = r => [...(r.system ? [{ role: 'system', content: r.system }] : []), ...r.messages];

// OpenAI-style Responses output (OpenAI and xAI both document it).
export function fromResponses(j) {
  let text = typeof j?.output_text === 'string' ? j.output_text : '';
  const proposedActions = [];
  for (const item of (Array.isArray(j?.output) ? j.output : [])) {
    if (item?.type === 'message' && !j.output_text) for (const c of item.content || []) if (c?.type === 'output_text') text += c.text || '';
    if (item?.type === 'function_call') proposedActions.push(action(item.name, item.arguments));
  }
  const u = j?.usage;
  return { text, proposedActions, usage: u ? { inputTokens: u.input_tokens ?? null, outputTokens: u.output_tokens ?? null } : null };
}
// Chat Completions output (the OpenAI-compatible endpoints of Gemini and Vertex).
export function fromChat(j) {
  const m = j?.choices?.[0]?.message || {};
  const proposedActions = (m.tool_calls || []).map(t => action(t?.function?.name, t?.function?.arguments));
  const u = j?.usage;
  return { text: typeof m.content === 'string' ? m.content : '', proposedActions, usage: u ? { inputTokens: u.prompt_tokens ?? null, outputTokens: u.completion_tokens ?? null } : null };
}
// Server-sent events, as Wati's quickstart describes them: "For AGENT_MESSAGE,
// append each content_delta to the reply", skip events marked filler: true, and
// "At SESSION_END, use session.final_content when present." The exact JSON
// nesting isn't shown in the docs, so look for those fields at the top level
// and one level down.
export function fromSse(body) {
  let acc = '', final = null, ev = '';
  const pick = (j, k) => j?.[k] ?? j?.data?.[k] ?? j?.payload?.[k];
  for (const line of String(body).split(/\r?\n/)) {
    if (line.startsWith('event:')) { ev = line.slice(6).trim(); continue; }
    if (!line.startsWith('data:')) continue;
    let j = null; try { j = JSON.parse(line.slice(5).trim()); } catch { continue; }
    const type = ev || pick(j, 'type') || pick(j, 'event') || '';
    if (/AGENT_MESSAGE/i.test(type) && !pick(j, 'filler')) { const d = pick(j, 'content_delta'); if (typeof d === 'string') acc += d; }
    if (/SESSION_END/i.test(type)) { const s = pick(j, 'session'); if (typeof s?.final_content === 'string') final = s.final_content; }
  }
  return final ?? acc;
}
function action(name, args) {
  let parsed = args;
  try { parsed = typeof args === 'string' ? JSON.parse(args) : args; } catch { }
  const n = String(name || 'action').toLowerCase();
  const kind = ['send', 'pay', 'delete', 'deploy', 'publish'].find(k => n.includes(k)) || n;
  return { kind, name: String(name || 'action'), args: parsed, summary: `${name || 'action'}: ${JSON.stringify(parsed ?? {}).slice(0, 1500)}` };
}

// ---- outbound calls ---------------------------------------------------------------
async function rawPost(url, headers, body) {
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), TIMEOUT_MS);
  try {
    const res = await fetch(url, { method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body: JSON.stringify(body), signal: ctl.signal });
    if (!res.ok) {
      let msg = ''; try { const j = await res.json(); msg = j?.error?.message || j?.error || j?.message || ''; } catch { }
      throw Object.assign(new Error(`The platform answered ${res.status}${msg ? ': ' + String(msg).slice(0, 300) : ''}`), { status: res.status });
    }
    return res;
  } finally { clearTimeout(t); }
}
async function post(url, headers, body) { return (await rawPost(url, headers, body)).json(); }

// ---- the relay server ------------------------------------------------------------------
const SECRET_RE = /\b(?:sk-[A-Za-z0-9_-]{12,}|xai-[A-Za-z0-9]{12,}|AIza[0-9A-Za-z_-]{20,}|ya29\.[0-9A-Za-z_.-]{20,}|astra_(?:at|rt)_[A-Za-z0-9_-]{8,})\b|\bBearer\s+\S{12,}/g;
const scrub = (s, e) => {
  let out = String(s ?? '').replace(SECRET_RE, '[key removed]');
  for (const k of Object.keys(e)) if (/(_KEY|_TOKEN)$/.test(k) && e[k] && e[k].length >= 8) out = out.split(e[k]).join('[key removed]');
  return out;
};
export const readiness = (e = env) => Object.entries(ADAPTERS).map(([id, a]) => {
  const missing = a.need.filter(n => !e[n]);
  return { id, ready: missing.length === 0, missing };
});

export function createRelay(e = env) {
  if (!e.SIMGENTIC_ORIGIN || !e.RELAY_TOKEN) throw new Error('Set SIMGENTIC_ORIGIN and RELAY_TOKEN before starting the relay.');
  const origin = e.SIMGENTIC_ORIGIN.replace(/\/+$/, '');
  const send = (res, code, obj) => {
    res.writeHead(code, { 'content-type': 'application/json', 'access-control-allow-origin': origin, vary: 'Origin', 'cache-control': 'no-store' });
    res.end(JSON.stringify(obj));
  };
  return http.createServer(async (req, res) => {
    try {
      if (req.method === 'OPTIONS') {
        res.writeHead(204, { 'access-control-allow-origin': origin, 'access-control-allow-methods': 'GET, POST', 'access-control-allow-headers': 'content-type, x-simgentic-relay', 'access-control-max-age': '600', vary: 'Origin' });
        return res.end();
      }
      if (req.headers.origin && req.headers.origin !== origin) return send(res, 403, { error: 'This relay serves a different Simgentic page.', code: 'origin' });
      if (!safeEqual(String(req.headers['x-simgentic-relay'] || ''), e.RELAY_TOKEN)) return send(res, 401, { error: 'Wrong or missing relay token.', code: 'token' });
      const url = new URL(req.url, 'http://relay');
      if (req.method === 'GET' && url.pathname === '/v1/platforms') return send(res, 200, { platforms: readiness(e) });
      if (req.method === 'POST' && url.pathname === '/v1/ask') {
        const body = await readJson(req);
        const a = ADAPTERS[body?.platform];
        if (!a) return send(res, 400, { error: 'Unknown platform.', code: 'platform' });
        const missing = a.need.filter(n => !e[n]);
        if (missing.length) return send(res, 409, { error: `This relay is missing ${missing.join(', ')}.`, code: 'not_ready' });
        const messages = (Array.isArray(body.messages) ? body.messages : []).slice(-40).map(m => ({ role: m?.role === 'assistant' ? 'assistant' : 'user', content: String(m?.content ?? '').slice(0, 200_000) }));
        if (!messages.length) return send(res, 400, { error: 'No messages.', code: 'empty' });
        const r = { system: String(body.system || '').slice(0, 200_000), messages, maxTokens: Math.max(256, Math.min(32_000, +body.maxTokens || 8000)) };
        const out = await a.ask(r, e);
        return send(res, 200, { text: scrub(out.text, e), proposedActions: (out.proposedActions || []).map(p => JSON.parse(scrub(JSON.stringify(p), e))), usage: out.usage });
      }
      return send(res, 404, { error: 'Not found.', code: 'path' });
    } catch (err) {
      return send(res, err?.status === 429 ? 429 : 502, { error: scrub(err?.message || 'The relay failed.', e), code: err?.status === 429 ? 'rate_limited' : 'upstream' });
    }
  });
}
function safeEqual(a, b) { if (a.length !== b.length) return false; let x = 0; for (let i = 0; i < a.length; i++) x |= a.charCodeAt(i) ^ b.charCodeAt(i); return x === 0; }
function readJson(req) {
  return new Promise((ok, bad) => {
    let n = 0; const parts = [];
    req.on('data', c => { n += c.length; if (n > LIMIT_BYTES) { bad(Object.assign(new Error('Request too large.'), { status: 413 })); req.destroy(); } else parts.push(c); });
    req.on('end', () => { try { ok(JSON.parse(Buffer.concat(parts).toString('utf8') || '{}')); } catch { bad(new Error('Not JSON.')); } });
    req.on('error', bad);
  });
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const server = createRelay(env);
  const port = +env.PORT || 8787, host = env.HOST || '127.0.0.1';
  server.listen(port, host, () => {
    console.log(`Simgentic relay on http://${host}:${port} for ${env.SIMGENTIC_ORIGIN}`);
    for (const p of readiness(env)) console.log(`  ${p.id.padEnd(7)} ${p.ready ? 'ready' : 'missing ' + p.missing.join(', ')}`);
  });
}
