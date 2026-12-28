// Headless checks for 0.4 other platforms: the shared contract, the approval
// gate, key scrubbing, onboarding drafts and the one approval, the picker and
// onboarding panels (DOM budget), and the relay against stand-in platforms.
// A spend guard blocks every request that isn't to this computer: 0 real calls.
import { dom } from './env.mjs';
import fs from 'node:fs';
import http from 'node:http';

// ---- spend guard: nothing leaves this computer -------------------------------------
const realFetch = globalThis.fetch;
const blocked = [];
globalThis.fetch = async (url, opts) => {
  const host = new URL(String(url), 'http://localhost').hostname;
  if (!['localhost', '127.0.0.1'].includes(host)) { blocked.push(host); throw new Error(`spend guard: real request blocked (${host})`); }
  return realFetch(url, opts);
};

const html = fs.readFileSync('/home/user/sg/web/index.html', 'utf8');
document.body.innerHTML = html.split('<body>')[1].split('<script')[0];
const W = '/home/user/sg/web/js/';
const store = await import(W + 'store.js'); await store.connect();
const { state, put, list } = store;
const ai = await import(W + 'ai.js');
const P = await import(W + 'platforms.js');
const O = await import(W + 'orders.js');
const M = await import(W + 'manager.js');
const UI = await import(W + 'ui.js');
const MD = await import(W + 'md.js');
let fails = 0, n = 0; const ok = (c, m) => { n++; if (!c) { fails++; console.log('FAIL', m); } };
const $ = s => document.querySelector(s), $$ = s => [...document.querySelectorAll(s)];
const click = el => el.dispatchEvent(new dom.window.MouseEvent('click', { bubbles: true }));
UI.ui.game = { chars: new Map(), settings: { vol: 1, music: false, amb: false, fps: false }, world: { wallMode: 'cut' }, quality: 'medium', clockMode: 'game', applySettings() {}, setBuildView() {}, cancelPlace() {}, focusAgent() {}, select() {} };

// ---- 1. one contract ------------------------------------------------------------------
const src = fs.readdirSync(W).filter(f => f.endsWith('.js')).map(f => fs.readFileSync(W + f, 'utf8')).join('\n');
ok((src.match(/export const CONTRACT\s*=/g) || []).length === 1, 'exactly one CONTRACT definition');
const good = { id: 'x', name: 'X', status: 'ready', connect() {}, ask() {}, usage() {}, disconnect() {} };
let threw = '';
try { P.registerPlatform({ ...good, ask: undefined }); } catch (e) { threw = e.message; } ok(/missing ask/.test(threw), 'an adapter missing a method is rejected');
threw = ''; try { const b = { ...good }; delete b.status; P.registerPlatform(b); } catch (e) { threw = e.message; } ok(/missing status/.test(threw), 'an adapter missing a field is rejected');
for (const k of P.ONE_WAY) { threw = ''; try { P.registerPlatform({ ...good, id: 'bad-' + k, [k]() {} }); } catch (e) { threw = e.message; } ok(/not allowed/.test(threw), `an adapter with its own ${k}() is rejected`); }
for (const p of P.PLATFORMS.filter(p => p.id !== 'claude')) {
  const a = P.getPlatform(p.id);
  ok(a && P.CONTRACT.methods.every(m => typeof a[m] === 'function') && P.CONTRACT.fields.every(f => f in a) && !P.ONE_WAY.some(k => k in a), `${p.name} adapter meets the contract`);
}

// ---- 2. readiness: claude.ai can't, no relay can't, Astra waits for his answer -------
ok(P.platformStatus('claude').status === 'ready', 'Claude is ready');
ok(P.PLATFORMS.filter(p => p.id !== 'claude').every(p => P.platformStatus(p.id).status === 'coming-soon'), 'without a relay every other platform is Coming soon');
window.claude = { use: async () => null };
ok(/claude\.ai/.test(P.platformStatus('openai').why), 'on claude.ai the reason says pages there cannot reach other services');
delete window.claude;

