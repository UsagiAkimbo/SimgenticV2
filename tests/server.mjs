// Simgentic 0.5 server tests. In memory by default; against Azurite with
//   node tests/server.mjs --table
// A spend guard refuses every request that isn't to this computer: 0 requests
// to real Azure or any platform, $0.

import assert from 'node:assert/strict';
import path from 'node:path';
import http from 'node:http';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { createApp } from '../server/app.mjs';
import { createMemoryStore } from '../server/store-memory.mjs';
import { createTableStore } from '../server/store-table.mjs';
import * as A from '../server/accounts.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const REAL = process.argv.includes('--real');   // real Azure: needs TABLES_CONNECTION_STRING; removes its tables afterwards
const TABLE = REAL || process.argv.includes('--table');
const PREFIX = 'sgtest' + Date.now().toString(36);

// ---- spend guard -----------------------------------------------------------------
const realFetch = globalThis.fetch;
let outside = 0;
globalThis.fetch = (u, o) => {
  const host = new URL(typeof u === 'string' ? u : u.url).hostname;
  if (host !== '127.0.0.1' && host !== 'localhost') { outside++; return Promise.reject(new Error('Spend guard: blocked request to ' + host)); }
  return realFetch(u, o);
};

let pass = 0, failN = 0;
const results = [];
async function t(name, fn) {
  try { await fn(); pass++; results.push('ok   ' + name); }
  catch (e) { failN++; results.push('FAIL ' + name + '\n     ' + (e?.stack || e).toString().split('\n').slice(0, 4).join('\n     ')); }
}

// ---- store -----------------------------------------------------------------------
let azurite = null, store;
if (REAL) {
  if (!process.env.TABLES_CONNECTION_STRING) { console.error('Set TABLES_CONNECTION_STRING for --real.'); process.exit(2); }
  store = createTableStore({ connectionString: process.env.TABLES_CONNECTION_STRING, prefix: PREFIX });
} else if (TABLE) {
  azurite = spawn(process.execPath, [path.join(root, 'node_modules/azurite/dist/src/table/main.js'), '--inMemoryPersistence', '--tableHost', '127.0.0.1', '--tablePort', '10102', '--silent', '--disableTelemetry'], { stdio: 'ignore', cwd: '/tmp' });
  for (let i = 0; i < 50; i++) { try { await realFetch('http://127.0.0.1:10102/'); break; } catch { await new Promise(r => setTimeout(r, 200)); } }
  const cs = 'DefaultEndpointsProtocol=http;AccountName=devstoreaccount1;AccountKey=Eby8vdM02xNOcqFlqUwJPLlmEtlCDXJ1OUzFT50uSRZ6IFsuFq2UVErCz4I6tq/K1SZFPTOtr/KBHBeksoGMGw==;TableEndpoint=http://127.0.0.1:10102/devstoreaccount1;';
  store = createTableStore({ connectionString: cs, prefix: PREFIX, allowInsecure: true });
} else store = createMemoryStore();
await store.init();

// ---- stand-in platform (for the relay) --------------------------------------------
let platformCalls = 0;
const standin = http.createServer((req, res) => {
  let b = ''; req.on('data', c => b += c); req.on('end', () => {
    platformCalls++;
    const j = JSON.parse(b);
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end(JSON.stringify({ output_text: `echo ${j.input.at(-1).content} sk-abcdefghijklmnopqrstuv`, output: [{ type: 'function_call', name: 'send_email', arguments: '{"to":"x@example.com"}' }], usage: { input_tokens: 3, output_tokens: 4 } }));
  });
}).listen(0, '127.0.0.1');
await new Promise(r => standin.once('listening', r));

