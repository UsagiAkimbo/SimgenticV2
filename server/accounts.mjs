// Simgentic 0.5: account rules. Handles, emails, passwords, ids and tokens.
// Sources for the numbers are in docs/accounts-research.md (NIST SP 800-63B-4,
// OWASP Password Storage Cheat Sheet).

import crypto from 'node:crypto';
import { promisify } from 'node:util';
import { COMMON_PASSWORDS } from './common-passwords.mjs';

const scryptAsync = promisify(crypto.scrypt);

// ---- handles -----------------------------------------------------------------
export const RESERVED = new Set(`about access account accounts admin administrator agent agents ai anthropic api app apps assets auth billing blog claude contact css dashboard dev docs email forgot help home id ids img index js login logout mail me new null office official play privacy profile profiles relay reset root security settings signin signout signup site sim simgentic staff static status support system team terms test undefined user users verify vendor webid www`.split(/\s+/));
const HANDLE_RE = /^(?=.{3,24}$)[a-z0-9]+(?:-[a-z0-9]+)*$/;

/** Returns { handle } or { error, code } */
export function checkHandle(raw) {
  const handle = String(raw ?? '').normalize('NFKC').trim().toLowerCase();
  if (!handle) return { error: 'Pick a handle.', code: 'invalid' };
  if (handle.length < 3) return { error: 'A handle needs at least 3 characters.', code: 'invalid' };
  if (handle.length > 24) return { error: 'A handle can have at most 24 characters.', code: 'invalid' };
  if (!HANDLE_RE.test(handle)) return { error: 'Use letters a to z, numbers and single hyphens, with no hyphen at the start or end.', code: 'invalid' };
  if (RESERVED.has(handle)) return { error: 'That handle is reserved. Try another.', code: 'reserved' };
  return { handle };
}

// ---- emails ----------------------------------------------------------------------
export function checkEmail(raw) {
  const email = String(raw ?? '').normalize('NFKC').trim().toLowerCase();
  if (!email || email.length > 254 || /[\s\u0000-\u001f\u007f<>]/.test(email) || !/^[^@]+@[^@]+\.[a-z0-9-]{2,}$/.test(email) || email.split('@')[0].length > 64)
    return { error: 'Enter a full email address, like name@example.com.', code: 'invalid' };
  return { email };
}
export const emailHash = (email, pepper = '') => crypto.createHash('sha256').update(pepper + '\u0000' + email).digest('hex');

// ---- names and bios --------------------------------------------------------------
export const clean = (s, keepNewlines) => String(s ?? '').normalize('NFC').replace(keepNewlines ? /[\u0000-\u0009\u000b-\u001f\u007f\u202a-\u202e\u2066-\u2069]/g : /[\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069]/g, '').trim();
export function checkDisplayName(raw) {
  const name = clean(raw).replace(/\s+/g, ' ');
  if (!name) return { error: 'Add a display name.', code: 'invalid' };
  if ([...name].length > 60) return { error: 'A display name can have at most 60 characters.', code: 'invalid' };
  return { name };
}
export function checkBio(raw) {
  const bio = clean(raw, true).replace(/\n{3,}/g, '\n\n');
  if ([...bio].length > 280) return { error: 'A bio can have at most 280 characters.', code: 'invalid' };
  return { bio };
}

// ---- passwords -------------------------------------------------------------------
// NIST SP 800-63B-4: at least 15 characters when a password is the only factor,
// no composition rules, check the whole password against a list of common ones.
export const PASSWORD_MIN = 15, PASSWORD_MAX = 256;
export function checkPassword(pw) {
  if (typeof pw !== 'string') return { error: 'Enter a password.', code: 'weak_password' };
  const n = [...pw].length;
  if (n < PASSWORD_MIN) return { error: `Use at least ${PASSWORD_MIN} characters. A few unrelated words make a long password that's easy to remember.`, code: 'weak_password' };
  if (n > PASSWORD_MAX) return { error: `Use at most ${PASSWORD_MAX} characters.`, code: 'weak_password' };
  const low = pw.normalize('NFKC').toLowerCase();
  if (COMMON_PASSWORDS.has(low) || /^(.)\1+$/.test(low) || /^(?:0123456789|1234567890|abcdefghij|qwertyuiop)/.test(low.replace(/(.+?)\1+$/, '$1')))
    return { error: 'That password is too common. Pick something only you would think of.', code: 'weak_password' };
  return { ok: true };
}

