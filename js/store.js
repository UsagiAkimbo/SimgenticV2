// Simgentic 0.2 — the office's state, shared with outside managers.
//
// On claude.ai the page declares the `db` capability: every agent, object, work
// order, document and manager note is a document in a shared store, so a manager
// AI with access to this artifact (for example Claude through its artifact tools)
// can hire, outfit, brief and report progress, and this page shows it live.
// Run anywhere else, the same state lives in localStorage and managers paste
// commands into the Manager panel instead.

import { COLLECTIONS } from './data.js';
import { scrubDeep } from './platforms.js';
import { detect, net, loadOffice, putDoc, removeDoc, importOffice } from './net.js';

const LS_KEY = 'simgentic.v1.state';
const listeners = new Set();
export const state = Object.fromEntries(COLLECTIONS.map(c => [c, {}]));
export const conn = { mode: 'local', loaded: false, error: null, canWrite: true, stale: false };
let db = null;

const emit = (coll, id) => { for (const f of listeners) { try { f(coll, id); } catch (e) { console.error(e); } } };
export const onChange = f => (listeners.add(f), () => listeners.delete(f));

export const uid = (p = 'x') => p + '-' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
export const nowIso = () => new Date().toISOString();

// ---- persistence -----------------------------------------------------------
function saveLocal() {
  if (conn.mode !== 'local') return;
  try { localStorage.setItem(LS_KEY, JSON.stringify(state)); } catch { /* private mode etc. */ }
}
function loadLocal() {
  try {
    const raw = localStorage.getItem(LS_KEY);
    if (raw) { const s = JSON.parse(raw); for (const c of COLLECTIONS) if (s[c]) { state[c] = s[c]; for (const [id, v] of Object.entries(s[c])) v.id = id; } }
  } catch { /* ignore */ }
}

export async function connect(timeoutMs = 9000) {
  let ns = null;
  try {
    if (window.claude?.use) {
      ns = await Promise.race([window.claude.use('db'), new Promise(r => setTimeout(() => r(null), timeoutMs))]);
    }
  } catch { ns = null; }
  if (!ns) {
    // 0.5: on the public Simgentic site, a signed-in person's office lives in their account.
    await detect();
    if (net.me) {
      try {
        const s = await loadOffice();
        for (const c of COLLECTIONS) { state[c] = {}; for (const [id, v] of Object.entries(s[c] || {})) state[c][id] = { ...v, id }; }
        conn.mode = 'server'; conn.loaded = true;
        conn.localWaiting = localCount() > 0;   // this browser also has an office; never moved without asking
        emit('*'); return conn;
      } catch (e) { conn.error = e.code || e.message; }
    }
    conn.mode = 'local'; loadLocal(); conn.loaded = true; emit('*'); return conn;
  }

  db = ns; conn.mode = 'shared';
  let pending = COLLECTIONS.length;
  const timer = setTimeout(() => { if (!conn.loaded) { conn.stale = true; emit('conn'); } }, 10000);
  for (const c of COLLECTIONS) {
    db.collection(c).onSnapshot(snap => {
      const next = {};
      for (const d of snap.docs) if (d.exists) next[d.id] = { ...structuredClone(d.data()), id: d.id };
      state[c] = next;
      if (!snap.metadata.fromCache && !conn['_' + c]) {
        conn['_' + c] = true;
        if (--pending <= 0) { conn.loaded = true; conn.stale = false; clearTimeout(timer); }
      }
      emit(c);
    }, err => { conn.error = err?.code || 'unavailable'; emit('conn'); });
  }
  return conn;
}

// ---- writes ----------------------------------------------------------------
// One write at a time per document: chain writes per path.
const chains = new Map();
function queue(path, fn) {
  const prev = chains.get(path) || Promise.resolve();
  // 0.5: if the server says "slow down", wait as long as it asks (up to 30 s) and try once more.
  const tryTwice = () => fn().catch(e => { if (e?.status !== 429) throw e; return new Promise(r => setTimeout(r, Math.min(30, e.retryAfter || 5) * 1000)).then(fn); });
  const next = prev.then(tryTwice, tryTwice).catch(e => {
    if (e?.code === 'invalid_argument' || e?.code === 'not_granted') conn.canWrite = false;
    if (e?.code === 'signed_out') { conn.canWrite = false; conn.signedOut = true; }
    conn.error = e?.code || String(e); emit('conn');
  });
  chains.set(path, next);
  return next;
}

