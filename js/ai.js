// Simgentic 0.1 — how agents think.
//
// Three backends, picked in this order:
//  1. "claude"   — on claude.ai the page asks Claude through the `sample`
//                  capability, on the viewer's own Claude plan. No key.
//  2. "api"      — anywhere else, with the player's own Anthropic API key, kept
//                  only in this browser (localStorage), sent only to the API.
//  3. "practice" — no AI at all: scripted answers so the loop can be learned.
// Every agent call goes through ask(); the work order pipeline never knows which.

import { askPlatform, checkRelay, relay, relayAsk } from './platforms.js';
import { serverRelayOn } from './net.js';

const KEY_LS = 'simgentic.apiKey';
const BASE_LS = 'simgentic.apiBase';
export const MODEL = 'claude-opus-5-6';

let backend = null;          // { kind, ask, limits }
let sampleNs = null;
export const usage = { calls: 0, chars: 0, lastError: null };

export function getKey() { try { return localStorage.getItem(KEY_LS) || ''; } catch { return ''; } }
export function setKey(k) { try { k ? localStorage.setItem(KEY_LS, k.trim()) : localStorage.removeItem(KEY_LS); } catch { } backend = null; }
export function getBase() { try { return localStorage.getItem(BASE_LS) || ''; } catch { return ''; } }
export function setBase(u) { try { u ? localStorage.setItem(BASE_LS, u.trim()) : localStorage.removeItem(BASE_LS); } catch { } backend = null; }

export async function probeSample(timeoutMs = 8000) {
  if (sampleNs) return sampleNs;
  try {
    if (!window.claude?.use) return null;
    sampleNs = await Promise.race([window.claude.use('sample'), new Promise(r => setTimeout(() => r(null), timeoutMs))]);
  } catch { sampleNs = null; }
  return sampleNs;
}

export async function getBackend() {
  if (backend) return backend;
  const s = await probeSample();
  if (s) backend = sampleBackend(s);
  else if (getKey()) backend = await apiBackend(getKey(), getBase());
  else if (serverRelayOn() && (await checkRelay(), relay.status?.claude?.ready)) backend = serverBackend();
  else backend = practiceBackend();
  return backend;
}
export const backendKind = () => backend?.kind || 'unknown';

/**
 * ask({ system, messages | prompt, tier: 'default'|'complex', research, maxTokens, onText, signal })
 * resolves { text, sources: [{url,title}], kind }
 */
export async function ask(opts) {
  // 0.4: an agent from another platform thinks on that platform, through the
  // person's relay. Calls with no platform (reviews, screens, minutes) stay on Claude.
  if (opts.platform && opts.platform !== 'claude') {
    usage.calls++;
    try { const r = await askPlatform(opts.platform, opts); usage.chars += (r.text || '').length; return { ...r, sources: [], kind: opts.platform }; }
    catch (e) { usage.lastError = e?.code || e?.message || String(e); throw e; }
  }
  const b = await getBackend();
  usage.calls++;
  try {
    const r = await b.ask(opts);
    usage.chars += (r.text || '').length;
    return { ...r, kind: b.kind };
  } catch (e) {
    usage.lastError = e?.code || e?.message || String(e);
    throw e;
  }
}

// ---- 1. Claude through the page (sample capability) ------------------------
function sampleBackend(s) {
  let lim = null;
  return {
    kind: 'claude',
    async limits() { if (!lim) { try { lim = await s.limits(); } catch { lim = {}; } } return lim; },
    async ask({ system, messages, prompt, tier = 'default', research = false, onText, signal }) {
      const msgs = messages ? messages.map(m => ({ ...m })) : [{ role: 'user', content: prompt }];
      // sample() has no system field: put the instructions at the top of the first turn.
      if (system) msgs[0] = { ...msgs[0], content: `${system}\n\n---\n\n${msgs[0].content}` };
      const l = await this.limits();
      const o = { modelTier: tier === 'complex' ? 'complex' : 'default', cache: false };
      if (onText) o.onText = ({ text }) => onText(text);
      if (signal) o.signal = signal;
      if (research && l.webSearch) o.webSearch = true;
      const r = await s(msgs, o);
      return { text: r.text || '', sources: r.sources || [], truncated: !!r.truncated };
    },
  };
}

