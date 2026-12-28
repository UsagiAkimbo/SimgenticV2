// Account page: WebID, email, profile, password, sign out, delete.
import {
  $, api, clearErrors, fieldError, showError, status, busy, wirePasswordToggles,
  passwordProblem, copyText, messageFor,
} from '/site/js/api.js';

let me = null;

wirePasswordToggles();

async function load() {
  try {
    const r = await api('GET', '/api/me');
    me = r.account;
  } catch (err) {
    if (err.status === 401) {
      location.replace('/signin?next=' + encodeURIComponent('/account'));
      return;
    }
    $('#loading').hidden = true;
    const box = $('#load-err');
    box.textContent = `We couldn't open your account. ${messageFor(err)}`;
    box.hidden = false;
    return;
  }
  render();
  $('#loading').hidden = true;
  $('#acct').hidden = false;

  const params = new URLSearchParams(location.search);
  if (params.get('welcome') === '1') {
    const w = $('#welcome');
    w.textContent = `Welcome to Simgentic, ${me.displayName || me.handle}! Your account is ready, and you can start playing right away. Your WebID and settings are below.`;
    w.hidden = false;
    history.replaceState(null, '', location.pathname);
  }
}

function render() {
  $('#webid').textContent = me.webId;
  $('#account-id').textContent = me.id;
  $('#handle').textContent = '@' + me.handle;
  $('#del-handle').textContent = '@' + me.handle;
  $('#profile-link').href = '/id/' + encodeURIComponent(me.handle);
  $('#email').textContent = me.email;
  const badge = $('#email-badge');
  badge.textContent = me.emailVerified ? 'Confirmed' : 'Not confirmed yet';
  badge.className = 'badge ' + (me.emailVerified ? 'ok' : 'no');
  $('#verify-form').hidden = !!me.emailVerified;
  $('#pw-user').value = me.handle;
  $('#del-user').value = me.handle;
  const pf = $('#profile');
  pf.elements.displayName.value = me.displayName || '';
  pf.elements.bio.value = me.bio || '';
  pf.elements.showTeam.checked = !!me.showTeam;
  bioCount();
}

/* ---- WebID copy ---- */
$('#copy').addEventListener('click', () => copyText(me.webId, $('#copy-msg')));

/* ---- email: send link again ---- */
$('#verify-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const form = e.currentTarget;
  clearErrors(form);
  const btn = $('#resend');
  busy(btn, true, 'Sending…');
  try {
    await api('POST', '/api/email/verify/send');
    status(form, `Sent to ${me.email}. The link works for 24 hours.`, 'good');
  } catch (err) {
    if (err.code === 'email_off') {
      status(form, "The email sender isn't set up yet, so no link went out. Your account works fine without it for now.", 'bad');
    } else {
      showError(form, err);
    }
  } finally {
    busy(btn, false);
  }
});

/* ---- profile ---- */
const bio = $('#bio');
const bioLeft = $('#bio-left');
let lastAnnounced = -1;
function bioCount() {
  const left = 280 - bio.value.length;
  const c = $('#bio-count');
  c.textContent = `${bio.value.length} / 280`;
  c.classList.toggle('near', left <= 20);
  // Announce only near the limit, and only when the number changes band.
  const band = left <= 0 ? 0 : left <= 10 ? 10 : left <= 20 ? 20 : -1;
  if (band !== lastAnnounced) {
    lastAnnounced = band;
    bioLeft.textContent = band === -1 ? '' : left <= 0 ? 'Bio is at the 280 character limit.' : `${left} characters left in your bio.`;
  }
}
bio.addEventListener('input', () => { bioCount(); fieldError($('#profile'), 'bio', ''); });
$('#displayName').addEventListener('input', () => fieldError($('#profile'), 'displayName', ''));

