// Front page: show who is signed in, if anyone.
import { $, getMe } from '/site/js/api.js';

const params = new URLSearchParams(location.search);
if (params.get('deleted') === '1') {
  $('#deleted-note').hidden = false;
  history.replaceState(null, '', location.pathname);
}

getMe().then((me) => {
  if (!me) return;
  $('#signed-as').textContent = `Signed in as ${me.displayName || me.handle} (@${me.handle})`;
  $('#cta-out').hidden = true;
  $('#cta-in').hidden = false;
  $('#nav-out').hidden = true;
  $('#nav-in').hidden = false;
}).catch(() => { /* signed-out buttons stay; nothing else to do */ });
