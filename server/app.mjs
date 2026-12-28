// Simgentic 0.5: the public server. Serves the game and the public pages, and
// runs accounts, sessions, WebID profiles, the saved office and the relay.
// Node built-ins only, apart from the store and mail packages.

import http from 'node:http';
import fs from 'node:fs/promises';
import path from 'node:path';
import zlib from 'node:zlib';
import { COLLECTIONS } from '../js/data.js';
import * as A from './accounts.mjs';
import { createLimiter, LIMITS } from './limits.mjs';
import { createMailer, verifyMail, resetMail } from './mail.mjs';
import { personTurtle, personJsonLd, agentTurtle, agentJsonLd, teamOf, pickFormat, AGENT_ID_RE } from './webid.mjs';
import { relayAsk, readiness as relayReadiness, scrubDeep } from './relay-server.mjs';

const DAY = 86_400_000;
const DOC_ID_RE = /^[A-Za-z0-9][A-Za-z0-9_.:-]{0,127}$/;
const ACCOUNT_ID_RE = /^a_[a-z2-7]{26}$/;
const COLL = new Set(COLLECTIONS);
const DOC_MAX_CHARS = 400_000;
const fail = (status, error, code, extra = {}) => Object.assign(new Error(error), { status, code, expose: true, ...extra });

const TYPES = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.json': 'application/json; charset=utf-8', '.md': 'text/markdown; charset=utf-8',
  '.txt': 'text/plain; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.webp': 'image/webp',
  '.ico': 'image/x-icon', '.woff2': 'font/woff2', '.glb': 'model/gltf-binary', '.mp3': 'audio/mpeg', '.ogg': 'audio/ogg', '.wav': 'audio/wav',
};
const COMPRESSIBLE = /^(text\/|application\/json|image\/svg)/;

const PAGES = {
  '/': 'site/index.html', '/signup': 'site/signup.html', '/signin': 'site/signin.html', '/account': 'site/account.html',
  '/forgot': 'site/forgot.html', '/reset': 'site/reset.html', '/verify': 'site/verify.html', '/play': 'index.html',
};
const STATIC_PREFIXES = ['/js/', '/css/', '/vendor/', '/docs/', '/site/'];

/**
 * cfg: { origin, root, trustProxy ('azure'|'none'), relayAccounts: Set, env, mailMode, mailFrom, mailPerHour,
 *        officeMaxDocs, officeMaxChars, sessionDays,
 *        acsConnectionString, mailLog, emailPepper, scrypt? }
 */
