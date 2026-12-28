// Simgentic 0.5 — the public site. When this page is served by the Simgentic
// server (not claude.ai, not a plain static copy), a signed-in person's office
// is saved to their account, and listed accounts can use the server's relay.
// The session is an HttpOnly cookie: this page never sees or stores it.

export const net = { checked: false, onServer: false, me: null, error: '' };
const onClaude = () => { try { return !!window.claude?.use || /(^|\.)claude\.(ai|site)$/.test(location.hostname); } catch { return false; } };

export async function api(method, path, body, { timeoutMs = 15000 } = {}) {
  const ctl = new AbortController(); const t = setTimeout(() => ctl.abort(), timeoutMs);
  try {
    const headers = {};
    if (method !== 'GET') headers['X-Simgentic'] = '1';
    if (body !== undefined) headers['content-type'] = 'application/json';
    const res = await fetch(path, { method, headers, credentials: 'same-origin', body: body === undefined ? undefined : JSON.stringify(body), signal: ctl.signal });
    let j = null; try { j = await res.json(); } catch { j = null; }
    if (!res.ok) throw Object.assign(new Error(j?.error || `The server answered ${res.status}`), { code: j?.code || 'http', status: res.status, retryAfter: +res.headers.get('retry-after') || 0 });
    return j;
  } finally { clearTimeout(t); }
}

/** Is this page on a Simgentic server, and who is signed in? Never throws. */
export async function detect() {
  if (net.checked) return net;
  net.checked = true;
  if (typeof location === 'undefined' || typeof fetch !== 'function' || onClaude() || !/^https?:$/.test(location.protocol)) return net;
  try { const j = await api('GET', '/api/me', undefined, { timeoutMs: 5000 }); net.onServer = true; net.me = j.account || null; }
  catch (e) { if (e.status === 401 && e.code === 'signed_out') net.onServer = true; else net.error = e.message; }
  return net;
}

export const serverRelayOn = () => !!(net.onServer && net.me?.relay);
export const signInUrl = () => '/signin?next=' + encodeURIComponent('/play');

export async function signOut() { try { await api('POST', '/api/signout'); } catch { } location.reload(); }

// ---- the office on the server --------------------------------------------------
export async function loadOffice() { return (await api('GET', '/api/office', undefined, { timeoutMs: 20000 })).state || {}; }
export const putDoc = (coll, id, doc) => api('PUT', `/api/office/${coll}/${encodeURIComponent(id)}`, doc);
export const removeDoc = (coll, id) => api('DELETE', `/api/office/${coll}/${encodeURIComponent(id)}`);
export const importOffice = (state, replace) => api('POST', '/api/office/import', { state, replace: !!replace }, { timeoutMs: 60000 });
