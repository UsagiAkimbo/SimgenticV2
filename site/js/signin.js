// Sign-in page.
import {
  $, api, getMe, clearErrors, fieldError, showError, status, busy, wirePasswordToggles, safeNext,
} from '/site/js/api.js';

const form = $('#signin');
const next = safeNext(new URLSearchParams(location.search).get('next'), '/play');

wirePasswordToggles();

getMe().then((me) => {
  if (!me) return;
  const p = $('#already');
  p.textContent = '';
  p.append(`You're already signed in as @${me.handle}. `);
  const a = document.createElement('a');
  a.href = next; a.textContent = 'Carry on';
  p.append(a, '.');
  p.hidden = false;
}).catch(() => {});

for (const name of ['login', 'password']) {
  form.elements.namedItem(name).addEventListener('input', () => fieldError(form, name, ''));
}

form.addEventListener('submit', async (e) => {
  e.preventDefault();
  clearErrors(form);
  const login = form.elements.login.value.trim();
  const password = form.elements.password.value;
  let first = '';
  if (!login) { fieldError(form, 'login', 'Enter your handle or email.'); first = first || 'login'; }
  if (!password) { fieldError(form, 'password', 'Enter your password.'); first = first || 'password'; }
  if (first) { form.elements.namedItem(first).focus(); return; }

  const btn = $('#go');
  busy(btn, true, 'Signing in…');
  try {
    await api('POST', '/api/signin', { login, password });
    location.assign(next);
  } catch (err) {
    busy(btn, false);
    if (err.code === 'wrong_login') {
      status(form, err.message || "That handle or email and password don't match.", 'bad');
      form.elements.password.value = '';
      form.elements.password.focus();
    } else {
      showError(form, err);
    }
  }
});