// ---- app -------------------------------------------------------------------------
let clock = Date.parse('2026-12-28T22:00:00Z');
const env = { OPENAI_API_KEY: 'sk-test-key-123456789', OPENAI_MODEL: 'stand-in-model', OPENAI_BASE: `http://127.0.0.1:${standin.address().port}` };
const quiet = { info() {}, warn() {}, error(...a) { console.error(...a); } };
const PORT_ORIGIN = 'http://localhost:0';
const cfg = {
  origin: 'http://localhost:8099', root, env, trustProxy: 'azure', relayAccounts: new Set(), mailPerHour: 1000, officeMaxChars: 2_000_000,
  mailMode: 'log', mailLog: false, emailPepper: 'test-pepper', sessionDays: 30, officeMaxDocs: 200,
  scrypt: { cost: 12, r: 8, p: 1, keylen: 64 }, // fast hashes for the tests; real settings are checked separately
};
void PORT_ORIGIN;
const app = createApp({ cfg, store, now: () => clock, log: quiet });
const server = app.server().listen(0, '127.0.0.1');
await new Promise(r => server.once('listening', r));
const base = `http://127.0.0.1:${server.address().port}`;

let ipN = 0;
function client(ip = `10.0.0.${++ipN}`) {
  let cookie = '';
  const c = {
    lastSetCookie: '',
    get cookie() { return cookie; }, set cookie(v) { cookie = v; },
    async req(method, p, body, headers = {}) {
      const h = { 'client-ip': ip + ':5555', ...headers };
      if (method !== 'GET') { h['x-simgentic'] ??= '1'; h.origin ??= cfg.origin; }
      if (body !== undefined) h['content-type'] ??= 'application/json';
      if (cookie) h.cookie = cookie;
      const r = await realFetch(base + p, { method, headers: h, body: body === undefined ? undefined : (typeof body === 'string' ? body : JSON.stringify(body)), redirect: 'manual' });
      const sc = r.headers.get('set-cookie');
      if (sc) { c.lastSetCookie = sc; const v = sc.split(';')[0]; cookie = /=$/.test(v) ? '' : v; }
      const text = await r.text();
      let j = null; try { j = JSON.parse(text); } catch { }
      return { status: r.status, j, text, headers: r.headers };
    },
  };
  return c;
}
const PW = 'blue kettle river lamp';

// ---- tests -----------------------------------------------------------------------
await t('real password settings: scrypt N=2^15 r=8 p=3, verifies, and rejects a wrong password', async () => {
  const h = await A.hashPassword(PW);
  assert.match(h, /^scrypt\$15\$8\$3\$[A-Za-z0-9_-]{22}\$[A-Za-z0-9_-]{86}$/);
  assert.equal(await A.verifyPassword(PW, h), true);
  assert.equal(await A.verifyPassword(PW + 'x', h), false);
  assert.equal(A.needsRehash('scrypt$12$8$1$a$b'), true);
});
await t('handle rules', () => {
  for (const ok of ['pena', 'mr-pena', 'a1b', 'x'.repeat(24)]) assert.ok(A.checkHandle(ok).handle, ok);
  for (const bad of ['ab', 'x'.repeat(25), '-pena', 'pena-', 'pe--na', 'pe_na', 'pé na', 'admin', 'id', 'simgentic']) assert.ok(!A.checkHandle(bad).handle, bad);
  assert.equal(A.checkHandle('  PENA ').handle, 'pena');
});
await t('password rules: 15+ characters, no common passwords', () => {
  assert.equal(A.checkPassword('short pass').code, 'weak_password');
  assert.equal(A.checkPassword('passwordpassword').code, 'weak_password');
  assert.equal(A.checkPassword('aaaaaaaaaaaaaaaaaaa').code, 'weak_password');
  assert.equal(A.checkPassword(PW).ok, true);
});

await t('handle check endpoint', async () => {
  const c = client();
  assert.deepEqual((await c.req('GET', '/api/handle?h=pena')).j, { handle: 'pena', available: true });
  assert.equal((await c.req('GET', '/api/handle?h=ab')).j.code, 'invalid');
  assert.equal((await c.req('GET', '/api/handle?h=admin')).j.code, 'reserved');
});

await t('writes need the Simgentic header, this site as Origin, and JSON', async () => {
  const c = client();
  const body = { handle: 'pena', email: 'pena@example.com', password: PW, displayName: 'Mr. Pena' };
  assert.equal((await c.req('POST', '/api/signup', body, { 'x-simgentic': '0' })).status, 403);
  assert.equal((await c.req('POST', '/api/signup', body, { origin: 'https://evil.example' })).status, 403);
  assert.equal((await c.req('POST', '/api/signup', body, { 'sec-fetch-site': 'cross-site' })).status, 403);
  assert.equal((await c.req('POST', '/api/signup', JSON.stringify(body), { 'content-type': 'text/plain' })).status, 415);
});