$('#profile').addEventListener('submit', async (e) => {
  e.preventDefault();
  const form = e.currentTarget;
  clearErrors(form);
  const displayName = form.elements.displayName.value.trim();
  const bioText = form.elements.bio.value.trim();
  const showTeam = form.elements.showTeam.checked;
  if (!displayName) { fieldError(form, 'displayName', 'Enter a display name.').focus(); return; }
  if (displayName.length > 60) { fieldError(form, 'displayName', 'Use at most 60 characters.').focus(); return; }
  if (bioText.length > 280) { fieldError(form, 'bio', 'Keep your bio to 280 characters.').focus(); return; }
  const btn = $('#save');
  busy(btn, true, 'Saving…');
  try {
    const r = await api('PATCH', '/api/me', { displayName, bio: bioText, showTeam });
    if (r.account) me = r.account;
    render();
    status(form, 'Saved.', 'good');
  } catch (err) {
    showError(form, err);
  } finally {
    busy(btn, false);
  }
});

/* ---- change password ---- */
const pwForm = $('#password-form');
for (const name of ['current', 'next']) {
  pwForm.elements.namedItem(name).addEventListener('input', () => fieldError(pwForm, name, ''));
}
pwForm.addEventListener('submit', async (e) => {
  e.preventDefault();
  clearErrors(pwForm);
  const current = pwForm.elements.current.value;
  const next = pwForm.elements.next.value;
  if (!current) { fieldError(pwForm, 'current', 'Enter your current password.').focus(); return; }
  const problem = passwordProblem(next);
  if (problem) { fieldError(pwForm, 'next', problem).focus(); return; }
  if (next === current) { fieldError(pwForm, 'next', "That's the same as your current password.").focus(); return; }
  const btn = $('#pw-go');
  busy(btn, true, 'Changing…');
  try {
    await api('POST', '/api/me/password', { current, next });
    pwForm.elements.current.value = '';
    pwForm.elements.next.value = '';
    status(pwForm, 'Password changed. Your other devices were signed out; this one stays signed in.', 'good');
  } catch (err) {
    if (err.code === 'wrong_password') {
      showError(pwForm, Object.assign(err, { field: 'current' }));
    } else if (err.code === 'weak_password') {
      showError(pwForm, Object.assign(err, { field: 'next' }));
    } else {
      showError(pwForm, err, { password: 'next', next: 'next' });
    }
  } finally {
    busy(btn, false);
  }
});

/* ---- sign out ---- */
async function signOut(form, btn) {
  busy(btn, true, 'Signing out…');
  try {
    await api('POST', '/api/signout');
    location.assign('/');
  } catch (err) {
    busy(btn, false);
    if (form) showError(form, err);
    else alertLoad(messageFor(err));
  }
}
function alertLoad(msg) {
  const box = $('#load-err');
  box.textContent = msg;
  box.hidden = false;
}
$('#signout-form').addEventListener('submit', (e) => {
  e.preventDefault();
  clearErrors(e.currentTarget);
  signOut(e.currentTarget, $('#signout'));
});
$('#signout-top').addEventListener('click', () => {
  const form = $('#signout-form');
  signOut(form, $('#signout-top'));
});

/* ---- delete account ---- */
const delForm = $('#delete-form');
delForm.elements.password.addEventListener('input', () => fieldError(delForm, 'password', ''));
delForm.addEventListener('submit', async (e) => {
  e.preventDefault();
  clearErrors(delForm);
  const password = delForm.elements.password.value;
  if (!password) { fieldError(delForm, 'password', 'Enter your password to confirm.').focus(); return; }
  const btn = $('#del-go');
  busy(btn, true, 'Deleting…');
  try {
    await api('POST', '/api/me/delete', { password });
    location.assign('/?deleted=1');
  } catch (err) {
    busy(btn, false);
    if (err.code === 'wrong_password' || err.code === 'weak_password') {
      showError(delForm, Object.assign(err, { field: 'password' }));
    } else {
      showError(delForm, err);
    }
  }
});

load();