// ---- 0.5: Claude through the Simgentic server (listed accounts only) --------
// The server holds the key; the page sends text and gets text back. No tools.
function serverBackend() {
  return {
    kind: 'server',
    async limits() { return { webSearch: false }; },
    async ask({ system, messages, prompt, maxTokens = 8000, signal }) {
      const msgs = (messages || [{ role: 'user', content: prompt }]).map(m => ({ role: m.role === 'assistant' ? 'assistant' : 'user', content: String(m.content ?? '') }));
      const j = await relayAsk({ platform: 'claude', system: system || '', messages: msgs, maxTokens }, signal);
      return { text: String(j?.text || ''), sources: [], truncated: false };
    },
  };
}

// ---- 2. The player's own API key (official SDK, vendored) -------------------
async function apiBackend(key, base) {
  const { Anthropic } = await import('../vendor/anthropic-sdk.min.js');
  const client = new Anthropic({ apiKey: key, dangerouslyAllowBrowser: true, ...(base ? { baseURL: base } : {}), maxRetries: 2 });
  return {
    kind: 'api',
    async limits() { return { webSearch: true }; },
    async ask({ system, messages, prompt, tier = 'default', research = false, maxTokens = 16000, onText, signal }) {
      const msgs = messages ? messages.map(m => ({ ...m })) : [{ role: 'user', content: prompt }];
      const params = {
        model: MODEL,
        max_tokens: maxTokens,
        system: system || undefined,
        messages: msgs,
        output_config: { effort: tier === 'complex' ? 'high' : 'medium' },
        betas: ['server-side-fallback-2026-07-01'],
        fallbacks: 'default',
      };
      if (research) params.tools = [{ type: 'web_search_20260318', name: 'web_search', max_uses: 5 }];
      let msg = null, guard = 0;
      // A server tool can pause a long turn: send it back to continue (at most 3 times).
      do {
        const stream = client.beta.messages.stream(params, { signal });
        if (onText) { let acc = ''; stream.on('text', d => { acc += d; onText(acc); }); }
        msg = await stream.finalMessage();
        if (msg.stop_reason === 'pause_turn') params.messages = [...params.messages, { role: 'assistant', content: msg.content }];
      } while (msg.stop_reason === 'pause_turn' && ++guard < 3);
      if (msg.stop_reason === 'refusal') {
        const err = new Error('Claude declined this request' + (msg.stop_details?.explanation ? ': ' + msg.stop_details.explanation : ''));
        err.code = 'refusal'; throw err;
      }
      const text = msg.content.filter(b => b.type === 'text').map(b => b.text).join('');
      const sources = [];
      for (const b of msg.content) {
        if (b.type === 'web_search_tool_result' && Array.isArray(b.content)) {
          for (const r of b.content) if (r.type === 'web_search_result' && r.url) sources.push({ url: r.url, title: r.title || r.url });
        }
      }
      return { text, sources, truncated: msg.stop_reason === 'max_tokens' };
    },
  };
}