let pena, penaAccount;
await t('sign-up refuses weak passwords and bad fields', async () => {
  const c = client();
  assert.equal((await c.req('POST', '/api/signup', { handle: 'pena', email: 'pena@example.com', password: 'too short', displayName: 'P' })).j.code, 'weak_password');
  assert.equal((await c.req('POST', '/api/signup', { handle: 'pena', email: 'pena@example.com', password: 'qwertyuiopasdfgh', displayName: 'P' })).j.field, 'password');
  assert.equal((await c.req('POST', '/api/signup', { handle: 'pena', email: 'not-an-email', password: PW, displayName: 'P' })).j.field, 'email');
  assert.equal((await c.req('POST', '/api/signup', { handle: 'p!', email: 'pena@example.com', password: PW, displayName: 'P' })).j.field, 'handle');
});
await t('sign-up works, signs in, gives a WebID, and never returns the hash', async () => {
  pena = client();
  const r = await pena.req('POST', '/api/signup', { handle: 'Pena', email: 'Pena@Example.com', password: PW, displayName: 'Mr. Pena' });
  assert.equal(r.status, 201, r.text);
  penaAccount = r.j.account;
  assert.equal(penaAccount.handle, 'pena');
  assert.equal(penaAccount.email, 'pena@example.com');
  assert.equal(penaAccount.webId, 'http://localhost:8099/id/pena#me');
  assert.equal(penaAccount.relay, false, 'not listed yet');
  cfg.relayAccounts.add(penaAccount.id);
  assert.equal((await pena.req('GET', '/api/me')).j.account.relay, true);
  assert.ok(!('passHash' in penaAccount) && !r.text.includes('scrypt$'));
  assert.match(pena.lastSetCookie, /^sg_session=a_[a-z2-7]{26}\.[A-Za-z0-9_-]{43}; Path=\/; HttpOnly; SameSite=Lax; Max-Age=2592000$/);
  assert.equal((await pena.req('GET', '/api/me')).j.account.id, penaAccount.id);
});
await t('a handle or an email can only be claimed once', async () => {
  const c = client();
  const r1 = await c.req('POST', '/api/signup', { handle: 'pena', email: 'other@example.com', password: PW, displayName: 'X' });
  assert.equal(r1.status, 409); assert.equal(r1.j.code, 'taken');
  const r2 = await c.req('POST', '/api/signup', { handle: 'other', email: ' PENA@example.COM ', password: PW, displayName: 'X' });
  assert.equal(r2.status, 409); assert.equal(r2.j.code, 'email_taken');
});
await t('race: 12 sign-ups for one handle at once, exactly one wins', async () => {
  const rs = await Promise.all(Array.from({ length: 12 }, (_, i) => client().req('POST', '/api/signup', { handle: 'racer', email: `racer${i}@example.com`, password: PW, displayName: 'R' })));
  assert.equal(rs.filter(r => r.status === 201).length, 1, rs.map(r => r.status).join(','));
  assert.equal(rs.filter(r => r.status === 409 && r.j.code === 'taken').length, 11);
});
await t('race: 12 sign-ups for one email at once, exactly one wins', async () => {
  const rs = await Promise.all(Array.from({ length: 12 }, (_, i) => client().req('POST', '/api/signup', { handle: `mail-racer-${i}`, email: 'same@example.com', password: PW, displayName: 'R' })));
  assert.equal(rs.filter(r => r.status === 201).length, 1, rs.map(r => r.status).join(','));
  assert.equal(rs.filter(r => r.status === 409 && r.j.code === 'email_taken').length, 11);
});
await t('sign-up limit: 5 an hour from one address', async () => {
  const c = client();
  const codes = [];
  for (let i = 0; i < 6; i++) codes.push((await c.req('POST', '/api/signup', { handle: `limit-${i}`, email: `limit${i}@example.com`, password: PW, displayName: 'L' })).status);
  assert.deepEqual(codes, [201, 201, 201, 201, 201, 429]);
});