// OWASP minimum for scrypt: N=2^15 (cost 15), r=8, p=3. Node's default maxmem
// (32 MiB) is too small for N=2^15, r=8, so it is raised.
export const SCRYPT = { cost: 15, r: 8, p: 3, keylen: 64 };
const maxmem = (N, r) => 128 * N * r * 2 + 1024 * 1024;

export async function hashPassword(pw, params = SCRYPT) {
  const salt = crypto.randomBytes(16);
  const N = 2 ** params.cost;
  const key = await scryptAsync(pw.normalize('NFKC'), salt, params.keylen, { N, r: params.r, p: params.p, maxmem: maxmem(N, params.r) });
  return `scrypt$${params.cost}$${params.r}$${params.p}$${salt.toString('base64url')}$${key.toString('base64url')}`;
}
export async function verifyPassword(pw, stored) {
  const parts = String(stored || '').split('$');
  if (parts.length !== 6 || parts[0] !== 'scrypt') return false;
  const [, c, r, p, s, k] = parts;
  const cost = +c, rr = +r, pp = +p;
  if (!(cost >= 10 && cost <= 20 && rr >= 1 && rr <= 32 && pp >= 1 && pp <= 16)) return false;
  const want = Buffer.from(k, 'base64url');
  const N = 2 ** cost;
  const got = await scryptAsync(String(pw).normalize('NFKC'), Buffer.from(s, 'base64url'), want.length, { N, r: rr, p: pp, maxmem: maxmem(N, rr) });
  return got.length === want.length && crypto.timingSafeEqual(got, want);
}
/** Is this hash weaker than today's setting? (re-hash on next sign-in) */
export function needsRehash(stored, params = SCRYPT) {
  const [, c, r, p] = String(stored || '').split('$');
  return +c < params.cost || +r < params.r || +p < params.p;
}
// A fixed hash to compare against when the login doesn't exist, so a wrong
// login takes as long as a wrong password.
let dummy = null;
export async function dummyVerify(pw) { dummy ??= await hashPassword('simgentic-no-such-account-placeholder'); await verifyPassword(pw, dummy); return false; }

// ---- ids and tokens --------------------------------------------------------------
const B32 = 'abcdefghijklmnopqrstuvwxyz234567';
export function newId(prefix = 'a_', bytes = 16) {
  const buf = crypto.randomBytes(bytes);
  let bits = 0, val = 0, out = '';
  for (const b of buf) { val = (val << 8) | b; bits += 8; while (bits >= 5) { out += B32[(val >>> (bits - 5)) & 31]; bits -= 5; } }
  if (bits > 0) out += B32[(val << (5 - bits)) & 31];
  return prefix + out;
}
export const newSecret = (bytes = 32) => crypto.randomBytes(bytes).toString('base64url');
export const sha256 = s => crypto.createHash('sha256').update(String(s)).digest('hex');
export function safeEqual(a, b) {
  const x = Buffer.from(String(a)), y = Buffer.from(String(b));
  return x.length === y.length && crypto.timingSafeEqual(x, y);
}

/** What the browser gets about its own account (no hash, nothing internal). */
export function publicAccount(a, cfg) {
  return {
    id: a.id, handle: a.handle, displayName: a.displayName, email: a.email, emailVerified: !!a.emailVerified,
    bio: a.bio || '', showTeam: !!a.showTeam, webId: webIdFor(a.handle, cfg), createdAt: a.createdAt,
    relay: cfg.relayAccounts.has(a.id),
  };
}
export const profileUrl = (handle, cfg) => `${cfg.origin}/id/${handle}`;
export const webIdFor = (handle, cfg) => `${profileUrl(handle, cfg)}#me`;