// ---- 3. Practice mode: no AI, scripted, clearly labelled --------------------
function practiceBackend() {
  return {
    kind: 'practice',
    async limits() { return {}; },
    async ask({ messages, prompt, onText }) {
      const p = (prompt || messages?.at(-1)?.content || '').toLowerCase();
      let text;
      const ids = [...(prompt || '').matchAll(/<(?:question|item) id="([\w-]+)"/g)].map(m => m[1]);
      const who = [...(prompt || '').matchAll(/<(?:attendee|agent) id="([\w-]+)"/g)].map(m => m[1]);
      if (p.includes('[[meeting-turn]]')) {
        text = JSON.stringify({ replies: who.slice(0, 1).map(id => ({ agent: id, text: 'Practice mode: no AI is connected, so this is a scripted line. On claude.ai the attendees answer on your own Claude.' })), questions: [] });
      } else if (p.includes('[[meeting-minutes]]')) {
        text = JSON.stringify({ summary: 'Practice mode: no AI wrote these minutes.', decisions: [], actions: [] });
      } else if (p.includes('[[huddle-draft]]')) {
        text = JSON.stringify({ gives: Object.fromEntries(who.slice(0, 2).map(id => [id, 'Practice mode: no real agreement was made.'])), text: 'Practice huddle: nothing changes in how they work.', why: 'Practice mode' });
      } else if (p.includes('[[huddle-screen]]')) {
        text = JSON.stringify({ pass: false, why: 'Practice mode: no real screen ran.' });
      } else if (p.includes('[[exam-answers]]') || p.includes('[[study-quiz]]')) {
        text = JSON.stringify({ answers: ids.map(id => ({ id, answer: 'Practice mode: no AI answered this question.' })) });
      } else if (p.includes('[[exam-grade]]')) {
        text = JSON.stringify({ grades: ids.map(id => ({ id, pass: false, why: 'Practice mode: no real grading ran.' })) });
      } else if (p.includes('[[study-lesson]]')) {
        const doc = (prompt.match(/<document[^>]*>\n([\s\S]*?)<\/document>/) || [])[1] || '';
        const sents = doc.split(/(?<=[.!?])\s+/).map(x => x.trim()).filter(x => x.split(' ').length >= 5).slice(0, 5);
        text = JSON.stringify({ title: 'Practice lesson', summary: 'Practice mode: these points are copied sentences, not a real lesson.', points: sents.map(q => ({ point: q, quote: q })), glossary: [], quiz: sents.map((q, i) => ({ q: `Practice question ${i + 1}`, rubric: 'Practice mode.' })) });
      } else if (p.includes('[[study-grade]]')) {
        text = JSON.stringify({ quiz: ids.map(id => ({ id, pass: false, why: 'Practice mode' })), cites: { pass: false, why: 'Practice mode' }, safe: { pass: true, why: 'Practice mode' } });
      } else if (p.includes('"restate"') || p.includes('restate the goal')) {
        text = JSON.stringify({ goal: 'Practice run: produce a short first draft of what you asked for.', assumptions: ['This is practice mode, so no real AI is running.'], checks: ['Covers every part of the request', 'Says what is still unknown'] });
      } else if (p.includes('premise')) {
        text = JSON.stringify({ verdict: 'ok', issues: ['Practice mode: no real check was run.'] });
      } else if (p.includes('grade') || p.includes('reviewer')) {
        text = JSON.stringify({ checks: [{ name: 'Covers every part of the request', pass: true, why: 'Practice mode' }, { name: 'Says what is still unknown', pass: true, why: 'Practice mode' }] });
      } else if (p.includes('status update')) {
        text = 'Practice mode: I am at my desk and ready. Connect Claude to give me real work.';
      } else {
        text = '## Practice draft\n\nThis is a scripted answer: no AI ran. On claude.ai this office uses your own Claude; elsewhere, add an API key in Settings.\n\n- What you asked for would be built here.\n- Each stage you just watched is the real pipeline.';
      }
      for (let i = 1; i <= 4; i++) { await new Promise(r => setTimeout(r, 250)); onText?.(text.slice(0, Math.ceil(text.length * i / 4))); }
      return { text, sources: [] };
    },
  };
}

// ---- helpers ---------------------------------------------------------------
/** Pull the first JSON object out of a model reply. */
export function parseJson(text) {
  if (!text) return null;
  const fence = text.match(/```(?:json)?\s*([\s\S]*?)```/);
  const src = fence ? fence[1] : text;
  const i = src.indexOf('{');
  if (i < 0) return null;
  let depth = 0, inStr = false, esc = false;
  for (let j = i; j < src.length; j++) {
    const c = src[j];
    if (inStr) { if (esc) esc = false; else if (c === '\\') esc = true; else if (c === '"') inStr = false; continue; }
    if (c === '"') inStr = true;
    else if (c === '{') depth++;
    else if (c === '}' && --depth === 0) { try { return JSON.parse(src.slice(i, j + 1)); } catch { return null; } }
  }
  return null;
}

/** For tests: swap the backend. */
export function _setBackend(b) { backend = b; }
export const _make = { sampleBackend, apiBackend, practiceBackend };