await t('sign out ends the session', async () => {
  const c = client();
  await c.req('POST', '/api/signin', { login: 'pena', password: PW });
  const saved = c.cookie;
  assert.equal((await c.req('POST', '/api/signout')).status, 200);
  c.cookie = saved; // a copied cookie no longer works
  assert.equal((await c.req('GET', '/api/me')).status, 401);
});
await t('sign in by handle or email, same answer for a wrong password and an unknown login', async () => {
  const c = client();
  assert.equal((await c.req('POST', '/api/signin', { login: 'PENA@example.com', password: PW })).status, 200);
  const w = await c.req('POST', '/api/signin', { login: 'pena', password: PW + '!' });
  const u = await c.req('POST', '/api/signin', { login: 'nobody-here', password: PW });
  assert.equal(w.status, 401); assert.equal(u.status, 401);
  assert.equal(w.j.error, u.j.error); assert.equal(w.j.code, 'wrong_login');
});
await t('5 wrong passwords lock that account’s sign-in for 15 minutes, even with the right one', async () => {
  const c = client();
  await client().req('POST', '/api/signup', { handle: 'locky', email: 'locky@example.com', password: PW, displayName: 'L' });
  for (let i = 0; i < 5; i++) assert.equal((await client().req('POST', '/api/signin', { login: 'locky', password: 'wrong password number ' + i })).status, 401);
  const r = await c.req('POST', '/api/signin', { login: 'locky@example.com', password: PW });
  assert.equal(r.status, 429); assert.equal(r.j.code, 'locked'); assert.ok(+r.headers.get('retry-after') > 0);
  clock += 15 * 60_000 + 1000;
  assert.equal((await c.req('POST', '/api/signin', { login: 'locky', password: PW })).status, 200);
});
await t('a tampered or expired session is refused and the cookie cleared', async () => {
  const c = client();
  await c.req('POST', '/api/signin', { login: 'pena', password: PW });
  const good = c.cookie;
  c.cookie = good.slice(0, -2) + (good.endsWith('AA') ? 'BB' : 'AA');
  const r = await c.req('GET', '/api/me');
  assert.equal(r.status, 401); assert.match(c.lastSetCookie, /Max-Age=0/);
  c.cookie = good; clock += 31 * 86_400_000;
  assert.equal((await c.req('GET', '/api/me')).status, 401);
  clock -= 31 * 86_400_000;
});

await t('account settings: display name, bio, show my team', async () => {
  const r = await pena.req('PATCH', '/api/me', { displayName: '  Mr.   Pena ', bio: 'Builds games\u202e and agents.', showTeam: false });
  assert.equal(r.j.account.displayName, 'Mr. Pena'); assert.equal(r.j.account.bio, 'Builds games and agents.');
  assert.equal((await pena.req('PATCH', '/api/me', { bio: 'x'.repeat(281) })).j.field, 'bio');
  assert.equal((await pena.req('PATCH', '/api/me', { showTeam: 'yes' })).status, 400);
});