export function createApp({ cfg, store, now = () => Date.now(), log = console }) {
  const https = cfg.origin.startsWith('https://');
  const cookieName = https ? '__Host-sg_session' : 'sg_session';
  const limiter = createLimiter(now);
  const mailer = createMailer(cfg, log);
  const fileCache = new Map();
  const officeIdx = new Map();    // accountId -> { sizes: Map('coll|id' -> chars), total } (newest 500 accounts)
  const teamCache = new Map();    // accountId -> { at, team }
  const inflight = new Map();     // one load at a time per key
  const once = (key, fn) => { if (!inflight.has(key)) inflight.set(key, fn().finally(() => inflight.delete(key))); return inflight.get(key); };
  const NO_ACCOUNT = 'a_' + 'a'.repeat(26);

  const CSP = [
    "default-src 'self'", "script-src 'self'", "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
    "font-src 'self' https://fonts.gstatic.com", "img-src 'self' data: blob:", "media-src 'self' data: blob:",
    "connect-src 'self' https://api.anthropic.com", "worker-src 'self' blob:", "object-src 'none'", "base-uri 'none'",
    "form-action 'self'", "frame-ancestors 'self'",
  ].join('; ');

  // ---- helpers ---------------------------------------------------------------------
  function baseHeaders(res) {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'same-origin');
    res.setHeader('X-Frame-Options', 'SAMEORIGIN');
    res.setHeader('Cross-Origin-Opener-Policy', 'same-origin');
    res.setHeader('Permissions-Policy', 'camera=(), geolocation=(), payment=(), microphone=(self)');
    if (https) res.setHeader('Strict-Transport-Security', 'max-age=31536000');
  }
  function json(res, status, obj, extra = {}) {
    const body = JSON.stringify(obj);
    res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', ...extra });
    res.end(body);
  }
  function clientIp(req) {
    if (cfg.trustProxy === 'azure') {
      const v = String(req.headers['client-ip'] || '').trim();
      if (v) return v.replace(/^\[([^\]]+)\](?::\d+)?$/, '$1').replace(/^(\d+\.\d+\.\d+\.\d+):\d+$/, '$1');
    }
    return req.socket.remoteAddress || 'unknown';
  }
  function limit(key, [n, ms], code = 'rate_limited') {
    const r = limiter.hit(key, n, ms);
    if (!r.ok) throw fail(429, `Too many tries. Please wait about ${Math.ceil(r.retryAfter / 60)} minute${r.retryAfter > 60 ? 's' : ''}.`, code, { retryAfter: r.retryAfter });
  }
  async function readBody(req, max = 1_000_000) {
    const type = String(req.headers['content-type'] || '');
    if (!/^application\/json\b/i.test(type)) throw fail(415, 'Send JSON.', 'bad_request');
    return new Promise((ok, bad) => {
      let n = 0; const parts = [];
      req.on('data', c => { n += c.length; if (n > max) { bad(fail(413, 'That request is too large.', 'too_large')); req.resume(); } else parts.push(c); });
      req.on('end', () => { if (n > max) return; try { const v = JSON.parse(Buffer.concat(parts).toString('utf8') || '{}'); if (!v || typeof v !== 'object' || Array.isArray(v)) throw 0; ok(v); } catch { bad(fail(400, 'That request isn’t valid JSON.', 'bad_request')); } });
      req.on('error', bad);
    });
  }
  function cookieHeader(value, maxAgeSec) {
    return `${cookieName}=${value}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAgeSec}${https ? '; Secure' : ''}`;
  }
  function readCookie(req) {
    for (const part of String(req.headers.cookie || '').split(';')) {
      const i = part.indexOf('='); if (i < 0) continue;
      if (part.slice(0, i).trim() === cookieName) return part.slice(i + 1).trim();
    }
    return '';
  }
  async function startSession(res, accountId, req) {
    const secret = A.newSecret(32);
    const t = now();
    await store.putSession(accountId, A.sha256(secret), { created: new Date(t).toISOString(), expires: t + cfg.sessionDays * DAY, ua: String(req.headers['user-agent'] || '').slice(0, 120) });
    res.setHeader('Set-Cookie', cookieHeader(`${accountId}.${secret}`, cfg.sessionDays * 86400));
    return A.sha256(secret);
  }
  /** -> { account, accountId, sessionHash } or null */
  async function currentSession(req, res) {
    const raw = readCookie(req); if (!raw) return null;
    const dot = raw.indexOf('.');
    const accountId = raw.slice(0, dot), secret = raw.slice(dot + 1);
    if (dot < 0 || !ACCOUNT_ID_RE.test(accountId) || !/^[A-Za-z0-9_-]{43}$/.test(secret)) { res.setHeader('Set-Cookie', cookieHeader('', 0)); return null; }
    const hash = A.sha256(secret);
    const s = await store.getSession(accountId, hash);
    const t = now();
    if (!s || !(+s.expires > t)) { if (s) await store.deleteSession(accountId, hash); res.setHeader('Set-Cookie', cookieHeader('', 0)); return null; }
    const account = await store.getAccount(accountId);
    if (!account) { await store.deleteSession(accountId, hash); res.setHeader('Set-Cookie', cookieHeader('', 0)); return null; }
    // Renew once a day of use, so an active person stays signed in.
    if (+s.expires - t < (cfg.sessionDays - 1) * DAY) {
      await store.putSession(accountId, hash, { ...s, expires: t + cfg.sessionDays * DAY });
      res.setHeader('Set-Cookie', cookieHeader(raw, cfg.sessionDays * 86400));
    }
    return { account, accountId, sessionHash: hash };
  }
  async function needSession(req, res) {
    const s = await currentSession(req, res);
    if (!s) throw fail(401, 'Please sign in.', 'signed_out');
    return s;
  }
  function sameSiteWrite(req) {
    if (req.headers['x-simgentic'] !== '1') throw fail(403, 'This request is missing the Simgentic header.', 'forbidden');
    const o = req.headers.origin;
    if (o && o !== cfg.origin) throw fail(403, 'Requests must come from this site.', 'forbidden');
    const sfs = req.headers['sec-fetch-site'];
    if (sfs && sfs !== 'same-origin' && sfs !== 'none') throw fail(403, 'Requests must come from this site.', 'forbidden');
  }
  const pub = a => A.publicAccount(a, cfg);

  async function sendLink(kind, account, email) {
    if (!limiter.hit('mail:global', cfg.mailPerHour, 3_600_000).ok) throw fail(429, 'Simgentic has sent a lot of email this hour. Please try again later.', 'rate_limited', { retryAfter: 900 });
    const token = A.newSecret(32);
    const ttl = kind === 'verify' ? DAY : 3_600_000;
    await store.putToken(A.sha256(token), { kind, accountId: account.id, email, expires: now() + ttl });
    const link = `${cfg.origin}/${kind === 'verify' ? 'verify' : 'reset'}#t=${token}`;
    const mail = kind === 'verify' ? verifyMail(cfg, email, link, account.displayName) : resetMail(cfg, email, link, account.displayName);
    await mailer.send(mail);
  }
  async function takeLink(token, kind) {
    if (typeof token !== 'string' || !/^[A-Za-z0-9_-]{43}$/.test(token)) throw fail(400, 'That link isn’t valid. Ask for a new one.', 'bad_token');
    const row = await store.takeToken(A.sha256(token), kind);
    if (!row || row.kind !== kind || !(+row.expires > now())) throw fail(400, 'That link has expired or was already used. Ask for a new one.', 'bad_token');
    const account = await store.getAccount(row.accountId);
    if (!account || account.email !== row.email) throw fail(400, 'That link is no longer valid. Ask for a new one.', 'bad_token');
    return account;
  }

  async function indexFor(accountId) {
    const have = officeIdx.get(accountId);
    if (have) { officeIdx.delete(accountId); officeIdx.set(accountId, have); return have; }
    return once('idx:' + accountId, async () => {
      const sizes = new Map(); let total = 0;
      for (const r of await store.officeIndex(accountId)) { sizes.set(r.key, r.len); total += r.len; }
      const idx = { sizes, total };
      if (officeIdx.size >= 500) officeIdx.delete(officeIdx.keys().next().value);
      officeIdx.set(accountId, idx);
      return idx;
    });
  }
  function idxSet(idx, key, len) { idx.total += len - (idx.sizes.get(key) || 0); idx.sizes.set(key, len); }
  function idxDel(idx, key) { idx.total -= idx.sizes.get(key) || 0; idx.sizes.delete(key); }
  function checkDoc(coll, id, doc) {
    if (!COLL.has(coll)) throw fail(400, 'Unknown collection.', 'invalid');
    if (!DOC_ID_RE.test(id)) throw fail(400, 'That document id isn’t allowed.', 'invalid');
    if (!doc || typeof doc !== 'object' || Array.isArray(doc)) throw fail(400, 'A document must be an object.', 'invalid');
    // Nothing that looks like a key is ever stored (as in 0.4's page).
    const clean = scrubDeep(doc);
    const len = JSON.stringify(clean).length;
    if (len > DOC_MAX_CHARS) throw fail(413, 'That document is too large to save.', 'too_large');
    return { doc: clean, len };
  }
  async function teamFor(account) {
    if (!account.showTeam) return null;
    const c = teamCache.get(account.id);
    if (c && now() - c.at < 60_000) return c.team;
    return once('team:' + account.id, async () => {
      const team = teamOf(await store.officeAgents(account.id));
      if (teamCache.size > 2000) teamCache.delete(teamCache.keys().next().value);
      teamCache.set(account.id, { at: now(), team });
      return team;
    });
  }
  async function liveAccountByHandle(raw) {
    const h = A.checkHandle(raw); if (!h.handle) return null;
    const owner = await store.handleOwner(h.handle);
    if (!owner || owner.retired) return null;
    return store.getAccount(owner.accountId);
  }

  // ---- static files ----------------------------------------------------------------------
  async function serveFile(req, res, rel, { status = 200, html = false } = {}) {
    const root = path.resolve(cfg.root);
    const file = path.resolve(root, rel);
    if (!file.startsWith(root + path.sep)) return notFound(res);
    let st; try { st = await fs.stat(file); } catch { return notFound(res); }
    if (!st.isFile()) return notFound(res);
    const ext = path.extname(file).toLowerCase();
    const type = TYPES[ext]; if (!type) return notFound(res);
    const key = file;
    let c = fileCache.get(key);
    if (!c || c.mtime !== st.mtimeMs || c.size !== st.size) {
      const raw = await fs.readFile(file);
      c = { mtime: st.mtimeMs, size: st.size, raw, etag: `"${st.size.toString(36)}-${Math.floor(st.mtimeMs).toString(36)}"`, br: null, gz: null };
      fileCache.set(key, c);
    }
    const headers = { 'content-type': type, etag: c.etag, 'cache-control': ext === '.html' ? 'no-cache' : 'public, max-age=300' };
    if (ext === '.html' || html) headers['content-security-policy'] = CSP;
    if (req.headers['if-none-match'] === c.etag && status === 200) { res.writeHead(304, headers); return res.end(); }
    let body = c.raw;
    if (COMPRESSIBLE.test(type) && c.raw.length > 1024) {
      headers.vary = 'Accept-Encoding';
      const ae = String(req.headers['accept-encoding'] || '');
      if (/\bbr\b/.test(ae)) { c.br ??= zlib.brotliCompressSync(c.raw, { params: { [zlib.constants.BROTLI_PARAM_QUALITY]: 9 } }); body = c.br; headers['content-encoding'] = 'br'; }
      else if (/\bgzip\b/.test(ae)) { c.gz ??= zlib.gzipSync(c.raw, { level: 9 }); body = c.gz; headers['content-encoding'] = 'gzip'; }
    }
    headers['content-length'] = body.length;
    res.writeHead(status, headers);
    res.end(req.method === 'HEAD' ? undefined : body);
  }
  function notFound(res) {
    if (res.headersSent) return;
    res.writeHead(404, { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'no-store' });
    res.end('Not found.');
  }

  // ---- routes ----------------------------------------------------------------------------
  async function api(req, res, url, ip) {
    const p = url.pathname, m = req.method;
    if (m !== 'GET' && m !== 'HEAD') sameSiteWrite(req);
    // Office writes have their own per-account limit, so people behind one address don't share it.
    if (!(p.startsWith('/api/office/') && (m === 'PUT' || m === 'DELETE'))) limit('api:' + ip, LIMITS.apiIp);

    if (p === '/api/handle' && m === 'GET') {
      limit('handle:' + ip, LIMITS.handleIp);
      const h = A.checkHandle(url.searchParams.get('h'));
      if (!h.handle) return json(res, 200, { handle: String(url.searchParams.get('h') || ''), available: false, error: h.error, code: h.code });
      const owner = await store.handleOwner(h.handle);
      return json(res, 200, owner ? { handle: h.handle, available: false, error: 'That handle is taken.', code: 'taken' } : { handle: h.handle, available: true });
    }

    if (p === '/api/signup' && m === 'POST') {
      limit('signup:' + ip, LIMITS.signupIp);
      const b = await readBody(req, 20_000);
      const h = A.checkHandle(b.handle); if (!h.handle) throw fail(400, h.error, h.code === 'reserved' ? 'invalid' : h.code, { field: 'handle' });
      const e = A.checkEmail(b.email); if (!e.email) throw fail(400, e.error, 'invalid', { field: 'email' });
      const d = A.checkDisplayName(b.displayName ?? h.handle); if (!d.name) throw fail(400, d.error, 'invalid', { field: 'displayName' });
      const pw = A.checkPassword(b.password); if (!pw.ok) throw fail(400, pw.error, pw.code, { field: 'password' });
      const low = b.password.normalize('NFKC').toLowerCase();
      if (low === h.handle || low === e.email || low === e.email.split('@')[0]) throw fail(400, 'Your password can’t be your handle or email.', 'weak_password', { field: 'password' });
      const account = {
        id: A.newId('a_'), handle: h.handle, email: e.email, emailVerified: false, passHash: await A.hashPassword(b.password, cfg.scrypt),
        displayName: d.name, bio: '', showTeam: false, createdAt: new Date(now()).toISOString(),
      };
      try { await store.createIdentity({ handle: h.handle, emailHash: A.emailHash(e.email, cfg.emailPepper), account }); }
      catch (err) {
        if (err.code === 'taken') throw fail(409, 'That handle is taken. Try another.', 'taken', { field: 'handle' });
        if (err.code === 'email_taken') throw fail(409, 'That email already has an account. Try signing in, or reset your password.', 'email_taken', { field: 'email' });
        throw err;
      }
      await startSession(res, account.id, req);
      sendLink('verify', account, account.email).catch(err => log.warn?.('verify mail failed:', err.message));
      return json(res, 201, { account: pub(account) });
    }

    if (p === '/api/signin' && m === 'POST') {
      limit('signin:' + ip, LIMITS.signinIp);
      const b = await readBody(req, 20_000);
      const login = String(b.login ?? '').normalize('NFKC').trim().toLowerCase().slice(0, 254);
      const password = typeof b.password === 'string' ? b.password.slice(0, A.PASSWORD_MAX * 4) : '';
      if (!login || !password) throw fail(400, 'Enter your handle or email and your password.', 'invalid');
      let accountId = null;
      if (login.includes('@')) { const e = A.checkEmail(login); if (e.email) accountId = await store.emailOwner(A.emailHash(e.email, cfg.emailPepper)); }
      else { const h = A.checkHandle(login); if (h.handle) { const o = await store.handleOwner(h.handle); if (o && !o.retired) accountId = o.accountId; } }
      const failKey = 'fail:' + (accountId || login);
      const lock = limiter.peek(failKey, ...LIMITS.signinFail);
      if (!lock.ok) throw fail(429, `Too many wrong passwords. Please wait about ${Math.ceil(lock.retryAfter / 60)} minutes, or reset your password.`, 'locked', { retryAfter: lock.retryAfter });
      // An unknown login costs the same reads and the same hash as a real one.
      const account = await store.getAccount(accountId || NO_ACCOUNT);
      const ok = account ? await A.verifyPassword(password, account.passHash) : await A.dummyVerify(password);
      if (!ok) { limiter.hit(failKey, ...LIMITS.signinFail); throw fail(401, 'That handle or email and password don’t match.', 'wrong_login'); }
      limiter.clear(failKey);
      if (A.needsRehash(account.passHash, cfg.scrypt)) await store.updateAccount(account.id, { passHash: await A.hashPassword(password, cfg.scrypt) });
      await startSession(res, account.id, req);
      return json(res, 200, { account: pub(account) });
    }

    if (p === '/api/signout' && m === 'POST') {
      const s = await currentSession(req, res);
      if (s) await store.deleteSession(s.accountId, s.sessionHash);
      res.setHeader('Set-Cookie', cookieHeader('', 0));
      return json(res, 200, { ok: true });
    }

    if (p === '/api/me' && m === 'GET') { const s = await needSession(req, res); return json(res, 200, { account: pub(s.account) }); }

    if (p === '/api/me' && m === 'PATCH') {
      const s = await needSession(req, res);
      const b = await readBody(req, 20_000), f = {};
      if ('displayName' in b) { const d = A.checkDisplayName(b.displayName); if (!d.name) throw fail(400, d.error, 'invalid', { field: 'displayName' }); f.displayName = d.name; }
      if ('bio' in b) { const x = A.checkBio(b.bio); if (x.error) throw fail(400, x.error, 'invalid', { field: 'bio' }); f.bio = x.bio; }
      if ('showTeam' in b) { if (typeof b.showTeam !== 'boolean') throw fail(400, 'Show my team must be on or off.', 'invalid', { field: 'showTeam' }); f.showTeam = b.showTeam; }
      const next = await store.updateAccount(s.accountId, f);
      teamCache.delete(s.accountId);
      return json(res, 200, { account: pub(next) });
    }

    if (p === '/api/me/password' && m === 'POST') {
      const s = await needSession(req, res);
      limit('pwchange:' + s.accountId, LIMITS.signinFail);
      const b = await readBody(req, 20_000);
      if (typeof b.current !== 'string' || !(await A.verifyPassword(b.current, s.account.passHash))) throw fail(400, 'Your current password isn’t right.', 'wrong_password', { field: 'current' });
      const pw = A.checkPassword(b.next); if (!pw.ok) throw fail(400, pw.error, pw.code, { field: 'next' });
      await store.updateAccount(s.accountId, { passHash: await A.hashPassword(b.next, cfg.scrypt) });
      await store.deleteSessions(s.accountId, s.sessionHash);
      await store.deleteTokens(s.accountId, 'reset');
      return json(res, 200, { ok: true });
    }

    if (p === '/api/me/delete' && m === 'POST') {
      const s = await needSession(req, res);
      limit('pwchange:' + s.accountId, LIMITS.signinFail);
      const b = await readBody(req, 20_000);
      if (typeof b.password !== 'string' || !(await A.verifyPassword(b.password, s.account.passHash))) throw fail(400, 'That password isn’t right.', 'wrong_password', { field: 'password' });
      await store.deleteAccount(s.accountId, A.emailHash(s.account.email, cfg.emailPepper));
      officeIdx.delete(s.accountId); teamCache.delete(s.accountId);
      res.setHeader('Set-Cookie', cookieHeader('', 0));
      return json(res, 200, { ok: true });
    }

    if (p === '/api/email/verify/send' && m === 'POST') {
      const s = await needSession(req, res);
      if (s.account.emailVerified) return json(res, 200, { ok: true, already: true });
      limit('mail:' + s.accountId, LIMITS.mailAccount); limit('mailip:' + ip, LIMITS.mailIp);
      await sendLink('verify', s.account, s.account.email);
      if (!mailer.on) throw fail(503, 'Simgentic can’t send email yet, so the link went to the server’s log instead.', 'email_off');
      return json(res, 200, { ok: true });
    }
    if (p === '/api/email/verify' && m === 'POST') {
      const b = await readBody(req, 5_000);
      const account = await takeLink(b.token, 'verify');
      await store.updateAccount(account.id, { emailVerified: true });
      return json(res, 200, { ok: true });
    }
    if (p === '/api/password/forgot' && m === 'POST') {
      limit('forgot:' + ip, LIMITS.forgotIp);
      const b = await readBody(req, 5_000);
      const e = A.checkEmail(b.email);
      // Same work and same answer whether or not the email has an account; the email
      // itself goes out after the answer, so its timing reveals nothing.
      const id = e.email ? await store.emailOwner(A.emailHash(e.email, cfg.emailPepper)) : null;
      const account = await store.getAccount(id || NO_ACCOUNT);
      if (account && limiter.hit('mail:' + account.id, ...LIMITS.mailAccount).ok) setImmediate(() => sendLink('reset', account, account.email).catch(err => log.warn?.('reset mail failed:', err.message)));
      return json(res, 200, { ok: true });
    }
    if (p === '/api/password/reset' && m === 'POST') {
      limit('reset:' + ip, LIMITS.forgotIp);
      const b = await readBody(req, 5_000);
      const pw = A.checkPassword(b.password); if (!pw.ok) throw fail(400, pw.error, pw.code, { field: 'password' });
      const account = await takeLink(b.token, 'reset');
      await store.updateAccount(account.id, { passHash: await A.hashPassword(b.password, cfg.scrypt) });
      await store.deleteSessions(account.id, null);
      await store.deleteTokens(account.id, 'reset');
      limiter.clear('fail:' + account.id);
      return json(res, 200, { ok: true });
    }

    // Office
    if (p === '/api/office' && m === 'GET') {
      const s = await needSession(req, res);
      limit('officeget:' + s.accountId, [30, 60_000]);
      const rows = await once('list:' + s.accountId, () => store.officeList(s.accountId));
      const state = Object.fromEntries(COLLECTIONS.map(c => [c, {}]));
      for (const r of rows) if (state[r.coll]) state[r.coll][r.id] = r.doc;
      return json(res, 200, { state });
    }
    const om = /^\/api\/office\/([a-z]+)\/([^/]+)$/.exec(p);
    if (om && (m === 'PUT' || m === 'DELETE')) {
      const s = await needSession(req, res);
      limit('office:' + s.accountId, LIMITS.officeAccount);
      const coll = om[1]; let id; try { id = decodeURIComponent(om[2]); } catch { throw fail(400, 'Bad document id.', 'invalid'); }
      if (!COLL.has(coll) || !DOC_ID_RE.test(id)) throw fail(400, 'Unknown collection or document id.', 'invalid');
      const idx = await indexFor(s.accountId), k = coll + '|' + id;
      if (m === 'DELETE') { await store.officeDelete(s.accountId, coll, id); idxDel(idx, k); if (coll === 'agents') teamCache.delete(s.accountId); return json(res, 200, { ok: true }); }
      const { doc, len } = checkDoc(coll, id, await readBody(req));
      if (!idx.sizes.has(k) && idx.sizes.size >= cfg.officeMaxDocs) throw fail(413, `An office can hold up to ${cfg.officeMaxDocs} documents.`, 'too_large');
      if (idx.total - (idx.sizes.get(k) || 0) + len > cfg.officeMaxChars) throw fail(413, 'This office is full. Delete old documents to make room.', 'too_large');
      await store.officePut(s.accountId, coll, id, doc); idxSet(idx, k, len);
      if (coll === 'agents') teamCache.delete(s.accountId);
      return json(res, 200, { ok: true });
    }
    if (p === '/api/office/import' && m === 'POST') {
      const s = await needSession(req, res);
      limit('import:' + s.accountId, [10, 3_600_000]);
      const b = await readBody(req, 8_000_000);
      const st = b.state; if (!st || typeof st !== 'object') throw fail(400, 'Send the office as { state }.', 'invalid');
      const docs = [];
      for (const [coll, docsIn] of Object.entries(st)) {
        if (!COLL.has(coll) || !docsIn || typeof docsIn !== 'object') continue;
        for (const [id, doc] of Object.entries(docsIn)) docs.push([coll, id, checkDoc(coll, id, doc)]);
      }
      // The caps count what the office will hold afterwards, old and new together.
      const after = new Map(b.replace === true ? [] : (await indexFor(s.accountId)).sizes);
      for (const [coll, id, d] of docs) after.set(coll + '|' + id, d.len);
      let total = 0; for (const v of after.values()) total += v;
      if (after.size > cfg.officeMaxDocs) throw fail(413, `An office can hold up to ${cfg.officeMaxDocs} documents.`, 'too_large');
      if (total > cfg.officeMaxChars) throw fail(413, 'That office is too large to save.', 'too_large');
      if (b.replace === true) await store.officeClear(s.accountId);
      for (const [coll, id, d] of docs) await store.officePut(s.accountId, coll, id, d.doc);
      officeIdx.delete(s.accountId); teamCache.delete(s.accountId);
      return json(res, 200, { ok: true, count: docs.length });
    }

    // Public profile for the HTML page
    const pm = /^\/api\/profile\/([^/]+)$/.exec(p);
    if (pm && m === 'GET') {
      limit('profile:' + ip, LIMITS.profileIp);
      let raw; try { raw = decodeURIComponent(pm[1]); } catch { throw fail(404, 'No one has that handle.', 'not_found'); }
      const a = await liveAccountByHandle(raw);
      if (!a) throw fail(404, 'No one has that handle.', 'not_found');
      const team = await teamFor(a);
      return json(res, 200, { profile: { handle: a.handle, displayName: a.displayName, bio: a.bio || '', webId: A.webIdFor(a.handle, cfg), createdAt: a.createdAt,
        team: team ? team.map(t => ({ id: t.id, name: t.name, role: t.role, webId: `${A.profileUrl(a.handle, cfg)}/agents/${encodeURIComponent(t.id)}#me` })) : null } });
    }
    throw fail(404, 'Not found.', 'not_found');
  }

  async function webid(req, res, url, ip) {
    limit('profile:' + ip, LIMITS.profileIp);
    const mm = /^\/id\/([^/]+)(?:\/agents\/([^/]+))?\/?$/.exec(url.pathname);
    if (!mm) return notFound(res);
    let handleRaw, agentRaw;
    try { handleRaw = decodeURIComponent(mm[1]); agentRaw = mm[2] && decodeURIComponent(mm[2]); } catch { return notFound(res); }
    const fmt = pickFormat(req.headers.accept);
    const a = await liveAccountByHandle(handleRaw);
    res.setHeader('Vary', 'Accept');
    if (fmt === 'html') {
      let found = !!a;
      if (a && agentRaw !== undefined) found = AGENT_ID_RE.test(agentRaw) && !!(await teamFor(a))?.some(t => t.id === agentRaw);
      return serveFile(req, res, 'site/profile.html', { status: found ? 200 : 404, html: true });
    }
    const rdfHeaders = { 'access-control-allow-origin': '*', 'cache-control': 'public, max-age=60', vary: 'Accept' };
    if (!a) { res.writeHead(404, { 'content-type': 'text/plain; charset=utf-8', ...rdfHeaders }); return res.end('No one has that handle.'); }
    const team = await teamFor(a);
    if (agentRaw !== undefined) {
      const ag = AGENT_ID_RE.test(agentRaw) && team?.find(t => t.id === agentRaw);
      if (!ag) { res.writeHead(404, { 'content-type': 'text/plain; charset=utf-8', ...rdfHeaders }); return res.end('No such agent on this profile.'); }
      if (fmt === 'jsonld') return json(res, 200, agentJsonLd(a, ag, cfg), { 'content-type': 'application/ld+json; charset=utf-8', ...rdfHeaders });
      res.writeHead(200, { 'content-type': 'text/turtle; charset=utf-8', ...rdfHeaders }); return res.end(req.method === 'HEAD' ? undefined : agentTurtle(a, ag, cfg));
    }
    if (fmt === 'jsonld') return json(res, 200, personJsonLd(a, team, cfg), { 'content-type': 'application/ld+json; charset=utf-8', ...rdfHeaders });
    res.writeHead(200, { 'content-type': 'text/turtle; charset=utf-8', ...rdfHeaders });
    return res.end(req.method === 'HEAD' ? undefined : personTurtle(a, team, cfg));
  }

  async function relay(req, res, url) {
    if (req.method !== 'GET') sameSiteWrite(req);
    const s = await needSession(req, res);
    if (!cfg.relayAccounts.has(s.accountId)) throw fail(403, 'This account can’t use the server’s platform keys.', 'relay_off');
    if (url.pathname === '/relay/v1/platforms' && req.method === 'GET') return json(res, 200, { platforms: relayReadiness(cfg.env) });
    if (url.pathname === '/relay/v1/ask' && req.method === 'POST') {
      limit('relay:' + s.accountId, LIMITS.relayAccount);
      const r = await relayAsk(await readBody(req, 1_000_000), cfg.env);
      return json(res, r.status, r.body);
    }
    throw fail(404, 'Not found.', 'not_found');
  }

  async function handle(req, res) {
    const t0 = now();
    baseHeaders(res);
    let url;
    try { url = new URL(req.url, cfg.origin); } catch { return notFound(res); }
    const ip = clientIp(req);
    const p = url.pathname;
    try {
      if (p.includes('\0') || p.includes('/..') || p.includes('\\')) return notFound(res);
      if (p.startsWith('/api/')) return await api(req, res, url, ip);
      if (p.startsWith('/relay/')) return await relay(req, res, url);
      if (req.method !== 'GET' && req.method !== 'HEAD') { res.writeHead(405, { allow: 'GET, HEAD' }); return res.end(); }
      if (p === '/healthz') return json(res, 200, { ok: true });
      if (p.startsWith('/id/')) return await webid(req, res, url, ip);
      if (p === '/play/') { res.writeHead(301, { location: '/play' }); return res.end(); }
      if (PAGES[p]) return await serveFile(req, res, PAGES[p]);
      if (STATIC_PREFIXES.some(x => p.startsWith(x))) {
        let rel; try { rel = decodeURIComponent(p.slice(1)); } catch { return notFound(res); }
        if (rel.split('/').some(seg => !seg || seg.startsWith('.'))) return notFound(res);
        if (rel.startsWith('docs/') && !/\.(md|txt)$/.test(rel)) return notFound(res);
        return await serveFile(req, res, rel);
      }
      if (p === '/favicon.ico') { res.writeHead(204); return res.end(); }
      return notFound(res);
    } catch (err) {
      if (err?.expose) {
        const extra = err.retryAfter ? { 'retry-after': String(err.retryAfter) } : {};
        return json(res, err.status, { error: err.message, code: err.code, ...(err.field ? { field: err.field } : {}), ...(err.retryAfter ? { retryAfter: err.retryAfter } : {}) }, extra);
      }
      log.error?.('server error', req.method, p, err?.stack || err);
      if (!res.headersSent) return json(res, 500, { error: 'Something went wrong on our side. Please try again.', code: 'server' });
      res.end();
    } finally {
      if (cfg.accessLog) log.info?.(`${req.method} ${p} ${res.statusCode} ${now() - t0}ms`);
    }
  }

  return { handle, server: () => http.createServer(handle), mailer, limiter };
}