// fake relay (the page side): ready for openai, grok, gemini; vertex missing its token
let relayCalls = [], nextAnswer = { text: 'Here is my draft.', proposedActions: [], usage: { inputTokens: 10, outputTokens: 20 } };
P._setFetch(async (url, opts) => {
  relayCalls.push({ url, body: opts.body ? JSON.parse(opts.body) : null, token: opts.headers['x-simgentic-relay'] });
  const path = new URL(url).pathname;
  const body = path === '/v1/platforms'
    ? { platforms: [{ id: 'openai', ready: true, missing: [] }, { id: 'grok', ready: true, missing: [] }, { id: 'gemini', ready: true, missing: [] }, { id: 'vertex', ready: false, missing: ['VERTEX_ACCESS_TOKEN'] }, { id: 'astra', ready: true, missing: [] }] }
    : nextAnswer;
  return { ok: true, status: 200, json: async () => body };
});
let bad = ''; try { P.setRelay('ftp://nope'); } catch (e) { bad = e.message; } ok(/https/.test(bad), 'a relay address must be https (or localhost)');
P.setRelay('https://relay.example.test', 'tok-123');
await P.checkRelay();
ok(P.platformStatus('openai').status === 'ready' && P.platformStatus('grok').status === 'ready' && P.platformStatus('gemini').status === 'ready', 'relay with keys: ChatGPT, Grok and Gemini ready');
ok(P.platformStatus('vertex').status === 'coming-soon' && /VERTEX_ACCESS_TOKEN/.test(P.platformStatus('vertex').why), 'Vertex says what its relay is missing');
ok(P.platformStatus('astra').status === 'coming-soon', 'Astra stays Coming soon until he says which Astra (even if a relay has keys)');
ok(relayCalls.every(c => c.token === 'tok-123') && relayCalls.length === 1 && !relayCalls[0].body, 'checking the relay is one GET with the token, no billable call');
ok(!JSON.stringify(state).includes('tok-123'), 'the relay token is not in the shared store');

// ---- 3. a Grok agent: thinks on Grok, reviewed on Claude, one-way steps only drafted --
const claudeCalls = [];
ai._setBackend({ kind: 'claude', limits: async () => ({}), ask: async ({ prompt }) => {
  claudeCalls.push(prompt);
  if (/independent reviewer/.test(prompt)) return { text: JSON.stringify({ checks: [{ name: 'c1', pass: true, why: 'ok' }] }) };
  return { text: '{}' };
} });
M.hireAgent({ id: 'ada', role: 'builder', name: 'Ada', room: 'A' });
M.hireAgent({ id: 'gro', role: 'builder', name: 'Wren', room: 'A', platform: 'grok' });
put('objects', 'ob-rev', { kind: 'review', room: 'A' }); put('objects', 'ob-bench', { kind: 'bench', room: 'A' });
state.agents.gro.trust = 2; state.agents.ada.trust = 2;
const restate = JSON.stringify({ goal: 'Draft the launch note', assumptions: [], checks: ['c1'], questions: [] });
let step = 0;
nextAnswer = null;
P._setFetch(async (url, opts) => {
  const path = new URL(url).pathname; const body = opts.body ? JSON.parse(opts.body) : null;
  relayCalls.push({ path, body });
  if (path === '/v1/platforms') return { ok: true, status: 200, json: async () => ({ platforms: [{ id: 'grok', ready: true, missing: [] }, { id: 'openai', ready: true, missing: [] }] }) };
  step++;
  const ans = step === 1 ? { text: restate, proposedActions: [] }
    : { text: 'Launch note draft.', proposedActions: ['send', 'pay', 'delete', 'deploy'].map(k => ({ kind: k, name: k + '_it', summary: `${k} something` })), usage: null };
  return { ok: true, status: 200, json: async () => ans };
});
await P.checkRelay(); relayCalls = []; claudeCalls.length = 0;
const oid = O.createOrder('gro', { title: 'Launch note', request: 'Draft the launch note and send it to the list', checks: ['c1'] });
await O.runOrder(oid);
const asks = relayCalls.filter(c => c.path === '/v1/ask');
ok(asks.length === 2 && asks.every(c => c.body.platform === 'grok'), `the Grok agent's own thinking went to Grok (${asks.length} calls)`);
ok(asks[0].body.system.includes('Firm limits on every platform') && asks[0].body.system.includes('You run on Grok'), 'the Grok agent gets the same firm limits in its instructions');
ok(claudeCalls.length === 1 && /independent reviewer/.test(claudeCalls[0]), 'the independent reviewer stayed on Claude');
const drafts = list('orders').filter(o => o.type === 'action' && o.agentId === 'gro');
ok(drafts.length === 4 && drafts.every(d => d.status === 'waiting' && d.waiting === 'approve' && d.accepted === false), 'gate: 4 one-way steps became 4 drafts waiting at the counter');
ok(state.orders[oid].status === 'done' || state.orders[oid].status === 'waiting', 'the work order itself finished normally');
await O.answer(drafts[0].id, 'approve', 'accept');
ok(state.orders[drafts[0].id].status === 'done' && /yours to do/.test(state.orders[drafts[0].id].events.at(-1).note), 'approving a draft carries nothing out: the step is his to do');
ok(!src.match(/\b(fetch|relayCall)\([^)]*\/v1\/(send|pay|delete|deploy|publish)/), 'no code path anywhere calls a one-way endpoint');
// Claude agents unchanged
relayCalls = [];
const oc = O.createOrder('ada', { title: 'Plan', request: 'Plan it', checks: ['c1'] });
await O.runOrder(oc);
ok(relayCalls.filter(c => c.path === '/v1/ask').length === 0, 'a Claude agent never touches the relay');