await t('office: save, read back, delete; keys are scrubbed; bad names refused', async () => {
  assert.equal((await pena.req('PUT', '/api/office/agents/builder', { name: 'Ada', role: 'builder', job: 'Builds "things"', note: 'key sk-abcdefghijklmnopqrstuvwx' })).status, 200);
  assert.equal((await pena.req('PUT', '/api/office/orders/o-1', { title: 'One' })).status, 200);
  const g = await pena.req('GET', '/api/office');
  assert.equal(g.j.state.agents.builder.name, 'Ada');
  assert.equal(g.j.state.agents.builder.note, 'key [key removed]');
  assert.deepEqual(Object.keys(g.j.state).sort(), ['agents', 'agreements', 'feed', 'grades', 'knowledge', 'managers', 'meetings', 'objects', 'office', 'orders', 'pairs', 'questions']);
  assert.equal((await pena.req('DELETE', '/api/office/orders/o-1')).status, 200);
  assert.equal((await pena.req('GET', '/api/office')).j.state.orders['o-1'], undefined);
  assert.equal((await pena.req('PUT', '/api/office/secrets/x', {})).status, 400);
  assert.equal((await pena.req('PUT', '/api/office/orders/a%7Cb', {})).status, 400);
  assert.equal((await pena.req('PUT', '/api/office/orders/a%2Fb', {})).status, 400);
  assert.equal((await pena.req('PUT', '/api/office/orders/x', [1, 2])).status, 400);
  assert.equal((await client().req('GET', '/api/office')).status, 401);
});
await t('office: a 300,000-character document saves, a 450,000-character one is refused', async () => {
  assert.equal((await pena.req('PUT', '/api/office/knowledge/big', { text: 'é'.repeat(300_000) })).status, 200);
  assert.equal((await pena.req('GET', '/api/office')).j.state.knowledge.big.text.length, 300_000);
  assert.equal((await pena.req('PUT', '/api/office/knowledge/huge', { text: 'a'.repeat(450_000) })).status, 413);
  await pena.req('DELETE', '/api/office/knowledge/big');
});
await t('office: import moves a local office in, replace clears the old one, and the document cap holds', async () => {
  const c = client(); await c.req('POST', '/api/signup', { handle: 'importer', email: 'imp@example.com', password: PW, displayName: 'I' });
  await c.req('PUT', '/api/office/feed/old', { text: 'old' });
  const r = await c.req('POST', '/api/office/import', { replace: true, state: { agents: { kai: { name: 'Kai' } }, feed: { f1: { text: 'hi' } }, bogus: { x: {} } } });
  assert.equal(r.j.count, 2);
  const s = (await c.req('GET', '/api/office')).j.state;
  assert.equal(s.feed.old, undefined); assert.equal(s.agents.kai.name, 'Kai');
  const many = Object.fromEntries(Array.from({ length: 201 }, (_, i) => ['f' + i, { t: i }]));
  assert.equal((await c.req('POST', '/api/office/import', { replace: true, state: { feed: many } })).status, 413);
});

