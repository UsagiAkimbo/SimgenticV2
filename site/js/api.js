// Simgentic 0.5 public pages: the one shared helper module.
// api() talks JSON to the account server on the same origin. The session lives in
// an HttpOnly cookie the browser handles, so nothing here stores a password,
// token or session anywhere.

export const $ = (sel, root = document) => root.querySelector(sel);
export const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));

const CHANGES = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);

/** Send a JSON request. Returns parsed JSON, or throws an Error carrying
 *  .code, .field, .status and .retryAfter (seconds) from the server. */
export async function api(method, path, body, opts = {}) {
  method = method.toUpperCase();
  const headers = { Accept: 'application/json' };
  if (CHANGES.has(method)) headers['X-Simgentic'] = '1';
  const init = { method, headers, credentials: 'same-origin', cache: 'no-store' };
  if (body !== undefined) {
    headers['Content-Type'] = 'application/json';
    init.body = JSON.stringify(body);
  }
  if (opts.signal) init.signal = opts.signal;
  let res;
  try {
    res = await fetch(path, init);
  } catch (e) {
    if (e && e.name === 'AbortError') throw e;
    const err = new Error("We couldn't reach Simgentic. Check your connection and try again.");
    err.code = 'network'; err.status = 0;
    throw err;
  }
  let data = null;
  const text = await res.text();
  if (text) { try { data = JSON.parse(text); } catch { data = null; } }
  if (!res.ok) {
    const err = new Error((data && data.error) || 'Something went wrong on our side. Please try again.');
    err.status = res.status;
    err.code = (data && data.code) || (res.status === 429 ? 'rate_limited' : 'http_' + res.status);
    if (data && data.field) err.field = data.field;
    const ra = parseInt(res.headers.get('Retry-After') || '', 10);
    if (Number.isFinite(ra) && ra >= 0) err.retryAfter = ra;
    err.data = data;
    throw err;
  }
  return data || {};
}

/** "about 3 minutes" from a number of seconds (at least one minute). */
export function minutesText(seconds) {
  const n = Math.max(1, Math.ceil((Number(seconds) || 60) / 60));
  return n === 1 ? 'about a minute' : `about ${n} minutes`;
}

/** The sentence to show a person for an error. */
export function messageFor(err) {
  if (!err) return '';
  if (err.code === 'locked') {
    return `Too many wrong passwords for this account, so its sign-in is paused. Try again in ${minutesText(err.retryAfter || 900)}.`;
  }
  if (err.status === 429 || err.code === 'rate_limited') {
    return `That's a lot of tries in a short time. Please wait ${minutesText(err.retryAfter)} and try again.`;
  }
  if (err.code === 'email_off') {
    return "The email sender isn't set up yet, so no email went out. The site owner can find the link in the server log.";
  }
  return err.message || 'Something went wrong. Please try again.';
}

/** Is the person signed in? Returns the Account, or null when signed out. */
export async function getMe() {
  try {
    const r = await api('GET', '/api/me');
    return r.account || null;
  } catch (err) {
    if (err.status === 401) return null;
    throw err;
  }
}

/* ---------- form helpers ---------- */

function slotFor(form, name) {
  return form.querySelector(`[data-err-for="${name}"]`);
}

/** Put a message next to one field and mark the field invalid. */
export function fieldError(form, name, msg) {
  const input = form.elements.namedItem(name);
  const slot = slotFor(form, name);
  if (input && input.setAttribute) input.setAttribute('aria-invalid', msg ? 'true' : 'false');
  if (slot) slot.textContent = msg || '';
  return input;
}

/** Show a form-level message. kind: 'bad', 'good' or '' (plain). */
export function status(form, msg, kind = '') {
  const el = form.querySelector('[data-status]') || form;
  if (el === form) return;
  el.className = 'status' + (kind ? ' ' + kind : '');
  el.setAttribute('aria-live', kind === 'bad' ? 'assertive' : 'polite');
  // Empty first so the same message is announced again on a second try.
  el.textContent = '';
  setTimeout(() => { el.textContent = msg || ''; }, 40);
}

/** Clear all field and form messages. */
export function clearErrors(form) {
  for (const el of form.querySelectorAll('[aria-invalid="true"]')) el.setAttribute('aria-invalid', 'false');
  for (const el of form.querySelectorAll('[data-err-for]')) el.textContent = '';
  const st = form.querySelector('[data-status]');
  if (st) { st.textContent = ''; st.className = 'status'; }
}