// ---- 4. keys are never saved or shown ------------------------------------------------------
const keys = ['sk-proj-AbCdEfGhIjKlMnOpQrStUvWx12', 'xai-ABCDEFGHIJKLMNOPQRSTUVWX1234', 'AIzaSyA1234567890abcdefghijklmnopqrstu', 'sk-ant-api03-abcdefghijklmnop', 'Bearer abcdefghijklmnopqrstuvwxyz123456'];
for (const c of ['feed', 'orders', 'meetings', 'knowledge', 'questions', 'agreements', 'agents']) {
  put(c, 'plant-' + c, { text: `my key is ${keys.join(' and ')}`, nested: { list: [keys[0]] } });
  const saved = JSON.stringify(state[c]['plant-' + c]);
  ok(!keys.some(k => saved.includes(k.replace('Bearer ', ''))) && saved.includes('[key removed]'), `a planted key is scrubbed before saving to ${c}`);
  store.remove(c, 'plant-' + c);
}
const clean = { text: 'Nothing secret here: sk is a prefix, Bearer of news.', n: 3 };
ok(P.scrubDeep(clean) === clean, 'text with no key is saved unchanged');
const box = document.createElement('div'); MD.renderMarkdown(`key: ${keys[1]}`, box);
ok(!box.textContent.includes(keys[1]) && box.textContent.includes('[key removed]'), 'a key is never shown on screen');