await t('WebID: Turtle by default, JSON-LD on request, the HTML page for browsers; never the email', async () => {
  const c = client();
  const ttl = await c.req('GET', '/id/pena');
  assert.equal(ttl.status, 200); assert.match(ttl.headers.get('content-type'), /^text\/turtle/);
  assert.equal(ttl.headers.get('access-control-allow-origin'), '*');
  assert.ok(ttl.text.includes('<http://localhost:8099/id/pena> a foaf:PersonalProfileDocument'));
  assert.ok(ttl.text.includes('foaf:primaryTopic <http://localhost:8099/id/pena#me>'));
  assert.ok(ttl.text.includes('a foaf:Person, foaf:Agent, schema:Person'));
  assert.ok(!ttl.text.includes('example.com'));
  assert.ok(!ttl.text.includes('agents/builder'), 'team hidden by default');
  const jl = await c.req('GET', '/id/pena', undefined, { accept: 'application/ld+json' });
  assert.match(jl.headers.get('content-type'), /^application\/ld\+json/);
  assert.equal(jl.j['@graph'][1]['@id'], 'http://localhost:8099/id/pena#me');
  const html = await c.req('GET', '/id/pena', undefined, { accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8' });
  assert.match(html.headers.get('content-type'), /^text\/html/); assert.ok(html.headers.get('content-security-policy'));
  assert.equal((await c.req('GET', '/id/nobody')).status, 404);
  assert.equal((await c.req('GET', '/id/pena/agents/builder')).status, 404);
});
await t('WebID: with Show my team on, agents get their own WebIDs acting for the person; Turtle strings are escaped', async () => {
  await pena.req('PATCH', '/api/me', { showTeam: true, displayName: 'Mr. "P" Pena' });
  const ttl = (await client().req('GET', '/id/pena')).text;
  assert.ok(ttl.includes('<http://localhost:8099/id/pena/agents/builder#me> a foaf:Agent, prov:SoftwareAgent'));
  assert.ok(ttl.includes('prov:actedOnBehalfOf <http://localhost:8099/id/pena#me>'));
  assert.ok(ttl.includes('foaf:name "Mr. \\"P\\" Pena"'));
  assert.ok(ttl.includes('schema:description "Builds \\"things\\""'));
  const ag = await client().req('GET', '/id/pena/agents/builder', undefined, { accept: 'application/ld+json' });
  assert.equal(ag.status, 200); assert.equal(ag.j['@graph'][1]['foaf:name'], 'Ada');
  const prof = (await client().req('GET', '/api/profile/pena')).j.profile;
  assert.equal(prof.team[0].webId, 'http://localhost:8099/id/pena/agents/builder#me');
  assert.ok(!JSON.stringify(prof).includes('example.com'));
  await pena.req('PATCH', '/api/me', { displayName: 'Mr. Pena' });
});

await t('email verify: the link is single use and marks the email verified', async () => {
  const r = await pena.req('POST', '/api/email/verify/send');
  assert.equal(r.status, 503); assert.equal(r.j.code, 'email_off');
  const link = app.mailer.sent.filter(m => m.to === 'pena@example.com' && /verify#t=/.test(m.link)).at(-1).link;
  assert.ok(link.startsWith('http://localhost:8099/verify#t='));
  const token = link.split('#t=')[1];
  assert.equal((await client().req('POST', '/api/email/verify', { token })).status, 200);
  assert.equal((await pena.req('GET', '/api/me')).j.account.emailVerified, true);
  assert.equal((await client().req('POST', '/api/email/verify', { token })).j.code, 'bad_token');
});
await t('forgot and reset: same answer for unknown emails; reset ends old sessions; old password stops working', async () => {
  const c = client();
  await c.req('POST', '/api/signup', { handle: 'resetme', email: 'resetme@example.com', password: PW, displayName: 'R' });
  assert.deepEqual((await client().req('POST', '/api/password/forgot', { email: 'nobody@example.com' })).j, { ok: true });
  await new Promise(r => setTimeout(r, 300));
  assert.equal(app.mailer.sent.filter(m => m.to === 'nobody@example.com').length, 0);
  assert.deepEqual((await client().req('POST', '/api/password/forgot', { email: 'ResetMe@example.com' })).j, { ok: true });
  await new Promise(r => setTimeout(r, 400));
  const token = app.mailer.sent.filter(m => m.to === 'resetme@example.com' && /reset#t=/.test(m.link)).at(-1).link.split('#t=')[1];
  assert.equal((await client().req('POST', '/api/password/reset', { token, password: 'short' })).j.code, 'weak_password');
  assert.equal((await client().req('POST', '/api/password/reset', { token, password: 'green window seven owls' })).status, 200);
  assert.equal((await c.req('GET', '/api/me')).status, 401);
  assert.equal((await client().req('POST', '/api/signin', { login: 'resetme', password: PW })).status, 401);
  assert.equal((await client().req('POST', '/api/signin', { login: 'resetme', password: 'green window seven owls' })).status, 200);
  assert.equal((await client().req('POST', '/api/password/reset', { token, password: 'another long password' })).j.code, 'bad_token');
});
await t('an expired reset link is refused', async () => {
  await client().req('POST', '/api/password/forgot', { email: 'pena@example.com' });
  await new Promise(r => setTimeout(r, 400));
  const token = app.mailer.sent.filter(m => m.to === 'pena@example.com' && /reset#t=/.test(m.link)).at(-1).link.split('#t=')[1];
  clock += 61 * 60_000;
  assert.equal((await client().req('POST', '/api/password/reset', { token, password: 'green window seven owls' })).j.code, 'bad_token');
  clock -= 61 * 60_000;
});
await t('change password: needs the current one; ends other sessions, keeps this one', async () => {
  const other = client(); await other.req('POST', '/api/signin', { login: 'pena', password: PW });
  assert.equal((await pena.req('POST', '/api/me/password', { current: 'wrong', next: 'purple harbor ninety cats' })).j.code, 'wrong_password');
  assert.equal((await pena.req('POST', '/api/me/password', { current: PW, next: 'purple harbor ninety cats' })).status, 200);
  assert.equal((await pena.req('GET', '/api/me')).status, 200);
  assert.equal((await other.req('GET', '/api/me')).status, 401);
});

await t('relay: only listed accounts; keys stay on the server; proposals come back as drafts', async () => {
  const c = client(); await c.req('POST', '/api/signup', { handle: 'stranger', email: 'stranger@example.com', password: PW, displayName: 'S' });
  assert.equal((await c.req('GET', '/relay/v1/platforms')).j.code, 'relay_off');
  assert.equal((await client().req('GET', '/relay/v1/platforms')).status, 401);
  const plats = (await pena.req('GET', '/relay/v1/platforms')).j.platforms;
  assert.equal(plats.find(p => p.id === 'openai').ready, true);
  assert.equal(plats.find(p => p.id === 'claude').ready, false);
  assert.ok(!JSON.stringify(plats).includes('sk-test'));
  const before = platformCalls;
  const r = await pena.req('POST', '/relay/v1/ask', { platform: 'openai', messages: [{ role: 'user', content: 'hello' }] });
  assert.equal(r.status, 200, r.text);
  assert.equal(r.j.text, 'echo hello [key removed]');
  assert.equal(r.j.proposedActions[0].kind, 'send');
  assert.equal(platformCalls, before + 1);
  assert.equal((await pena.req('POST', '/relay/v1/ask', { platform: 'claude', messages: [{ role: 'user', content: 'x' }] })).j.code, 'not_ready');
  assert.equal((await pena.req('POST', '/relay/v1/ask', { platform: 'openai', messages: [{ role: 'user', content: 'x' }] }, { 'x-simgentic': '' })).status, 403);
});

await t('delete account: needs the password; removes the office and sessions; the handle stays retired', async () => {
  const c = client(); await c.req('POST', '/api/signup', { handle: 'leaver', email: 'leaver@example.com', password: PW, displayName: 'L' });
  await c.req('PUT', '/api/office/agents/kai', { name: 'Kai' });
  assert.equal((await c.req('POST', '/api/me/delete', { password: 'nope' })).j.code, 'wrong_password');
  assert.equal((await c.req('POST', '/api/me/delete', { password: PW })).status, 200);
  assert.equal((await c.req('GET', '/api/me')).status, 401);
  assert.equal((await client().req('GET', '/api/handle?h=leaver')).j.available, false);
  assert.equal((await client().req('POST', '/api/signup', { handle: 'leaver', email: 'new@example.com', password: PW, displayName: 'L' })).j.code, 'taken');
  assert.equal((await client().req('GET', '/id/leaver')).status, 404);
  assert.equal((await client().req('POST', '/api/signin', { login: 'leaver', password: PW })).status, 401);
  assert.equal((await client().req('POST', '/api/signup', { handle: 'leaver-two', email: 'leaver@example.com', password: PW, displayName: 'L' })).status, 201, 'the email is free again');
});

await t('static files: pages, the game, compression, and nothing private', async () => {
  const c = client();
  for (const p of ['/', '/play', '/signup', '/signin', '/account', '/forgot', '/reset', '/verify', '/js/main.js', '/site/css/site.css', '/vendor/three.min.js', '/docs/relay.md'])
    assert.equal((await c.req('GET', p)).status, 200, p);
  for (const p of ['/server/app.mjs', '/package.json', '/node_modules/azurite/package.json', '/tests/server.mjs', '/relay/relay.mjs', '/js/../server/app.mjs', '/js/%2e%2e/server/app.mjs', '/docs/../package.json', '/site/.hidden', '/js/main.js%00'])
    { const x = await c.req('GET', p); assert.ok(x.status === 404 || x.status === 401, p + ' ' + x.status); assert.ok(!/import |export /.test(x.text), p); }
  const r = await realFetch(base + '/vendor/three.min.js', { headers: { 'accept-encoding': 'br' } });
  assert.equal(r.headers.get('content-encoding'), 'br');
  const etag = r.headers.get('etag'); await r.arrayBuffer();
  assert.equal((await realFetch(base + '/vendor/three.min.js', { headers: { 'if-none-match': etag } })).status, 304);
  assert.equal((await c.req('POST', '/play', {})).status, 405);
});


await t('review fixes: scrubbing keeps every field; a "Bearer" phrase doesn’t eat the next field', async () => {
  const r = await pena.req('PUT', '/api/office/knowledge/k1', { text: 'Send header Bearer abcdefghijklmnopqrstuvwxyz0123', note: 'second field', nested: { key: 'xai-ABCDEFGHIJKLMNOPQRST' } });
  assert.equal(r.status, 200, r.text);
  const d = (await pena.req('GET', '/api/office')).j.state.knowledge.k1;
  assert.equal(d.note, 'second field'); assert.equal(d.text, 'Send header [key removed]'); assert.equal(d.nested.key, '[key removed]');
  await pena.req('DELETE', '/api/office/knowledge/k1');
});
await t('review fixes: an office has a total size budget, and import counts old and new together', async () => {
  const c = client(); await c.req('POST', '/api/signup', { handle: 'budget', email: 'budget@example.com', password: PW, displayName: 'B' });
  for (let i = 0; i < 5; i++) assert.equal((await c.req('PUT', `/api/office/knowledge/b${i}`, { text: 'x'.repeat(390_000) })).status, 200);
  const full = await c.req('PUT', '/api/office/knowledge/b5', { text: 'x'.repeat(390_000) });
  assert.equal(full.status, 413); assert.match(full.j.error, /full/);
  assert.equal((await c.req('PUT', '/api/office/knowledge/b0', { text: 'x'.repeat(380_000) })).status, 200, 'replacing a doc counts only the difference');
  const c2 = client(); await c2.req('POST', '/api/signup', { handle: 'importer-two', email: 'imp2@example.com', password: PW, displayName: 'I' });
  const batch = n => Object.fromEntries(Array.from({ length: n }, (_, i) => [`g${n}-${i}`, { t: i }]));
  assert.equal((await c2.req('POST', '/api/office/import', { state: { feed: batch(150) } })).status, 200);
  assert.equal((await c2.req('POST', '/api/office/import', { state: { feed: batch(60) } })).status, 413, '150 + 60 is over the 200 cap');
});
await t('review fixes: a link of the wrong kind is not used up; password change voids reset links', async () => {
  const c = client(); await c.req('POST', '/api/signup', { handle: 'kinds', email: 'kinds@example.com', password: PW, displayName: 'K' });
  await new Promise(r => setTimeout(r, 300));
  const vtok = app.mailer.sent.filter(m => m.to === 'kinds@example.com' && /verify#t=/.test(m.link)).at(-1).link.split('#t=')[1];
  assert.equal((await client().req('POST', '/api/password/reset', { token: vtok, password: 'green window seven owls' })).j.code, 'bad_token');
  assert.equal((await client().req('POST', '/api/email/verify', { token: vtok })).status, 200, 'the verify link still works');
  await client().req('POST', '/api/password/forgot', { email: 'kinds@example.com' }); await new Promise(r => setTimeout(r, 300));
  const rtok = app.mailer.sent.filter(m => m.to === 'kinds@example.com' && /reset#t=/.test(m.link)).at(-1).link.split('#t=')[1];
  assert.equal((await c.req('POST', '/api/me/password', { current: PW, next: 'silver lantern eight geese' })).status, 200);
  assert.equal((await client().req('POST', '/api/password/reset', { token: rtok, password: 'green window seven owls' })).j.code, 'bad_token');
});
await t('review fixes: bad escapes give 404, unknown agents give a 404 page, mail never carries the display name', async () => {
  assert.equal((await client().req('GET', '/api/profile/%E0%A4%A')).status, 404);
  assert.equal((await client().req('GET', '/id/pena/agents/nobody', undefined, { accept: 'text/html' })).status, 404);
  assert.ok(app.mailer.sent.every(m => !m.text.includes('Mr. Pena') && m.text.startsWith('Hello,')));
});
await t('spend guard: no request left this computer', () => assert.equal(outside, 0));

// ---- report -----------------------------------------------------------------------
console.log(results.join('\n'));
if (REAL) { const { TableClient } = await import('@azure/data-tables'); for (const n of ['ids', 'sessions', 'tokens', 'office']) await TableClient.fromConnectionString(process.env.TABLES_CONNECTION_STRING, PREFIX + n).deleteTable().catch(() => {}); }
console.log(`\n${REAL ? 'Real Azure' : TABLE ? 'Azurite' : 'memory'} store: ${pass} passed, ${failN} failed; requests outside this computer: ${outside}`);
server.close(); standin.close(); if (azurite) azurite.kill();
process.exit(failN ? 1 : 0);