/** Show a server error next to the field it names (alias maps API field
 *  names to this form's input names), or at the form level. */
export function showError(form, err, alias = {}) {
  const msg = messageFor(err);
  const name = err && err.field ? (alias[err.field] || err.field) : '';
  const input = name ? form.elements.namedItem(name) : null;
  if (input && slotFor(form, name)) {
    fieldError(form, name, msg);
    if (input.focus) input.focus();
  } else {
    status(form, msg, 'bad');
  }
}

/** Disable a button while a request runs and give it a busy label. */
export function busy(button, on, label) {
  if (!button) return;
  if (on) {
    button.dataset.label = button.textContent;
    if (label) button.textContent = label;
    button.disabled = true;
    button.setAttribute('aria-busy', 'true');
  } else {
    if (button.dataset.label) button.textContent = button.dataset.label;
    button.disabled = false;
    button.removeAttribute('aria-busy');
  }
}

/** Wire every [data-toggle-pw] button to show or hide the password field it controls. */
export function wirePasswordToggles(root = document) {
  for (const btn of root.querySelectorAll('[data-toggle-pw]')) {
    const ids = (btn.getAttribute('aria-controls') || '').split(/\s+/).filter(Boolean);
    btn.addEventListener('click', () => {
      const show = btn.getAttribute('aria-pressed') !== 'true';
      btn.setAttribute('aria-pressed', String(show));
      btn.textContent = show ? 'Hide' : 'Show';
      for (const id of ids) {
        const input = document.getElementById(id);
        if (input) input.type = show ? 'text' : 'password';
      }
    });
  }
  // Hide passwords again before the form is sent, so the browser saves them as passwords.
  for (const form of root.querySelectorAll('form')) {
    form.addEventListener('submit', () => {
      for (const btn of form.querySelectorAll('[data-toggle-pw][aria-pressed="true"]')) btn.click();
    }, true);
  }
}

/** Read a one-time token from the address fragment (#t=...) and clear it from
 *  the address bar and history at once. The token stays only in memory. */
export function takeHashToken() {
  const hash = location.hash.replace(/^#/, '');
  let token = '';
  if (hash) {
    const params = new URLSearchParams(hash);
    token = params.get('t') || '';
    history.replaceState(null, '', location.pathname + location.search);
  }
  return token.trim();
}

/** A safe place to go after sign-in: a same-site path, never another site. */
export function safeNext(value, fallback = '/play') {
  if (typeof value !== 'string' || !value) return fallback;
  if (value.length > 512) return fallback;
  if (!value.startsWith('/') || value.startsWith('//')) return fallback;
  if (/[\\\u0000-\u001f\u007f]/.test(value)) return fallback;
  try {
    const u = new URL(value, location.origin);
    if (u.origin !== location.origin) return fallback;
    return u.pathname + u.search + u.hash;
  } catch {
    return fallback;
  }
}

/** Copy text to the clipboard; report the result in a live region. */
export async function copyText(text, liveEl) {
  let ok = false;
  try {
    await navigator.clipboard.writeText(text);
    ok = true;
  } catch {
    ok = false;
  }
  if (liveEl) {
    liveEl.textContent = '';
    setTimeout(() => {
      liveEl.textContent = ok ? 'Copied.' : "Couldn't copy here. Select the address and copy it yourself.";
    }, 40);
  }
  return ok;
}

/** Local handle rules (the server checks them too). Returns an error sentence or ''. */
export function handleProblem(h) {
  if (!h) return 'Pick a handle.';
  if (h.length < 3) return 'A handle needs at least 3 characters.';
  if (h.length > 24) return 'A handle can have at most 24 characters.';
  if (!/^[a-z0-9-]+$/.test(h)) return 'Use only lower-case letters a to z, digits and hyphens.';
  if (h.startsWith('-') || h.endsWith('-')) return "A handle can't start or end with a hyphen.";
  if (h.includes('--')) return 'Use single hyphens only, not two in a row.';
  return '';
}

/** Local password rule (the server also refuses very common passwords). */
export function passwordProblem(pw) {
  if (!pw) return 'Enter a password.';
  if (pw.length < 15) return `Use at least 15 characters (you have ${pw.length}).`;
  if (pw.length > 256) return 'Use at most 256 characters.';
  return '';
}

export function looksLikeEmail(v) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v);
}

/** A friendly date like "December 28, 2026". */
export function niceDate(iso) {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleDateString(undefined, { year: 'numeric', month: 'long', day: 'numeric' });
}
