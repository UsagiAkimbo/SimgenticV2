// Sign-up page: live handle check, WebID preview, account creation.
import {
  $, api, getMe, clearErrors, fieldError, showError, status, busy,
  wirePasswordToggles, handleProblem, passwordProblem, looksLikeEmail, messageFor,
} from '/site/js/api.js';

const form = $('#signup');
const handleIn = $('#handle');
const avail = $('#handle-avail');
const preview = $('#webid-preview');
const webidText = $('#webid-text');
const pwIn = $('#password');
const pwCount = $('#pw-count');

wirePasswordToggles();

getMe().then((me) => {
  if (!me) return;
  const p = $('#already');
  p.textContent = '';
  p.append(`You're already signed in as @${me.handle}. `);
  const a = document.createElement('a');
  a.href = '/account'; a.textContent = 'Go to your account';
  p.append(a, '.');
  p.hidden = false;
}).catch(() => {});

/* ---- handle: lower case, local rules, then a debounced server check ---- */
let timer = 0;
let seq = 0;
let lastAvailable = { handle: '', ok: false };

function setAvail(text, kind) {
  avail.className = 'avail' + (kind ? ' ' + kind : '');
  avail.textContent = text;
}

function showPreview(h) {
  if (h && !handleProblem(h)) {
    webidText.textContent = `${location.origin}/id/${h}#me`;
    preview.hidden = false;
  } else {
    preview.hidden = true;
  }
}

handleIn.addEventListener('input', () => {
  const lower = handleIn.value.toLowerCase();
  if (lower !== handleIn.value) {
    const pos = handleIn.selectionStart;
    handleIn.value = lower;
    try { handleIn.setSelectionRange(pos, pos); } catch { /* some inputs refuse */ }
  }
  const h = handleIn.value.trim();
  fieldError(form, 'handle', '');
  clearTimeout(timer);
  seq++;
  lastAvailable = { handle: '', ok: false };
  showPreview(h);
  if (!h) { setAvail('', ''); return; }
  const problem = handleProblem(h);
  if (problem) { setAvail(problem, 'no'); return; }
  setAvail('Checking…', 'wait');
  timer = setTimeout(() => check(h), 350);
});

async function check(h) {
  const mine = ++seq;
  try {
    const r = await api('GET', '/api/handle?h=' + encodeURIComponent(h));
    if (mine !== seq) return;
    if (r.available) {
      lastAvailable = { handle: h, ok: true };
      setAvail(`@${h} is free.`, 'ok');
    } else {
      lastAvailable = { handle: h, ok: false };
      setAvail(r.error || (r.code === 'taken' ? 'Someone already has that handle.' : "That handle can't be used."), 'no');
    }
  } catch (err) {
    if (mine !== seq) return;
    if (err.code === 'taken' || err.code === 'invalid' || err.code === 'reserved') {
      setAvail(messageFor(err), 'no');
    } else {
      setAvail(`Couldn't check right now. ${messageFor(err)}`, 'wait');
    }
  }
}

/* ---- password length, said plainly ---- */
pwIn.addEventListener('input', () => {
  const n = pwIn.value.length;
  fieldError(form, 'password', '');
  pwCount.textContent = n === 0 ? '' : n < 15 ? `${n} of 15 characters so far.` : 'Long enough.';
});

for (const name of ['displayName', 'email']) {
  form.elements.namedItem(name).addEventListener('input', () => fieldError(form, name, ''));
}

/* ---- submit ---- */
form.addEventListener('submit', async (e) => {
  e.preventDefault();
  clearErrors(form);
  const handle = handleIn.value.trim().toLowerCase();
  const displayName = form.elements.displayName.value.trim();
  const email = form.elements.email.value.trim();
  const password = pwIn.value;

  const problems = [];
  const hp = handleProblem(handle);
  if (hp) problems.push(['handle', hp]);
  else if (lastAvailable.handle === handle && !lastAvailable.ok) problems.push(['handle', avail.textContent || 'That handle is taken.']);
  if (!displayName) problems.push(['displayName', 'Enter a display name.']);
  else if (displayName.length > 60) problems.push(['displayName', 'Use at most 60 characters.']);
  if (!email) problems.push(['email', 'Enter your email.']);
  else if (!looksLikeEmail(email)) problems.push(['email', "That doesn't look like an email address."]);
  const pp = passwordProblem(password);
  if (pp) problems.push(['password', pp]);

  if (problems.length) {
    for (const [name, msg] of problems) fieldError(form, name, msg);
    form.elements.namedItem(problems[0][0]).focus();
    status(form, problems.length === 1 ? 'One thing needs fixing.' : `${problems.length} things need fixing.`, 'bad');
    return;
  }

  const btn = $('#go');
  busy(btn, true, 'Creating your account…');
  try {
    await api('POST', '/api/signup', { handle, email, password, displayName });
    location.assign('/account?welcome=1');
  } catch (err) {
    busy(btn, false);
    if (err.code === 'taken') {
      lastAvailable = { handle, ok: false };
      setAvail('', '');
      showError(form, Object.assign(err, { field: err.field || 'handle' }));
    } else if (err.code === 'email_taken') {
      showError(form, Object.assign(err, { field: err.field || 'email' }));
    } else if (err.code === 'weak_password') {
      showError(form, Object.assign(err, { field: 'password' }));
    } else {
      showError(form, err);
    }
  }
});
