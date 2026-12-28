// Simgentic 0.5: the game's side of accounts, against a real local server.
// jsdom stands in for the browser; a stand-in plays Claude for the server.
// Spend guard: nothing leaves this computer.

import assert from 'node:assert/strict';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { JSDOM } from 'jsdom';
import { spawn } from 'node:child_process';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const realFetch = globalThis.fetch;
let outside = 0;

// Stand-in for the Anthropic Messages API (the server's SDK points here).
let claudeCalls = 0;
const fakeClaude = http.createServer((req, res) => {
  let b = ''; req.on('data', c => b += c); req.on('end', () => {
    claudeCalls++;
    const j = JSON.parse(b);
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end(JSON.stringify({ id: 'msg_test', type: 'message', role: 'assistant', model: j.model, stop_reason: 'end_turn', content: [{ type: 'text', text: 'Hi from stand-in Claude: ' + j.messages.at(-1).content }], usage: { input_tokens: 5, output_tokens: 6 } }));
  });
}).listen(0, '127.0.0.1');
await new Promise(r => fakeClaude.once('listening', r));

const child = spawn(process.execPath, [path.join(root, 'tests/serve-test.mjs')], { env: { PATH: process.env.PATH, ANTHROPIC_API_KEY: 'sk-ant-test-0000000000000', ANTHROPIC_MODEL: 'stand-in', ANTHROPIC_BASE: `http://127.0.0.1:${fakeClaude.address().port}` }, stdio: ['ignore', 'pipe', 'inherit'] });
const base = (await new Promise(r => child.stdout.once('data', d => r(String(d))))).trim();

// A browser: jsdom at the site's address, with a cookie jar on fetch.
let cookie = '';
const dom = new JSDOM('<!DOCTYPE html><body></body>', { url: base + '/play' });
for (const k of ['window', 'document', 'localStorage', 'location', 'navigator', 'HTMLElement', 'Node', 'Event', 'CustomEvent']) { try { globalThis[k] = dom.window[k]; } catch { } }
globalThis.fetch = async (u, o = {}) => {
  const url = new URL(typeof u === 'string' ? u : u.url, base);
  if (url.origin !== base && url.hostname !== '127.0.0.1') { outside++; throw new Error('Spend guard: blocked ' + url.host); }
  const headers = { ...(o.headers || {}) };
  if (url.origin === base && cookie) headers.cookie = cookie;
  if (url.origin === base && (o.method || 'GET') !== 'GET') headers.origin = base;
  const r = await realFetch(url, { ...o, headers });
  const sc = r.headers.get('set-cookie'); if (sc) { const v = sc.split(';')[0]; cookie = /=$/.test(v) ? '' : v; }
  return r;
};

const results = []; let failN = 0;
const ok = (c, m) => { results.push((c ? 'ok   ' : 'FAIL ') + m); if (!c) failN++; };

// A guest in this browser has a local office from before.
localStorage.setItem('simgentic.v1.state', JSON.stringify({ agents: { kai: { name: 'Kai', role: 'analyst' } }, feed: { f1: { text: 'old note' } } }));

// Sign up (as the sign-up page would).
const su = await fetch('/api/signup', { method: 'POST', headers: { 'content-type': 'application/json', 'X-Simgentic': '1' }, body: JSON.stringify({ handle: 'pena', email: 'pena@example.com', password: 'blue kettle river lamp', displayName: 'Mr. Pena' }) });
ok(su.status === 201 && cookie.startsWith('sg_session='), 'signed up and the browser holds the session cookie');

const S = await import('../js/store.js');
const N = await import('../js/net.js');
const P = await import('../js/platforms.js');
const AI = await import('../js/ai.js');

const c = await S.connect(500);
ok(c.mode === 'server', 'signed in on the server: the store saves to the account (mode ' + c.mode + ')');
ok(N.net.me?.handle === 'pena' && N.net.me.webId === base + '/id/pena#me', 'the game knows who is signed in and their WebID');
ok(c.localWaiting === true && S.localCount() === 2, 'the older browser office is noticed, not moved');
ok(!S.state.agents.kai, 'the account office starts empty');

await S.put('agents', 'builder', { name: 'Ada', role: 'builder' });
await S.patch('agents', 'builder', { needs: { energy: 80 } });
await new Promise(r => setTimeout(r, 200));
let office = (await (await fetch('/api/office')).json()).state;
ok(office.agents.builder?.name === 'Ada' && office.agents.builder.needs.energy === 80, 'put and patch reach the server');
await S.remove('agents', 'builder'); await new Promise(r => setTimeout(r, 200));
office = (await (await fetch('/api/office')).json()).state;
ok(!office.agents.builder, 'remove reaches the server');
ok(JSON.parse(localStorage.getItem('simgentic.v1.state')).agents.kai, 'the browser office is untouched while signed in');

const n = await S.moveLocalToAccount();
office = (await (await fetch('/api/office')).json()).state;
ok(n === 2 && office.agents.kai?.name === 'Kai' && S.state.agents.kai && !S.conn.localWaiting, 'moving the browser office in, when asked, replaces the account office');

// Claude through the server, for a listed account.
const be = await AI.getBackend();
ok(be.kind === 'server', 'a listed account thinks on Claude through the server (backend ' + be.kind + ')');
const r = await AI.ask({ system: 'Be brief.', prompt: 'hello' });
ok(r.text === 'Hi from stand-in Claude: hello' && claudeCalls === 1, 'one ask, one call to (stand-in) Claude, text comes back');
ok(P.platformStatus('openai').status === 'coming-soon' && /missing/.test(P.platformStatus('openai').why), 'other platforms show what the server is missing');

// Signing out elsewhere: writes stop, and the game says so.
const saved = cookie; cookie = '';
await S.put('feed', 'f2', { text: 'after sign-out' }); await new Promise(r => setTimeout(r, 200));
ok(S.conn.signedOut === true && S.conn.canWrite === false, 'a write after the session ends marks the office signed out');
cookie = saved;

ok(outside === 0, 'spend guard: no request left this computer');
console.log(results.join('\n'));
console.log(failN ? `client: ${failN} FAILED` : `client: all ${results.length} checks pass`);
child.kill(); fakeClaude.close();
process.exit(failN ? 1 : 0);
