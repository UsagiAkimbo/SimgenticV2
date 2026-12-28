// Forgot-password page. The server answers the same way whether or not the
// email has an account, and so does this page.
import { $, api, clearErrors, fieldError, showError, status, busy, looksLikeEmail } from '/site/js/api.js';

const form = $('#forgot');
form.elements.email.addEventListener('input', () => fieldError(form, 'email', ''));

form.addEventListener('submit', async (e) => {
  e.preventDefault();
  clearErrors(form);
  const email = form.elements.email.value.trim();
  if (!email || !looksLikeEmail(email)) {
    fieldError(form, 'email', email ? "That doesn't look like an email address." : 'Enter your email.');
    form.elements.email.focus();
    return;
  }
  const btn = $('#go');
  busy(btn, true, 'Sending…');
  try {
    await api('POST', '/api/password/forgot', { email });
    status(form, `If an account uses ${email}, a reset link is on its way. Check your inbox and spam folder; the link works for one hour.`, 'good');
  } catch (err) {
    showError(form, err);
  } finally {
    busy(btn, false);
  }
});