/** Settings from the environment, with safe defaults. */
export function configFromEnv(env = process.env, root) {
  // App Service passes a Key Vault reference through as plain text when it can't read the
  // secret. Starting with that text as a key or pepper would be wrong, so stop instead.
  const unresolved = Object.keys(env).filter(k => /^@Microsoft\.KeyVault\(/i.test(String(env[k] || '')));
  if (unresolved.length) throw new Error(`These settings point to Key Vault secrets the app can't read yet: ${unresolved.join(', ')}. Add the secret (docs/azure-setup.md), then restart the app.`);
  const origin = String(env.PUBLIC_ORIGIN || '').replace(/\/+$/, '');
  if (!/^https?:\/\/[a-z0-9.-]+(?::\d+)?$/i.test(origin)) throw new Error('Set PUBLIC_ORIGIN to the site address, for example https://simgentic.azurewebsites.net (no path).');
  if (origin.startsWith('http://') && !/^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(origin)) throw new Error('PUBLIC_ORIGIN must use https:// unless it is localhost.');
  return {
    origin, root,
    env,
    trustProxy: env.TRUST_PROXY === 'azure' || (env.TRUST_PROXY == null && !!env.WEBSITE_SITE_NAME) ? 'azure' : 'none',
    // Account ids (not handles), so nobody can claim a listed handle first.
    relayAccounts: new Set(String(env.RELAY_ACCOUNTS || '').split(/[\s,]+/).map(s => s.trim()).filter(x => ACCOUNT_ID_RE.test(x))),
    mailMode: env.MAIL_MODE === 'acs' ? 'acs' : 'log',
    mailFrom: env.MAIL_FROM || '',
    acsConnectionString: env.ACS_CONNECTION_STRING || '',
    mailLog: env.MAIL_LOG_LINKS === '1',
    emailPepper: env.EMAIL_PEPPER || '',
    sessionDays: Math.max(1, Math.min(90, +env.SESSION_DAYS || 30)),
    officeMaxDocs: Math.max(100, Math.min(20_000, +env.OFFICE_MAX_DOCS || 5000)),
    officeMaxChars: Math.max(1_000_000, Math.min(100_000_000, +env.OFFICE_MAX_CHARS || 20_000_000)),
    mailPerHour: Math.max(1, Math.min(10_000, +env.MAIL_PER_HOUR || 50)),
    accessLog: env.ACCESS_LOG === '1',
  };
}
