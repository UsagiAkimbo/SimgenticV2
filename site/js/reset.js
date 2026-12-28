// Reset-password page. The token arrives in the address fragment (#t=...),
// is read once, cleared from the address bar, and kept only in memory.
import {
  $, api, takeHashToken, clearErrors, fieldError, showError, busy, wirePasswordToggles, passwordProblem,
} from '/site/js/api.js';

const token = takeHashToken();
const form = $('#reset');
wirePasswordToggles();

if (!token) {
  $('#no-token').hidden = false;
  form.hidden = true;
}

for (const name of ['password', 'password2']) {
  form.elements.namedItem(name).addEventListener('input', () => fieldError(form, name, ''));
}

form.addEventListener('submit', async (e) => {
  e.preventDefault();
  clearErrors(form);
  const pw = form.elements.password.value;
  const pw2 = form.elements.password2.value;
  const problem = passwordProblem(pw);
  if (problem) { fieldError(form, 'password', problem); form.elements.password.focus(); return; }
  if (pw !== pw2) { fieldError(form, 'password2', "The two passwords don't match."); form.elements.password2.focus(); return; }

  const btn = $('#go');
  busy(btn, true, 'Saving…');
  try {
    await api('POST', '/api/password/reset', { token, password: pw });
    form.reset();
    form.hidden = true;
    $('#done').hidden = false;
  } catch (err) {
    busy(btn, false);
    if (err.code === 'bad_token') {
      form.hidden = true;
      const p = $('#no-token');
      p.textContent = 'This link has expired or was already used. ';
      const a = document.createElement('a');
      a.href = '/forgot'; a.textContent = 'Ask for a new link';
      p.append(a, '.');
      p.hidden = false;
      p.setAttribute('role', 'alert');
    } else if (err.code === 'weak_password') {
      showError(form, Object.assign(err, { field: 'password' }));
    } else {
      showError(form, err);
    }
  }
});