/** Replace a whole document. */
export function put(coll, id, data) {
  // 0.4: nothing that looks like an API key is ever saved or shared.
  const doc = scrubDeep({ ...data, id, updatedAt: nowIso() });
  state[coll][id] = doc; emit(coll, id); saveLocal();
  if (db) return queue(`${coll}/${id}`, () => db.doc(`${coll}/${id}`).set(doc));
  if (conn.mode === 'server') return queue(`${coll}/${id}`, () => putDoc(coll, id, doc));
  return Promise.resolve();
}
/** Merge fields into a document (creates it if missing). */
export function patch(coll, id, fields) {
  const cur = state[coll][id] || {};
  return put(coll, id, { ...cur, ...fields });
}
export function remove(coll, id) {
  delete state[coll][id]; emit(coll, id); saveLocal();
  if (db) return queue(`${coll}/${id}`, () => db.doc(`${coll}/${id}`).delete());
  if (conn.mode === 'server') return queue(`${coll}/${id}`, () => removeDoc(coll, id));
  return Promise.resolve();
}

// Convenience readers
export const list = coll => Object.entries(state[coll]).map(([id, v]) => ({ id, ...v }));
export const agentsList = () => list('agents').filter(a => !a.movedOut).sort((a, b) => (a.room || '').localeCompare(b.room || ''));
export const objectsIn = room => list('objects').filter(o => o.room === room);
export const ordersFor = agentId => list('orders').filter(o => o.agentId === agentId).sort((a, b) => (a.createdAt || '').localeCompare(b.createdAt || ''));
export const knowledgeFor = agentId => list('knowledge').filter(k => !k.agentId || k.agentId === agentId || k.agentId === '*');

export function addFeed(text, extra = {}) {
  const id = uid('f');
  // Keep the feed bounded: the newest 60 notes.
  const all = list('feed').sort((a, b) => (a.t || '').localeCompare(b.t || ''));
  if (all.length > 60) for (const old of all.slice(0, all.length - 60)) remove('feed', old.id);
  return put('feed', id, { t: nowIso(), text: String(text).slice(0, 600), ...extra });
}

// Export / import (local mode backup, or moving an office between pages).
export function exportJson() { return JSON.stringify(state, null, 2); }
export function importJson(text) {
  const s = JSON.parse(text);
  for (const c of COLLECTIONS) if (s[c] && typeof s[c] === 'object') for (const [id, v] of Object.entries(s[c])) put(c, id, v);
}
export function resetLocal() {
  if (conn.mode !== 'local') return;
  for (const c of COLLECTIONS) state[c] = {};
  saveLocal(); emit('*');
}

// Documents can live as files beside the page ({src: "docs/x.md"}) instead of
// inline text; fetch them once on demand. Only the page's own relative paths.
const docCache = new Map();
export async function docText(k) {
  if (k?.text) return String(k.text);
  const src = String(k?.src || '');
  if (!/^docs\/[\w.-]+\.(md|txt)$/.test(src)) return '';
  if (!docCache.has(src)) docCache.set(src, fetch(src).then(r => (r.ok ? r.text() : '')).catch(() => ''));
  return docCache.get(src);
}

// ---- 0.5: moving this browser's office into the account ---------------------------
function localState() { try { return JSON.parse(localStorage.getItem(LS_KEY) || 'null'); } catch { return null; } }
export function localCount() { const s = localState(); return s ? COLLECTIONS.reduce((n, c) => n + Object.keys(s[c] || {}).length, 0) : 0; }
/** Replace the account's office with the one saved in this browser. Asked for by the person. */
export async function moveLocalToAccount() {
  if (conn.mode !== 'server') throw new Error('Sign in first.');
  const s = localState(); if (!s) throw new Error('This browser has no saved office.');
  const clean = {}; for (const c of COLLECTIONS) clean[c] = scrubDeep(s[c] || {});
  const r = await importOffice(clean, true);
  const fresh = await loadOffice();
  for (const c of COLLECTIONS) { state[c] = {}; for (const [id, v] of Object.entries(fresh[c] || {})) state[c][id] = { ...v, id }; }
  conn.localWaiting = false; emit('*');
  return r.count;
}
