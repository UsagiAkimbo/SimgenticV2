// Verify-email page. Reads #t=..., clears it from the address bar, posts it once.
import { $, api, takeHashToken, messageFor } from '/site/js/api.js';

const token = takeHashToken();
const result = $('#result');

function say(text, kind) {
  result.className = 'status' + (kind ? ' ' + kind : '');
  result.textContent = text;
}

async function run() {
  if (!token) {
    say("This page needs the link from your email. You can send a new one from your account page.", 'bad');
    $('#next').hidden = false;
    return;
  }
  try {
    await api('POST', '/api/email/verify', { token });
    say('Your email is confirmed. Thanks!', 'good');
  } catch (err) {
    if (err.code === 'bad_token') {
      say('This link has expired or was already used. You can send a new one from your account page.', 'bad');
    } else {
      say(messageFor(err), 'bad');
    }
  }
  $('#next').hidden = false;
}
run();
