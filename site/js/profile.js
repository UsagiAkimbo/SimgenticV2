// Public profile page, served for browsers at /id/<handle>.
import { $, api, copyText, niceDate, messageFor } from '/site/js/api.js';

// Also served at /id/<handle>/agents/<agentId>: the person's page, with that agent marked.
function fromPath() {
  const m = /^\/id\/([^/]+)(?:\/agents\/([^/]+))?\/?$/.exec(location.pathname);
  if (!m) return { handle: '', agent: '' };
  try { return { handle: decodeURIComponent(m[1]).toLowerCase(), agent: m[2] ? decodeURIComponent(m[2]) : '' }; } catch { return { handle: '', agent: '' }; }
}

function show(id) {
  $('#loading').hidden = true;
  for (const x of ['#missing', '#load-err', '#profile']) $(x).hidden = x !== id;
}

async function load() {
  const { handle, agent } = fromPath();
  if (!handle || !/^[a-z0-9-]{1,64}$/.test(handle)) { show('#missing'); document.title = 'No such profile · Simgentic'; return; }
  let p;
  try {
    const r = await api('GET', '/api/profile/' + encodeURIComponent(handle));
    p = r.profile;
    if (!p) throw Object.assign(new Error('No profile'), { status: 404 });
  } catch (err) {
    if (err.status === 404) { show('#missing'); document.title = 'No such profile · Simgentic'; return; }
    $('#load-err').textContent = `We couldn't load this profile. ${messageFor(err)}`;
    show('#load-err');
    return;
  }

  const name = p.displayName || p.handle;
  document.title = `${name} (@${p.handle}) · Simgentic`;
  $('#name').textContent = name;
  $('#handle').textContent = '@' + p.handle;
  $('#avatar').textContent = Array.from(name.trim())[0]?.toUpperCase() || '?';
  if (p.bio) { $('#bio').textContent = p.bio; $('#bio').hidden = false; }
  const joined = niceDate(p.createdAt);
  $('#joined').textContent = joined ? `Joined ${joined}` : '';
  $('#webid').textContent = p.webId;
  $('#copy').addEventListener('click', () => copyText(p.webId, $('#copy-msg')));

  if (Array.isArray(p.team)) {
    const list = $('#team');
    list.textContent = '';
    for (const a of p.team) {
      const li = document.createElement('li');
      if (agent && a.id === agent) { li.className = 'here'; li.setAttribute('aria-current', 'true'); }
      const b = document.createElement('b');
      b.textContent = a.name || a.id;
      li.append(b);
      if (a.role) {
        const role = document.createElement('span');
        role.className = 'role';
        role.textContent = a.role;
        li.append(role);
      }
      if (a.webId) {
        const code = document.createElement('code');
        code.textContent = a.webId;
        li.append(code);
      }
      list.append(li);
    }
    $('#team-empty').hidden = p.team.length > 0;
    $('#team-card').hidden = false;
  }
  show('#profile');
  const here = document.querySelector('#team li.here');
  if (here) here.scrollIntoView({ block: 'center' });
}

load();