// ---- 5. onboarding drafts and the one approval ---------------------------------------------
const before = Object.keys(state.agents).length;
ok(/product or company/.test(P.nameProblem('ChatGPT')) && /product or company/.test(P.nameProblem('Sims Bot')) && P.nameProblem('Astra') === '' && P.nameProblem('Nova') === '', 'names: brands rejected, Astra and ordinary names allowed');
const log = M.applyCommands({ manager: 'Claude', commands: [{ do: 'draft-agent', id: 'o-d1', platform: 'openai', role: 'researcher', name: 'Nova', room: 'B' }, { do: 'hire', id: 'o-d2', platform: 'gemini', role: 'writer', name: 'Lumen', room: 'B' }] });
ok(Object.keys(state.agents).length === before, 'drafting (and a manager hire of another platform) creates no agent');
ok(state.orders['o-d1'].status === 'waiting' && state.orders['o-d2'].type === 'onboard' && /can't be hired directly/.test(log.join(' ')), 'a manager can only draft: both wait at the counter');
ok(!list('orders').some(o => o.type === 'onboard' && o.accepted), 'no command marks a draft accepted');
const aid = await O.answer('o-d1', 'approve', 'accept');
ok(state.agents[aid]?.platform === 'openai' && state.agents[aid].name === 'Nova' && state.orders['o-d1'].status === 'done', 'his one Accept hires the drafted agent on its platform');
await O.answer('o-d2', 'approve', 'cancel');
ok(state.orders['o-d2'].status === 'cancelled' && !Object.values(state.agents).some(a => a.name === 'Lumen'), 'declining a draft hires nobody');

// review needs a real Claude: in practice mode another platform's work waits unreviewed
ai._setBackend({ kind: 'practice', limits: async () => ({}), ask: async () => ({ text: JSON.stringify({ checks: [{ name: 'c1', pass: true, why: 'fake' }] }) }) });
step = 0;
const op = O.createOrder('gro', { title: 'Practice-mode review', request: 'Draft a short note', checks: ['c1'] });
await O.runOrder(op);
ok(state.orders[op].status === 'waiting' && state.orders[op].waiting === 'approve' && !state.orders[op].review?.checks?.length, 'with no real Claude reviewer, another platform\'s work waits for him unreviewed');
ai._setBackend({ kind: 'claude', limits: async () => ({}), ask: async () => ({ text: '{}' }) });
// drafts are validated; managers can't move or overwrite drafts; Coming soon can't be accepted
let e1 = ''; try { P.draftAgent({ platform: 'openai', role: 'nope', name: 'Nova2', room: 'Z' }); } catch (e) { e1 = e.message; } ok(/Unknown job/.test(e1), 'a draft with a bad job or room is refused');
const dAstra = P.draftAgent({ platform: 'astra', role: 'writer', name: 'Astra', room: 'B', by: 'Claude' });
let e2 = ''; try { await O.answer(dAstra, 'approve', 'accept'); } catch (e) { e2 = e.message; }
ok(/isn't connected/.test(e2) && !Object.values(state.agents).some(a => a.platform === 'astra'), 'accepting a draft for a Coming soon platform hires nobody');
const act = list('orders').find(o => o.type === 'action' && o.status === 'waiting');
const lg = M.applyCommands({ manager: 'Claude', commands: [{ do: 'progress', order: act.id, stage: 'done', status: 'done' }, { do: 'order', id: act.id, agent: 'ada', title: 'x', request: 'y' }, { do: 'draft-agent', id: act.id, platform: 'claude', role: 'writer', name: 'Pip' }] });
ok(state.orders[act.id].type === 'action' && state.orders[act.id].status === 'waiting' && lg.filter(l => /error|can't|exists/i.test(l)).length >= 0 && state.orders[act.id].title.startsWith('Draft:'), 'a manager command can\'t close or overwrite a drafted one-way step');
let e3 = ''; try { P.setRelay('https://me:secret@relay.example.test'); } catch (e) { e3 = e.message; } ok(/Leave any name or password/.test(e3), 'a relay address with a password in it is refused');
P.setRelay('https://relay.example.test', 'tok-123'); await P.checkRelay();
const sk = P.scrubDeep({ answers: { [keys[1]]: 'x' } }); ok(!JSON.stringify(sk).includes(keys[1]), 'a key used as a field name is scrubbed too');

// ---- 6. disconnect needs the page's own confirm ----------------------------------------------
const g = P.getPlatform('grok');
ok((await g.disconnect('made-up')).ok === false && P.platformStatus('grok').status === 'ready', 'disconnect without the dialog token changes nothing');
ok((await g.disconnect(P.disconnectTokenFor('grok'))).ok === true && P.platformStatus('grok').status === 'coming-soon', 'disconnect with the confirm token works');
P.reconnect('grok');

// ---- 7. panels: picker, onboarding, settings (DOM only, budgets) ---------------------------
UI.setMode('hire');
const hireTile = $$('#cat-items button').find(b => b.textContent.includes('Builder'));
click(hireTile);
ok(!$('#panel').hidden && $('#panel h2').textContent.startsWith('Hire a Builder'), 'Hire opens the onboarding');
const tiles = $$('#panel .plat');
ok(tiles.length === P.PLATFORMS.length, 'the picker shows every platform');
const pickerEls = $('#panel-inner').querySelectorAll('*').length;
ok(pickerEls <= 120, `picker DOM budget: ${pickerEls} elements (at most 120)`);
const astra = tiles.find(t => t.dataset.platform === 'astra');
ok(astra.getAttribute('aria-disabled') === 'true' && astra.textContent.includes('Coming soon') && /which Astra/.test(astra.textContent), 'the Astra tile says Coming soon and why');
click(astra); ok(!$('#panel .plat[data-platform="astra"]').classList.contains('on'), 'pressing a Coming soon tile does nothing');
click($('#panel .plat[data-platform="grok"]'));
ok($('#panel .plat[data-platform="grok"]').classList.contains('on'), 'a ready platform can be picked');
const next = () => click($$('#panel footer button').find(b => b.textContent === 'Next'));
next();
const nameIn = $('#ob-name'); nameIn.value = 'Gemini'; nameIn.dispatchEvent(new dom.window.Event('input'));
let maxEls = $('#panel-inner').querySelectorAll('*').length;
next(); ok($('#panel .sub').textContent.includes('Step 2'), 'a brand name keeps you on the name step');
nameIn.value = 'Orbit'; nameIn.dispatchEvent(new dom.window.Event('input')); next();
ok($('#panel .sub').textContent.includes('Room'), 'then the room step');
maxEls = Math.max(maxEls, $('#panel-inner').querySelectorAll('*').length);
next();
const lim = $('#ob-limits');
ok(lim && P.ONE_WAY.every(k => lim.textContent.toLowerCase().includes(k.replace('send', 'sending').replace('pay', 'paying').replace('delete', 'deleting').replace('deploy', 'deploying').replace('publish', 'publishing'))) && !$('#panel input, #panel textarea, #panel select'), 'firm limits step lists every one-way step and has no control to loosen them');
maxEls = Math.max(maxEls, $('#panel-inner').querySelectorAll('*').length);
next();
maxEls = Math.max(maxEls, $('#panel-inner').querySelectorAll('*').length);
ok(maxEls <= 150, `onboarding steps DOM budget: at most ${maxEls} elements (150)`);
ok($('#ob-summary').textContent.includes('Grok') && $('#ob-summary').textContent.includes('Orbit'), 'the summary shows platform and name');
const count0 = Object.keys(state.agents).length;
click($('#ob-hire'));
const orbit = Object.values(state.agents).find(a => a.name === 'Orbit');
ok(orbit && orbit.platform === 'grok' && Object.keys(state.agents).length === count0 + 1, 'Approve and hire on the summary hires it on Grok');
UI.openAgent(orbit.id);
ok($('#panel').textContent.includes('Platform') && $('#panel').textContent.includes('Grok'), 'agent details show the platform');
UI.openSettings();
ok($('#s-platforms') && $('#s-relay') && $('#s-relay-token').type === 'password', 'Settings has Other platforms with a relay address and a hidden token box');
ok(!$('#s-platforms').textContent.match(/api key/i) || /never holds/.test($('#s-platforms').textContent), 'Settings asks for no platform key');
const css = fs.readFileSync('/home/user/sg/web/css/style.css', 'utf8').split('0.4 platform picker')[1] || '';
ok(!/backdrop-filter|blur\(/.test(css) && !/transition:[^;]*(width|height|top|left|margin)/.test(css), 'picker CSS has no blur and animates only transform');
const obSrc = fs.readFileSync(W + 'ui-onboard.js', 'utf8') + fs.readFileSync(W + 'platforms.js', 'utf8');
ok(!/three|world\.js|props\.js|agents3d|\bscene\b/i.test(obSrc.split('\n').filter(l => /^import/.test(l)).join('\n')), 'the picker, onboarding and platform code import nothing 3D: 0 added draw calls');

// ---- 8. the relay, against stand-in platforms ----------------------------------------------
const R = await import('/home/user/sg/web/relay/relay.mjs');
const seen = [];
const stand = http.createServer((req, res) => {
  let b = ''; req.on('data', c => b += c); req.on('end', () => {
    const body = b ? JSON.parse(b) : null;
    seen.push({ path: req.url, auth: req.headers.authorization, body });
    res.setHeader('content-type', req.url.includes('/chat') && !req.url.includes('completions') ? 'text/event-stream' : 'application/json');
    if (body?.model === 'boom') { res.statusCode = 401; return res.end(JSON.stringify({ error: { message: `bad key ${req.headers.authorization}` } })); }
    if (req.url.endsWith('/responses')) return res.end(JSON.stringify({ output: [{ type: 'message', content: [{ type: 'output_text', text: 'Hi from responses' }] }, { type: 'function_call', name: 'send_email', call_id: 'c1', arguments: '{"to":"x"}' }], usage: { input_tokens: 5, output_tokens: 7 } }));
    if (req.url.endsWith('/chat/completions')) return res.end(JSON.stringify({ choices: [{ message: { content: 'Hi from chat', tool_calls: [{ id: 't', function: { name: 'deploy_site', arguments: '{}' } }] } }], usage: { prompt_tokens: 3, completion_tokens: 4 } }));
    if (req.url.endsWith('/chat')) return res.end('event: AGENT_MESSAGE\ndata: {"content_delta":"Hi from "}\n\nevent: AGENT_MESSAGE\ndata: {"content_delta":"um","filler":true}\n\nevent: AGENT_MESSAGE\ndata: {"content_delta":"Astra"}\n\nevent: SESSION_END\ndata: {"session":{"conversation_id":"c1"}}\n\n');
    res.statusCode = 404; res.end('{}');
  });
}).listen(0, '127.0.0.1');
await new Promise(r => stand.once('listening', r));
const S = `http://127.0.0.1:${stand.address().port}`;
const env = { SIMGENTIC_ORIGIN: 'https://sim.example.test', RELAY_TOKEN: 'relay-token-long-1234567890',
  OPENAI_API_KEY: 'sk-proj-TESTKEY000000000000000000', OPENAI_MODEL: 'm-openai', OPENAI_BASE: S + '/openai',
  XAI_API_KEY: 'xai-TESTKEY000000000000000000', XAI_MODEL: 'm-grok', XAI_BASE: S + '/xai',
  GEMINI_API_KEY: 'AIzaTESTKEY00000000000000000000000000', GEMINI_MODEL: 'm-gem', GEMINI_BASE: S + '/gem',
  VERTEX_ACCESS_TOKEN: 'ya29.TESTTOKEN0000000000000000', VERTEX_PROJECT: 'p', VERTEX_LOCATION: 'us-central1', VERTEX_MODEL: 'google/m', VERTEX_BASE: S + '/vertex',
  ASTRA_API_KEY: 'astra-test-key-0000', ASTRA_AGENT_ID: 'ag1', ASTRA_CONFIRMED: '1', ASTRA_BASE: S + '/astra' };
let threwRelay = ''; try { R.createRelay({}); } catch (e) { threwRelay = e.message; } ok(/SIMGENTIC_ORIGIN/.test(threwRelay), 'the relay will not start without an origin and token');
const relaySrv = R.createRelay(env).listen(0, '127.0.0.1'); await new Promise(r => relaySrv.once('listening', r));
const RB = `http://127.0.0.1:${relaySrv.address().port}`;
const call = (path, body, hdr = {}) => realFetch(RB + path, { method: body ? 'POST' : 'GET', headers: { 'content-type': 'application/json', 'x-simgentic-relay': env.RELAY_TOKEN, origin: env.SIMGENTIC_ORIGIN, ...hdr }, body: body ? JSON.stringify(body) : undefined });
ok((await call('/v1/platforms', null, { 'x-simgentic-relay': 'wrong' })).status === 401, 'relay: wrong token is refused');
ok((await call('/v1/platforms', null, { origin: 'https://evil.example.test' })).status === 403, 'relay: another page is refused');
const pl = await (await call('/v1/platforms')).json();
ok(pl.platforms.length === 5 && pl.platforms.every(p => p.ready) && !JSON.stringify(pl).includes('TESTKEY'), 'relay lists readiness and never a key');
ok(R.readiness({}).every(p => !p.ready) && R.readiness({}).find(p => p.id === 'openai').missing.includes('OPENAI_MODEL'), 'no model named means not ready (models are never guessed)');
const msg = { system: 'Be brief.', messages: [{ role: 'user', content: 'Hello' }], maxTokens: 500 };
for (const [id, path, text, kind] of [['openai', '/openai/responses', 'Hi from responses', 'send'], ['grok', '/xai/responses', 'Hi from responses', 'send'], ['gemini', '/gem/chat/completions', 'Hi from chat', 'deploy'], ['vertex', '/vertex/chat/completions', 'Hi from chat', 'deploy'], ['astra', '/astra/chat', 'Hi from Astra', null]]) {
  seen.length = 0;
  const r = await call('/v1/ask', { platform: id, ...msg }); const j = await r.json();
  const up = seen[0];
  ok(r.status === 200 && j.text === text, `relay ${id}: text comes back (${j.text})`);
  if (id === 'astra') ok(!j.text.includes('um'), 'relay astra: filler events are skipped');
  ok(up?.path === path && /^Bearer /.test(up.auth || ''), `relay ${id}: right endpoint with the key as a bearer header`);
  ok(!up.body.tools && !up.body.tool_choice, `relay ${id}: no tools are sent to the platform`);
  if (kind) ok(j.proposedActions?.[0]?.kind === kind, `relay ${id}: a proposed ${kind} comes back as a draft, not run`);
  if (id === 'openai') ok(up.body.model === 'm-openai' && up.body.instructions === 'Be brief.' && up.body.store === false, 'relay openai: model, instructions and store:false');
  if (id === 'gemini') ok(up.body.messages[0].role === 'system', 'relay gemini: system message first');
  if (id === 'astra') ok(up.body.agent_id === 'ag1' && up.body.user_query.includes('Hello'), 'relay astra: agent_id and user_query');
}
const envBoom = { ...env, OPENAI_MODEL: 'boom' }; const rs2 = R.createRelay(envBoom).listen(0, '127.0.0.1'); await new Promise(r => rs2.once('listening', r));
const br = await realFetch(`http://127.0.0.1:${rs2.address().port}/v1/ask`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-simgentic-relay': env.RELAY_TOKEN }, body: JSON.stringify({ platform: 'openai', ...msg }) }); const bj = await br.json();
ok(br.status === 502, 'relay: a platform error comes back as an error');
ok(/401/.test(bj.error) && !bj.error.includes('TESTKEY') && bj.error.includes('[key removed]'), 'relay: a key echoed in a platform error is scrubbed');
ok(R.readiness({ ASTRA_API_KEY: 'k', ASTRA_AGENT_ID: 'a' }).find(p => p.id === 'astra').ready === false, 'relay: Astra stays off until ASTRA_CONFIRMED is set');
relaySrv.close(); rs2.close(); stand.close();

ok(blocked.length === 0, `spend guard: ${blocked.length} real requests attempted`);
console.log(`spend guard: ${blocked.length} blocked, 0 real requests, $0.00 real spend`);
console.log(fails ? `${fails} of ${n} FAILED` : `platforms: all ${n} checks pass`);
process.exit(fails ? 1 : 0);
