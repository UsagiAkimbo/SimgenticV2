// Simgentic 0.3 — HUD, ring menu, catalogs and panels. All text from the store,
// Claude or a manager is inserted with textContent (via h()), never as HTML.

import { icon } from './icons.js';
import { CATALOG, ROLES, NEEDS, STAGES, ABILITY_KINDS, ROOMS, TRUST, FIRST_NAMES, moodOf, stageOf, VERSION, ROOM_CAP, SCHOOL_RULES, flowOf } from './data.js';
import { state, conn, put, patch, remove, uid, nowIso, list, agentsList, ordersFor, knowledgeFor, exportJson, importJson, resetLocal, docText, localCount, moveLocalToAccount } from './store.js';
import { net, signOut, signInUrl } from './net.js';
import { createOrder, runOrder, answer, cancelOrder, abilitiesOf, stagesFor, statusUpdate, talk, isRunningHere, trustName, RUN_ID } from './orders.js';
import { applyCommands, hireAgent, MANUAL, freeRoom, moveOut, roomCount } from './manager.js';
import { gradesOf, hasDiploma, canSit, createExam, createStudy, needsStudy, SUBJECTS } from './school.js';
import { PASS_MARK, PER_SITTING } from './exams.js';
import { getBackend, backendKind, getKey, setKey, getBase, setBase, usage } from './ai.js';
import { renderMarkdown } from './md.js';
import { Sfx } from './audio.js';
import { openMeetingRoom, openBreakRoom, commonsPie, questionCard } from './ui-commons.js';
import { openQuestions } from './team.js';
import { openOnboarding } from './ui-onboard.js';
import { PLATFORMS, platformInfo, platformStatus, getRelay, getRelayToken, setRelay, checkRelay, relay, onClaudeAi, getPlatform, disconnectTokenFor, reconnect } from './platforms.js';
export { openMeetingRoom, openBreakRoom, commonsPie };

export const $ = s => document.querySelector(s);
/** Build an element. Strings become text nodes; never HTML. */
export function h(tag, attrs = {}, ...kids) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v == null || v === false) continue;
    if (k === 'class') e.className = v;
    else if (k === 'style') e.style.cssText = v;
    else if (k.startsWith('on')) e.addEventListener(k.slice(2), v);
    else if (k === 'html') e.innerHTML = v;            // only ever used for our own icon SVGs
    else e.setAttribute(k, v === true ? '' : v);
  }
  for (const c of kids.flat()) if (c != null && c !== false) e.append(c instanceof Node ? c : document.createTextNode(String(c)));
  return e;
}
export const ico = (n, s = 20) => h('span', { html: icon(n, s), style: 'display:contents' });
export const fmtTime = iso => { try { const d = new Date(iso); return d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }); } catch { return ''; } };
export const ago = iso => { const s = (Date.now() - new Date(iso).getTime()) / 1000; if (!isFinite(s)) return 'never'; if (s < 90) return 'just now'; if (s < 5400) return Math.round(s / 60) + ' min ago'; if (s < 172800) return Math.round(s / 3600) + ' h ago'; return Math.round(s / 86400) + ' days ago'; };
export async function copy(text, btn) {
  try { await navigator.clipboard.writeText(text); if (btn) { const t = btn.textContent; btn.textContent = 'Copied'; setTimeout(() => btn.textContent = t, 1400); } }
  catch { tip('Copy was blocked here. Select the text and copy it by hand.'); }
}

export const ui = { selected: null, mode: 'live', game: null, panel: null };

// ---------------------------------------------------------------- HUD
export function initHud(game) {
  ui.game = game;
  for (const b of document.querySelectorAll('#modes [data-mode]')) {
    b.append(ico({ live: 'live', buy: 'buy', build: 'build', hire: 'hire' }[b.dataset.mode], 22));
    b.addEventListener('click', () => { Sfx.play('click'); setMode(b.dataset.mode); });
  }
  for (const b of document.querySelectorAll('#modes [data-open]')) {
    b.append(ico({ manager: 'manager', settings: 'settings', help: 'help', meeting: 'meeting', breakroom: 'breakroom' }[b.dataset.open], 22));
    b.addEventListener('click', () => { Sfx.play('open'); ({ manager: openManager, settings: openSettings, help: openHelp, meeting: () => openMeetingRoom(), breakroom: () => openBreakRoom() })[b.dataset.open](); });
  }
  for (const b of document.querySelectorAll('#speeds button')) {
    b.append(ico(['pause', 'play', 'fast', 'faster'][b.dataset.speed], 18));
    b.addEventListener('click', () => { Sfx.play('click'); game.setSpeed(+b.dataset.speed); });
  }
  $('#funds-ico').append(ico('coin', 18));
  $('#funds').addEventListener('click', () => { Sfx.play('open'); openFunds(); });
  $('#portrait').addEventListener('click', () => { if (ui.selected) { Sfx.play('open'); openAgent(ui.selected); } else setMode('hire'); });
  document.querySelector('[data-close=catalog]').append(ico('close', 18));
  document.querySelector('[data-close=catalog]').addEventListener('click', () => setMode('live'));
  $('#shade').addEventListener('click', closePanel);
  addEventListener('keydown', e => {
    if (e.target?.closest?.('input,textarea,select')) return;
    if (e.key === 'Escape') { if (!$('#pie').hidden) closePie(); else if (!$('#panel').hidden) closePanel(); else if (game.placing) game.cancelPlace(); else setMode('live'); }
    if (e.key === ' ') { e.preventDefault(); game.setSpeed(game.speed ? 0 : 1); }
    if (['1', '2', '3', '4'].includes(e.key) && $('#panel').hidden) setMode(['live', 'buy', 'build', 'hire'][+e.key - 1]);
    if ((e.key === 'm' || e.key === 'M') && $('#panel').hidden) openMeetingRoom();
    if ((e.key === 'b' || e.key === 'B') && $('#panel').hidden) openBreakRoom();
  });
}

export function setSpeedUi(s) { for (const b of document.querySelectorAll('#speeds button')) b.classList.toggle('on', +b.dataset.speed === s); }
export function setClockUi(hour, day) {
  const hh = Math.floor(hour), mm = Math.floor((hour - hh) * 60), am = hh < 12 ? 'AM' : 'PM', h12 = ((hh + 11) % 12) + 1;
  $('#clock-time').textContent = `${h12}:${String(mm).padStart(2, '0')} ${am}`;
  $('#clock-day').textContent = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'][day % 7];
}

export function refreshHud() {
  // household
  const hh = $('#household'); hh.textContent = '';
  hh.append(h('span', { class: 'lbl' }, 'Your agents'));
  for (const a of agentsList()) {
    const md = moodOf(a.needs);
    const f = h('button', { class: 'face' + (ui.selected === a.id ? ' on' : ''), style: `background:${safeColor(a.color)}`, title: `${a.name}, ${ROLES[a.role]?.name || a.role}`, onclick: () => { Sfx.play('click'); select(a.id, true); } },
      (a.name || '?')[0].toUpperCase(), h('span', { class: 'dot', style: `background:${md.color}` }), hasDiploma(a.id) ? h('span', { class: 'dip', title: 'K-12 diploma', html: icon('diploma', 12) }) : null);
    hh.append(f);
  }
  if (freeRoom()) hh.append(h('button', { class: 'face add', title: 'Hire an agent', onclick: () => setMode('hire') }, '+'));
  const tired = agentsList().filter(a => !a.resting && (a.needs?.energy ?? 80) < 25);
  if (tired.length > 1) hh.append(h('button', { class: 'face add rest', title: `Send the ${tired.length} tired agents home to rest`, onclick: () => { for (const a of tired) ui.game.setResting(a.id, true); Sfx.play('click'); tip(`${tired.map(a => a.name).join(', ')} went home to rest. They come back when rested.`, 5000); }, html: icon('energy', 20) }));

  // agent panel
  const a = ui.selected && state.agents[ui.selected];
  const needsEl = $('#needs'); needsEl.textContent = '';
  if (!a) {
    $('#agent-name').textContent = agentsList().length ? 'Pick an agent' : 'No agent yet';
    $('#agent-sub').textContent = agentsList().length ? 'Click a portrait or an agent in the office' : 'Press Hire to bring in your first agent';
    $('#portrait-init').textContent = '+'; $('#portrait').style.background = '#475569'; $('#portrait-mood').style.borderColor = 'transparent';
  } else {
    const md = moodOf(a.needs);
    $('#agent-name').textContent = a.name;
    const open = ordersFor(a.id).find(o => !['done', 'cancelled', 'failed'].includes(o.status));
    $('#agent-sub').textContent = `${ROLES[a.role]?.name || a.role} · ${md.name}${a.resting ? ' · Resting at home' : open ? ' · ' + (open.status === 'waiting' ? 'Needs you' : stageOf(open.stage).name) : ''}`;
    $('#portrait-init').textContent = (a.name || '?')[0].toUpperCase();
    $('#portrait').style.background = safeColor(a.color);
    $('#portrait-mood').style.borderColor = md.color;
    $('#portrait').classList.toggle('has-dip', hasDiploma(a.id));
    for (const n of NEEDS) {
      const v = Math.round(a.needs?.[n.id] ?? 70);
      const col = v > 60 ? 'var(--good)' : v > 35 ? 'var(--warn)' : 'var(--bad)';
      needsEl.append(h('div', { class: 'need', title: n.about }, ico(n.icon, 16), h('span', { class: 'nm' }, n.name), h('div', { class: 'bar' }, h('i', { style: `width:${v}%;background:${col}` }))));
    }
  }
  // funds
  const b = budget();
  $('#funds-val').textContent = Math.max(0, b.limit - b.used);
  $('#funds-sub').textContent = 'calls left';
}
export function budget() {
  const m = new Date().toISOString().slice(0, 7);
  const o = state.office.main || {};
  const bg = o.budget || {};
  return { limit: bg.limit || 50, used: bg.month === m ? (bg.used || 0) : 0, month: m };
}
export function spendCall() {
  const b = budget();
  patch('office', 'main', { budget: { limit: b.limit, used: b.used + 1, month: b.month } });
}
export const safeColor = c => (/^#[0-9a-f]{3,8}$/i.test(c || '') ? c : '#64748b');

export function select(id, focus = false) {
  ui.selected = id; refreshHud(); ui.game.onSelect(id, focus);
}

// ---------------------------------------------------------------- notifications
export function notify({ title, text = '', kind = '', onclick, sound = 'notify', ttl = 6500 }) {
  const n = h('div', { class: 'note ' + kind, role: 'status', onclick: () => { onclick?.(); dismiss(); } }, ico(kind === 'wait' ? 'bell' : kind === 'good' ? 'check' : kind === 'bad' ? 'warn' : kind === 'mgr' ? 'manager' : 'info', 22), h('div', {}, h('b', {}, title), text ? h('p', {}, String(text).slice(0, 220)) : null));
  const box = $('#notes'); box.prepend(n);
  while (box.children.length > 4) box.lastChild.remove();
  if (sound) Sfx.play(sound);
  const dismiss = () => { n.classList.add('out'); setTimeout(() => n.remove(), 300); };
  if (ttl) setTimeout(dismiss, ttl);
}
let tipT = 0;
export function tip(text, ms = 3200) { const t = $('#tip'); t.textContent = text; t.hidden = false; clearTimeout(tipT); if (ms) tipT = setTimeout(() => t.hidden = true, ms); }
export function hideTip() { $('#tip').hidden = true; }

// ---------------------------------------------------------------- ring menu
export function openPie(x, y, title, options) {
  const pie = $('#pie'); pie.textContent = ''; pie.hidden = false;
  const W = innerWidth, H = innerHeight;
  const R = Math.min(120, Math.max(90, 34 + options.length * 14));
  const narrow = W < 560;
  if (narrow) { x = W / 2; y = Math.max(60, Math.min(H - options.length * 50 - 80, y - 40)); }
  else { x = Math.max(R + 70, Math.min(W - R - 70, x)); y = Math.max(R + 40, Math.min(H - R - 40, y)); }
  pie.style.left = x + 'px'; pie.style.top = y + 'px';
  pie.append(h('div', { class: 'hub' }, title));
  options.forEach((o, i) => {
    const ang = -Math.PI / 2 + (i / options.length) * Math.PI * 2;
    const pos = narrow ? `left:0px;top:${50 + i * 50}px` : `left:${Math.cos(ang) * R}px;top:${Math.sin(ang) * R * 0.8}px`;
    const b = h('button', { class: 'opt', style: pos, onclick: e => { e.stopPropagation(); Sfx.play('click'); closePie(); o.run(); } }, ico(o.icon, 18), o.label);
    pie.append(b);
    setTimeout(() => b.classList.add('in'), 20 + i * 28);
  });
  Sfx.play('pie');
  setTimeout(() => pie.querySelector('.opt')?.focus({ preventScroll: true }), 60);
}
export function closePie() { $('#pie').hidden = true; $('#pie').textContent = ''; }

export function agentPie(id, x, y) {
  const a = state.agents[id]; if (!a) return;
  const waiting = ordersFor(id).find(o => o.status === 'waiting');
  const opts = [];
  if (waiting) opts.push({ label: 'See what needs you', icon: 'bell', run: () => openOrder(waiting.id) });
  opts.push(
    { label: 'Give a work order', icon: 'order', run: () => openNewOrder(id) },
    { label: 'Talk', icon: 'talk', run: () => openTalk(id) },
    { label: 'Ask how it’s going', icon: 'status', run: () => askStatus(id) },
    { label: 'Knowledge', icon: 'knowledge', run: () => openKnowledge(id) },
    { label: 'School', icon: 'school', run: () => openReportCard(id) },
    { label: 'Take a break', icon: 'breakroom', run: () => { ui.game.sendBreak(id); tip(`${a.name} is heading to the break room`); } },
    a.resting ? { label: 'Call back to work', icon: 'energy', run: () => { ui.game.setResting(id, false); tip(`${a.name} is heading back to work`); } }
      : { label: 'Go home to rest', icon: 'energy', run: () => { ui.game.setResting(id, true); Sfx.play('click'); tip(`${a.name} is going home to rest. Energy refills at home; they come back when rested.`, 4000); } },
    { label: 'Agent details', icon: 'agent', run: () => openAgent(id) },
    (a.trust || 1) < 2 ? { label: hasDiploma(id) ? 'Promote (suggested)' : 'Promote', icon: 'promote', run: () => setTrust(id, 2) } : { label: 'Demote', icon: 'demote', run: () => setTrust(id, 1) },
  );
  openPie(x, y, a.name, opts);
}
export function objectPie(info, x, y) {
  const { kind, objectId, fixtureId } = info;
  const c = CATALOG[kind] || { name: kind === 'counter' ? 'Front counter' : kind };
  const opts = [{ label: 'What it does', icon: 'info', run: () => openObjectInfo(kind, objectId) }];
  // In a team room, the selected agent if it works there, otherwise the first agent in the room.
  const room = objectId ? state.objects[objectId]?.room : null;
  const ownerId = !room ? null : (objectId?.endsWith('-desk') && state.agents[objectId.slice(0, -5)]) ? objectId.slice(0, -5) : (state.agents[ui.selected]?.room === room ? ui.selected : agentsList().find(a => a.room === room)?.id);
  if (info.agentFrame) opts.push({ label: 'Report card', icon: 'school', run: () => openReportCard(info.agentFrame) });
  if (kind === 'desk' && ownerId) opts.push({ label: 'Give a work order', icon: 'order', run: () => openNewOrder(ownerId) });
  if (kind === 'shelf' && ownerId) opts.push({ label: 'Add a document', icon: 'upload', run: () => openKnowledge(ownerId, true) }, { label: 'Study a document', icon: 'study', run: () => openKnowledge(ownerId) });
  if (kind === 'cabinet' && ownerId) opts.push({ label: 'Open filed work', icon: 'cabinet', run: () => openFiled(ownerId) });
  if (kind === 'counter') opts.push({ label: 'Approvals waiting', icon: 'approve', run: openApprovals });
  if (kind === 'coffee' || kind === 'sofa') opts.push({ label: 'Send agent to rest', icon: 'energy', run: () => { if (ui.selected) ui.game.sendTo(ui.selected, fixtureId || objectId, 'energy'); else tip('Select an agent first'); } });
  if (objectId) {
    opts.push({ label: 'Move', icon: 'move', run: () => ui.game.startPlace(kind, objectId) });
    opts.push({ label: 'Remove', icon: 'remove', run: () => { remove('objects', objectId); Sfx.play('pickup'); tip(`${c.name} removed`); } });
  }
  openPie(x, y, c.name, opts);
}

// ---------------------------------------------------------------- modes & catalog
export function setMode(m) {
  ui.mode = m; closePie();
  for (const b of document.querySelectorAll('#modes [data-mode]')) b.classList.toggle('on', b.dataset.mode === m);
  ui.game.cancelPlace?.();
  const cat = $('#catalog');
  if (m === 'live') { cat.hidden = true; ui.game.setBuildView(false); return; }
  cat.hidden = false; Sfx.play('open');
  ui.game.setBuildView(m === 'buy' || m === 'build');
  if (m === 'buy') renderBuy();
  if (m === 'build') renderBuild();
  if (m === 'hire') renderHire();
}
function renderBuy(group = 'Abilities') {
  $('#cat-title').textContent = 'Buy';
  $('#cat-hint').textContent = 'Objects give agents abilities. Pick one, then click inside a room. R rotates, Esc cancels.';
  const tabs = $('#cat-tabs'); tabs.textContent = '';
  for (const g of ['Abilities', 'Work', 'Comfort', 'Decor']) tabs.append(h('button', { class: g === group ? 'on' : '', onclick: () => renderBuy(g) }, g));
  const items = $('#cat-items'); items.textContent = '';
  for (const [k, c] of Object.entries(CATALOG)) {
    if (c.group !== group) continue;
    items.append(h('button', { class: 'item', onclick: () => { Sfx.play('pickup'); ui.game.startPlace(k); } },
      h('div', { class: 'thumb', html: icon(c.icon, 40) }), h('b', {}, c.name), h('small', {}, c.ability), c.key ? h('span', { class: 'tag' }, 'Ability') : null));
  }
}
function renderBuild(room = 'A') {
  $('#cat-title').textContent = 'Build';
  $('#cat-hint').textContent = 'Paint walls and floors. New rooms arrive in a later version.';
  const tabs = $('#cat-tabs'); tabs.textContent = '';
  for (const r of ['A', 'B', 'lobby']) tabs.append(h('button', { class: r === room ? 'on' : '', onclick: () => renderBuild(r) }, ROOMS[r].name));
  const items = $('#cat-items'); items.textContent = '';
  const floors = [['Honey oak', '#ffffff'], ['Walnut', '#b98a66'], ['Ash', '#f3e9dc'], ['Sea glass', '#bfe3dc'], ['Slate', '#9fb1bf'], ['Rose', '#f2c9c9']];
  const walls = [['Cream', '#f6f1e7'], ['Sky', '#d6e9f7'], ['Sage', '#d7e8cf'], ['Butter', '#fbecb8'], ['Lilac', '#e3d9f2'], ['Charcoal', '#5d6875']];
  const paint = (part, col) => { const o = state.office.main || {}; const p = { ...(o.paint || {}) }; p[room] = { ...(p[room] || {}), [part]: col }; patch('office', 'main', { paint: p }); Sfx.play('place'); };
  for (const [n, c] of floors) items.append(h('button', { class: 'item', onclick: () => paint('floor', c) }, h('div', { class: 'thumb', style: `background:${c}` }), h('b', {}, n), h('small', {}, 'Floor tint')));
  for (const [n, c] of walls) items.append(h('button', { class: 'item', onclick: () => paint('wall', c) }, h('div', { class: 'thumb', style: `background:${c}` }), h('b', {}, n), h('small', {}, 'Wall paint')));
}
function renderHire() {
  $('#cat-title').textContent = 'Hire';
  const room = freeRoom();
  $('#cat-hint').textContent = room ? (roomCount(room) ? `A new agent joins the team in ${ROOMS[room].name} with its own desk and shares the room's objects (up to ${ROOM_CAP} agents a room).` : `A new agent moves into ${ROOMS[room].name} with a desk and a file cabinet.`) : `Every room has ${ROOM_CAP} agents. Move an agent out from its details to hire another.`;
  $('#cat-tabs').textContent = '';
  const items = $('#cat-items'); items.textContent = '';
  for (const [k, r] of Object.entries(ROLES)) {
    items.append(h('button', { class: 'item' + (room ? '' : ' dim'), disabled: !room, onclick: () => openOnboarding(k) },
      h('div', { class: 'thumb', style: `background:${r.color};color:#fff`, html: icon('agent', 40) }), h('b', {}, r.name), h('small', {}, r.job)));
  }
}

// ---------------------------------------------------------------- panels
export function openPanel(head, body, foot) {
  const p = $('#panel-inner'); p.textContent = '';
  p.append(head, body, foot || h('span'));
  $('#panel').hidden = false; $('#shade').hidden = false;
  ui.panel = true;
  setTimeout(() => { const f = p.querySelector('.pb input[type=text]:first-child, .pb > label textarea, .pb > label input') || p.querySelector('.pf button.go, .pf button.pri'); f?.focus({ preventScroll: true }); const b = p.querySelector('.pb'); if (b) b.scrollTop = 0; }, 50);
}
export function closePanel() {
  if ($('#panel').hidden) return;
  $('#panel').hidden = true; $('#shade').hidden = true; ui.panel = null; ui.onPanelChange = null; Sfx.play('close');
}
export const head = (title, sub, lead) => h('header', { class: 'ph' }, lead || null, h('div', { style: 'flex:1' }, h('h2', {}, title), sub ? h('div', { class: 'sub' }, sub) : null), h('button', { class: 'x', 'aria-label': 'Close', onclick: closePanel, html: icon('close', 18) }));
export const faceOf = a => h('span', { class: 'face', style: `background:${safeColor(a.color)}` }, (a.name || '?')[0].toUpperCase());

export function openAgent(id, tab = 'overview') {
  const a = state.agents[id]; if (!a) return;
  const ab = abilitiesOf(a), md = moodOf(a.needs);
  const tabs = h('div', { class: 'tabs' });
  const body = h('div', { class: 'pb' });
  const show = t => {
    tab = t; tabs.textContent = '';
    for (const [k, n] of [['overview', 'Overview'], ['work', 'Work'], ['school', 'School'], ['memory', 'Memory']]) tabs.append(h('button', { class: k === t ? 'on' : '', style: k === t ? '' : 'background:#e8e0cd;color:#16303f', onclick: () => show(k) }, n));
    body.textContent = ''; body.append(tabs);
    if (t === 'overview') {
      const needs = h('div', { class: 'grid2' });
      for (const n of NEEDS) { const v = Math.round(a.needs?.[n.id] ?? 70); needs.append(h('div', { class: 'card' }, h('div', { class: 'row' }, ico(n.icon, 18), h('b', {}, `${n.name} ${v}`)), h('p', { class: 'muted' }, n.about))); }
      const abil = h('div', { class: 'chips' });
      for (const k of ABILITY_KINDS) abil.append(h('span', { class: 'chip ' + (ab.kinds.has(k) ? 'ok' : 'off'), title: CATALOG[k].ability }, ico(CATALOG[k].icon, 15), CATALOG[k].name));
      body.append(
        h('dl', { class: 'kv' }, h('dt', {}, 'Job'), h('dd', {}, a.job || ROLES[a.role]?.job), h('dt', {}, 'Platform'), h('dd', {}, `${platformInfo(a.platform || 'claude').name}${(a.platform || 'claude') !== 'claude' ? ' · ' + platformStatus(a.platform).why : ''}`), h('dt', {}, 'Firm limit'), h('dd', {}, a.limit || ROLES[a.role]?.limit), h('dt', {}, 'Mood'), h('dd', {}, `${md.name} (lowest need: ${md.lowNeed.name})`), h('dt', {}, 'Trust'), h('dd', {}, `Rung ${a.trust || 1}: ${trustName(a.trust || 1)}. ${TRUST.find(t => t.rung === (a.trust || 1)).about}.`), h('dt', {}, 'Hired by'), h('dd', {}, `${a.hiredBy || 'You'}, ${ago(a.hiredAt)}`)),
        h('h3', {}, 'Abilities from objects in the room'), abil,
        h('p', { class: 'muted' }, 'Place objects in Buy mode to add abilities. Work orders use whatever is in the room.'),
        a.charter ? h('h3', {}, 'Charter') : null, a.charter ? h('div', { class: 'result' }, a.charter) : null,
        h('h3', {}, 'Needs'), needs);
    }
    if (t === 'work') {
      const os = ordersFor(id).reverse();
      body.append(h('div', { class: 'row' }, h('button', { class: 'btn pri', onclick: () => openNewOrder(id) }, ico('order', 18), 'New work order')));
      if (!os.length) body.append(h('p', { class: 'muted' }, 'No work orders yet.'));
      for (const o of os) body.append(orderCard(o));
    }
    if (t === 'school') body.append(...reportCardBody(id));
    if (t === 'memory') {
      const ks = knowledgeFor(id);
      body.append(h('div', { class: 'row' }, h('button', { class: 'btn pri', onclick: () => openKnowledge(id, true) }, ico('upload', 18), 'Add a document')));
      body.append(h('p', { class: 'muted' }, ab.knowledge ? 'The reference shelf is in the room, so these documents feed every work order.' : 'Place a reference shelf so work orders can use these documents.'));
      for (const k of ks) body.append(knowledgeCard(k, id));
    }
  };
  show(tab);
  openPanel(head(a.name, `${ROLES[a.role]?.name || a.role} in ${ROOMS[a.room]?.name || ''}`, faceOf(a)), body,
    h('footer', { class: 'pf' },
      h('button', { class: 'btn', onclick: () => { if (window.confirmMoveOut === id) { moveOut(id); closePanel(); select(null); tip(`${a.name} moved out`); } else { window.confirmMoveOut = id; tip(roomCount(a.room) > 1 ? 'Press Move out again to confirm. Their desk leaves with them; the room stays for the team.' : 'Press Move out again to confirm. Their room will be cleared.'); } } }, ico('remove', 18), 'Move out'),
      h('button', { class: 'btn', onclick: () => openTalk(id) }, ico('talk', 18), 'Talk'),
      h('button', { class: 'btn pri', onclick: () => openNewOrder(id) }, ico('order', 18), 'Give a work order')));
  ui.onPanelChange = () => { if (state.agents[id]) show(tab); };
}

function orderCard(o) {
  const st = stageOf(o.stage);
  const status = o.status === 'waiting' ? 'Needs you' : o.status === 'done' ? 'Done' : o.status === 'failed' ? 'Stopped' : o.status === 'cancelled' ? 'Cancelled' : o.status === 'queued' ? 'Not started' : st.name;
  return h('button', { class: 'card', style: 'text-align:left;display:flex;gap:10px;align-items:center', onclick: () => openOrder(o.id) },
    h('span', { html: icon(o.type === 'exam' ? 'exam' : o.type === 'study' ? 'study' : st.icon, 26), style: 'color:#1f6f9c' }),
    h('div', { style: 'flex:1' }, h('b', {}, o.title), h('div', { class: 'muted' }, `${status} · ${o.mode === 'managed' ? 'run by ' + (o.by || 'manager') : 'runs on your Claude'} · ${ago(o.updatedAt || o.createdAt)}`)),
    h('span', { class: 'pill' + (o.status === 'waiting' ? ' local' : o.status === 'done' ? ' live' : '') }, Math.round((o.progress || 0) * 100) + '%'));
}
function knowledgeCard(k, agentId) {
  const studyable = agentId && !['lesson', 'result'].includes(k.kind);
  const hasLesson = list('knowledge').some(x => x.kind === 'lesson' && x.sourceId === k.id && (x.agentId === agentId));
  return h('div', { class: 'card' },
    h('div', { class: 'row' }, ico(k.kind === 'result' ? 'done' : k.kind === 'plan' ? 'board' : k.kind === 'lesson' ? 'study' : 'knowledge', 18), h('b', { style: 'flex:1' }, k.title), h('span', { class: 'pill' }, k.text ? `${Math.round(k.text.length / 1000)}k chars` : 'file'), k.kind === 'lesson' ? h('span', { class: 'pill live' }, 'Lesson') : k.studied ? h('span', { class: 'pill live' }, 'Studied') : null),
    h('p', { class: 'muted' }, `${k.by ? 'From ' + k.by + ' · ' : ''}${ago(k.createdAt || k.updatedAt)}${hasLesson ? ' · has a lesson' : ''}`),
    h('div', { class: 'row' }, h('button', { class: 'btn', onclick: () => openDoc(k) }, 'Read'),
      studyable ? h('button', { class: 'btn', title: `A lesson, glossary and 10-question quiz from this document. About ${SCHOOL_RULES.studyCalls} Claude calls.`, onclick: () => startStudy(agentId, k.id) }, ico('study', 16), 'Study this') : null,
      h('button', { class: 'btn', onclick: () => { remove('knowledge', k.id); tip('Document removed'); } }, ico('remove', 16), 'Remove')));
}
function startStudy(agentId, kid) {
  try {
    const a = state.agents[agentId], b = budget();
    if (b.limit - b.used < SCHOOL_RULES.studyCalls) { tip(`Studying takes about ${SCHOOL_RULES.studyCalls} Claude calls and the monthly budget has ${Math.max(0, b.limit - b.used)} left. Raise it from the funds counter.`, 5000); return; }
    const id = createStudy(agentId, kid);
    Sfx.play('page'); openOrder(id); runOrder(id);
    notify({ title: `${a.name} is studying`, text: `About ${SCHOOL_RULES.studyCalls} Claude calls: a lesson, a quiz and a review.`, sound: null });
  } catch (e) { tip(e.message); }
}

// ---------------------------------------------------------------- the School: report card
export function openReportCard(agentId) {
  const a = state.agents[agentId]; if (!a) return;
  const body = h('div', { class: 'pb' });
  const draw = () => { body.textContent = ''; body.append(...reportCardBody(agentId)); };
  draw();
  openPanel(head('Report card', `${a.name} · Simgentic School, K-12`, faceOf(a)), body,
    h('footer', { class: 'pf' }, h('button', { class: 'btn', onclick: () => openKnowledge(agentId) }, ico('study', 18), 'College: study a document'), h('button', { class: 'btn pri', onclick: closePanel }, 'Close')));
  ui.onPanelChange = coll => { if (['grades', 'orders', 'agents', 'objects'].includes(coll) && state.agents[agentId]) draw(); };
}
function reportCardBody(agentId) {
  const a = state.agents[agentId], g = gradesOf(agentId), ab = abilitiesOf(a), b = budget();
  const left = Math.max(0, b.limit - b.used), cost = SCHOOL_RULES.examCalls;
  const out = [];
  if (g.diploma) out.push(h('div', { class: 'card dipcard' }, h('span', { html: icon('diploma', 40) }), h('div', { style: 'flex:1' }, h('b', {}, 'K-12 diploma'), h('div', { class: 'muted' }, `Earned ${fmtDate(g.diploma.at)}. It hangs on the wall in ${ROOMS[a.room]?.name || 'the room'}.`)),
    (a.trust || 1) < 2 ? h('button', { class: 'btn go', onclick: () => setTrust(agentId, 2) }, ico('promote', 18), 'Promote to rung 2') : h('span', { class: 'pill live' }, 'Rung 2')));
  else out.push(h('p', { class: 'muted' }, `Pass all four subjects (${Math.round(PASS_MARK * 100)}% each) for a diploma. A diploma is recommended before promotion to rung 2, not required. Each exam is ${PER_SITTING} fixed questions graded by the independent reviewer, about ${cost} Claude calls.`));
  const open = list('orders').find(o => o.agentId === agentId && o.type === 'exam' && !['done', 'cancelled', 'failed'].includes(o.status));
  if (open) out.push(h('button', { class: 'card', style: 'text-align:left;border:2px solid #60a5fa', onclick: () => openOrder(open.id) }, h('b', {}, `Sitting ${open.title}`), h('div', { class: 'muted' }, `${stageOf(open.stage).label} · tap to watch`)));
  const tbl = h('div', { class: 'reportcard' });
  for (const s of SUBJECTS) {
    const r = g.subjects?.[s.id] || {}, sit = canSit(agentId, s.id);
    const status = r.passed ? 'Passed' : r.attempts ? (r.retakeReady ? 'Ready to retake' : 'Study, then retake') : 'Not taken';
    const cls = r.passed ? 'ok' : r.attempts ? 'no' : '';
    const act = sit.study
      ? h('button', { class: 'btn', onclick: () => { ui.game.studyForRetake(agentId); closePanel(); tip(`${a.name} is heading to a reference shelf to study`); } }, ico('study', 16), 'Study')
      : h('button', { class: 'btn' + (r.passed ? '' : ' go'), disabled: !sit.ok || left < cost, title: !sit.ok ? sit.why : left < cost ? `Needs about ${cost} calls; ${left} left this month` : `About ${cost} Claude calls`, onclick: () => startExam(agentId, s.id) }, ico('exam', 16), r.passed ? 'Resit' : r.attempts ? 'Retake' : 'Take exam');
    tbl.append(h('div', { class: 'rc-row ' + cls },
      h('span', { class: 'rc-ico', html: icon(s.icon, 24) }),
      h('div', { class: 'rc-sub' }, h('b', {}, s.name), h('small', {}, s.about)),
      h('div', { class: 'rc-score' }, h('b', {}, r.attempts ? `${Math.round((r.best || 0) * 100)}%` : '—'), h('small', {}, r.attempts ? `best of ${r.attempts}` : '')),
      h('span', { class: 'rc-stamp ' + cls }, status), act));
  }
  out.push(tbl);
  out.push(h('p', { class: 'muted' }, ab.research ? 'The research terminal is in the room, so Research exams can include web questions.' : 'No research terminal in the room, so Research exams use only the material given.'));
  const ex = list('orders').filter(o => o.agentId === agentId && o.type === 'exam' && o.status === 'done').sort((x, y) => (y.doneAt || '').localeCompare(x.doneAt || '')).slice(0, 6);
  if (ex.length) out.push(h('h3', {}, 'Past exams'), ...ex.map(orderCard));
  const lessons = knowledgeFor(agentId).filter(k => k.kind === 'lesson');
  out.push(h('h3', {}, `College lessons (${lessons.length})`), lessons.length ? h('div', {}, lessons.map(k => knowledgeCard(k, agentId))) : h('p', { class: 'muted' }, 'Use "Study this" on any shelf document to turn it into a lesson and a quiz.'));
  return out;
}
const fmtDate = iso => { try { return new Date(iso).toLocaleDateString([], { month: 'short', day: 'numeric' }); } catch { return ''; } };
function startExam(agentId, subject) {
  try {
    const b = budget(), cost = SCHOOL_RULES.examCalls;
    if (b.limit - b.used < cost) { tip(`An exam takes about ${cost} Claude calls and the monthly budget has ${Math.max(0, b.limit - b.used)} left.`, 5000); return; }
    const id = createExam(agentId, subject);
    Sfx.play('schoolbell'); runOrder(id); openOrder(id);
  } catch (e) { tip(e.message); }
}
async function openDoc(k) {
  const text = await docText(k);
  const r = h('div', { class: 'result', style: 'max-height:none' }); renderMarkdown(text, r);
  const cp = h('button', { class: 'btn', onclick: e => copy(text, e.currentTarget) }, ico('copy', 16), 'Copy');
  openPanel(head(k.title, k.kind === 'result' ? 'Filed result' : 'Document'), h('div', { class: 'pb' }, r), h('footer', { class: 'pf' }, cp, h('button', { class: 'btn pri', onclick: closePanel }, 'Close')));
}

export function openNewOrder(agentId) {
  const a = state.agents[agentId]; if (!a) return;
  const ab = abilitiesOf(a);
  const title = h('input', { type: 'text', id: 'wo-title', placeholder: 'Short name, like "Plan the school building"', maxlength: 120 });
  const req = h('textarea', { id: 'wo-req', placeholder: 'Say what you need. The agent repeats the goal back before it starts.' });
  const checks = h('textarea', { id: 'wo-checks', style: 'min-height:70px', placeholder: 'Optional checks, one per line. Example: Lists every step with an owner' });
  const mode = h('select', { id: 'wo-mode' }, h('option', { value: 'here' }, 'Run it here on my Claude'), h('option', { value: 'managed' }, 'Leave it for my AI manager to run'));
  const stages = stagesFor(a).map(s => stageOf(s).name).join(' → ');
  openPanel(head('Work order', `for ${a.name}`, faceOf(a)), h('div', { class: 'pb' },
    h('label', { class: 'f' }, 'What do you need?', req),
    h('label', { class: 'f' }, 'Title', title),
    h('label', { class: 'f' }, 'Checks', checks),
    h('label', { class: 'f' }, 'Who does the work', mode),
    h('div', { class: 'card' }, h('b', {}, 'With this room: '), stages,
      h('div', { class: 'chips', style: 'margin-top:8px' }, ...ABILITY_KINDS.map(k => h('span', { class: 'chip ' + (ab.kinds.has(k) ? 'ok' : 'off') }, CATALOG[k].name))))),
  h('footer', { class: 'pf' }, h('button', { class: 'btn', onclick: closePanel }, 'Cancel'), h('button', { class: 'btn go', onclick: () => {
    const r = req.value.trim(); if (!r) { tip('Say what you need first'); req.focus(); return; }
    const id = createOrder(agentId, { title: title.value.trim() || r.split(/[.\n]/)[0].slice(0, 70), request: r, checks: checks.value.split('\n').map(s => s.trim()).filter(Boolean), mode: mode.value });
    patch('agents', agentId, { needs: { ...(a.needs || {}), teamwork: Math.min(100, (a.needs?.teamwork ?? 70) + 10) } });
    Sfx.play('stage'); openOrder(id);
    if (mode.value === 'here') runOrder(id);
  } }, ico('send', 18), 'Hand it over')));
}

export function openOrder(id) {
  const render = () => {
    const o = state.orders[id]; if (!o) return closePanel();
    const a = state.agents[o.agentId] || { name: 'Agent', color: '#64748b' };
    const order = flowOf(o);
    const curI = order.indexOf(o.stage);
    const avail = o.type ? order : stagesFor(a);
    const track = h('div', { class: 'track' }, order.map(stageOf).map((s, i) => h('div', { class: 'st ' + (!avail.includes(s.id) && o.mode === 'here' ? 'skip' : o.status === 'done' || i < curI ? 'done' : i === curI ? 'cur' : '') }, h('i', { html: icon(s.icon, 18) }), s.name)));
    const body = h('div', { class: 'pb' }, track);
    const foot = h('footer', { class: 'pf' });
    // waiting box
    if (o.status === 'waiting') {
      const note = h('input', { type: 'text', placeholder: 'Optional note for the agent', id: 'wait-note' });
      const box = h('div', { class: 'card', style: 'border:2px solid #f6b93b;background:#fff7e3' });
      const qs = openQuestions().filter(q => q.orderId === id);
      if (o.waiting === 'restate' && qs.length) box.append(h('h3', {}, `${a.name} has ${qs.length > 1 ? qs.length + ' questions' : 'a question'} before starting`), h('p', { class: 'muted' }, `Goal as restated: ${o.restate?.goal || ''}`), h('p', { class: 'muted' }, 'Answer by typing or with the mic. The order goes on once every question is answered, with your answers as its note. Answering never accepts a result.'),
        ...qs.map(q => questionCard(q, { compact: true })), h('div', { class: 'row', style: 'margin-top:8px' }, h('button', { class: 'btn', onclick: () => answer(id, 'restate', 'cancel') }, 'Cancel the order')));
      else if (o.waiting === 'restate') box.append(h('h3', {}, 'Is this the goal?'), h('p', {}, o.restate?.goal || ''), o.restate?.assumptions?.length ? h('ul', {}, o.restate.assumptions.map(x => h('li', {}, x))) : null, note,
        h('div', { class: 'row', style: 'margin-top:8px' }, h('button', { class: 'btn go', onclick: () => answer(id, 'restate', 'go', note.value) }, ico('check', 18), 'Yes, go ahead'), h('button', { class: 'btn', onclick: () => answer(id, 'restate', 'cancel') }, 'Cancel the order')));
      else if (o.waiting === 'premise') box.append(h('h3', {}, 'The premise check found a flaw'), h('ul', {}, (o.premise?.issues || []).map(x => h('li', {}, x))), note,
        h('div', { class: 'row', style: 'margin-top:8px' }, h('button', { class: 'btn go', onclick: () => answer(id, 'premise', 'go', note.value) }, 'Go ahead anyway'), h('button', { class: 'btn', onclick: () => answer(id, 'premise', 'cancel') }, 'Cancel the order')));
      else if (o.type === 'onboard') box.append(h('h3', {}, 'A drafted agent wants to join'), h('p', { class: 'muted' }, 'Nothing is hired or connected until you accept. This is the one approval for this agent.'),
        h('div', { class: 'row', style: 'margin-top:8px' }, h('button', { class: 'btn go', onclick: async () => { try { await answer(id, 'approve', 'accept'); Sfx.play('hire'); } catch (e) { tip(e.message); } } }, ico('hire', 18), 'Accept and hire'), h('button', { class: 'btn', onclick: () => answer(id, 'approve', 'cancel') }, 'Decline')));
      else if (o.type === 'action') box.append(h('h3', {}, 'A one-way step, drafted only'), h('p', { class: 'muted' }, 'Simgentic never carries these out. If you approve, the step is yours to do yourself.'),
        h('div', { class: 'row', style: 'margin-top:8px' }, h('button', { class: 'btn go', onclick: () => answer(id, 'approve', 'accept') }, ico('approve', 18), 'Approve (I\'ll do it)'), h('button', { class: 'btn', onclick: () => answer(id, 'approve', 'cancel') }, 'Decline')));
      else box.append(h('h3', {}, 'Needs your approval'), h('p', { class: 'muted' }, o.review?.checks?.length ? (o.review.checks.every(c => c.pass) ? 'Passed every check. Accept it to file it.' : 'Some checks failed. You can accept it as is or send it back.') : 'This work was not independently reviewed.'), note,
        h('div', { class: 'row', style: 'margin-top:8px' }, h('button', { class: 'btn go', onclick: () => answer(id, 'approve', 'accept') }, ico('approve', 18), 'Accept'), h('button', { class: 'btn', onclick: () => answer(id, 'approve', 'back', note.value) }, ico('restate', 18), 'Send back'), h('button', { class: 'btn', onclick: () => answer(id, 'approve', 'cancel') }, 'Cancel')));
      body.append(box);
    }
    if (o.status === 'failed') body.append(h('div', { class: 'card', style: 'border:2px solid #ef5b5b' }, h('b', {}, 'Stopped: '), o.error || 'something went wrong'));
    body.append(h('div', { class: 'card' }, h('b', {}, 'Request'), h('p', { style: 'white-space:pre-wrap' }, o.request || ''), o.estCalls && o.mode === 'here' ? h('p', { class: 'muted' }, `Costs about ${o.estCalls} Claude calls on the funds counter.`) : null));
    if (o.type === 'exam' && o.status !== 'done') body.append(h('h3', {}, 'Questions'), h('ol', { class: 'qlist' }, (o.questions || []).map(q => h('li', {}, q.q))));
    if (o.type === 'exam' && o.status === 'done') body.append(h('div', { class: 'row' }, h('button', { class: 'btn pri', onclick: () => openReportCard(o.agentId) }, ico('school', 18), 'Report card')));
    if (o.restate?.goal && o.waiting !== 'restate') body.append(h('div', { class: 'card' }, h('b', {}, 'Goal as restated: '), o.restate.goal));
    if (o.checks?.length && !o.review?.checks?.length) body.append(h('h3', {}, 'Checks'), h('div', { class: 'chips' }, o.checks.map(c => h('span', { class: 'chip' }, c))));
    if (o.review?.checks?.length) body.append(h('h3', {}, `Review${o.review.by ? ' by ' + o.review.by : ''}`), h('div', { class: 'checks' }, o.review.checks.map(c => h('div', { class: 'chk ' + (c.pass ? 'ok' : 'no') }, h('span', { html: icon(c.pass ? 'check' : 'cross', 20) }), h('div', {}, h('b', {}, c.name), c.why ? h('div', { class: 'muted' }, c.why) : null)))));
    if (o.result?.text) {
      const r = h('div', { class: 'result', id: 'order-result' }); renderMarkdown(o.result.text, r);
      body.append(h('div', { class: 'row' }, h('h3', { style: 'flex:1' }, 'Result'), h('button', { class: 'btn', onclick: e => copy(o.result.text, e.currentTarget) }, ico('copy', 16), 'Copy')), r);
      if (o.result.sources?.length) body.append(h('div', { class: 'muted' }, 'Sources: ', ...o.result.sources.slice(0, 8).filter(s => /^https:\/\//.test(s.url)).map(s => h('a', { href: s.url, target: '_blank', rel: 'noopener noreferrer', style: 'margin-right:8px' }, s.title || s.url))));
    } else if (ui.stream?.[id]) {
      const r = h('div', { class: 'result', id: 'order-stream' }); renderMarkdown(ui.stream[id], r);
      body.append(h('h3', {}, 'Writing…'), r);
    }
    body.append(h('h3', {}, 'Log'), h('div', { class: 'events' }, [...(o.events || [])].reverse().map(e => h('div', { class: 'ev' }, h('time', {}, fmtTime(e.t)), h('div', {}, h('b', {}, (e.by || '') + ' '), e.note)))));
    // footer
    const live = isRunningHere(id);
    const stale = o.status === 'working' && !live && o.runner !== RUN_ID && (Date.now() - new Date(o.updatedAt).getTime() > 90000);
    if (o.mode === 'here' && (o.status === 'queued' || o.status === 'failed' || (o.runner === RUN_ID && o.status === 'working' && !live) || stale)) foot.append(h('button', { class: 'btn go', onclick: () => runOrder(id, o.status === 'queued' ? {} : { from: o.stage }) }, ico('play', 18), o.status === 'queued' ? 'Start' : 'Resume'));
    if (!['done', 'cancelled'].includes(o.status)) foot.append(h('button', { class: 'btn', onclick: () => cancelOrder(id) }, 'Cancel order'));
    foot.append(h('button', { class: 'btn pri', onclick: closePanel }, 'Close'));
    const onP = a.platform && a.platform !== 'claude' ? platformInfo(a.platform).name : null;
    const sub = `${a.name} · ${o.mode === 'managed' ? 'run by ' + (o.by || 'your manager') : onP ? `runs on ${onP} (reviewed on Claude)` : 'runs on your Claude'}${o.calls ? ' · ' + o.calls + (onP ? ' calls' : ' Claude calls') : ''}`;
    openPanel(head(o.title, sub, faceOf(a)), body, foot);
    ui.onPanelChange = (coll, cid) => { if ((coll === 'orders' && (cid === id || !cid)) || (coll === 'questions' && !document.activeElement?.closest?.('.qcard'))) { const keep = $('.pb')?.scrollTop; render(); if (keep) $('.pb').scrollTop = keep; } };
    ui.onStream = oid => { if (oid !== id) return; const s = $('#order-stream'); if (s) renderMarkdown(ui.stream[id], s); else if (!state.orders[id]?.result) render(); };
  };
  render();
}

function openApprovals() {
  const ws = list('orders').filter(o => o.status === 'waiting');
  openPanel(head('Approvals waiting', `${ws.length} at the front counter`), h('div', { class: 'pb' }, ws.length ? ws.map(orderCard) : h('p', { class: 'muted' }, 'Nothing is waiting for you.')), h('footer', { class: 'pf' }, h('button', { class: 'btn pri', onclick: closePanel }, 'Close')));
}
function openFiled(agentId) {
  const ks = knowledgeFor(agentId).filter(k => k.kind === 'result');
  const done = ordersFor(agentId).filter(o => o.status === 'done').reverse();
  openPanel(head('File cabinet', `${done.length} finished work orders`), h('div', { class: 'pb' }, done.length ? done.map(orderCard) : h('p', { class: 'muted' }, 'Nothing filed yet.'), ks.length ? h('h3', {}, 'Filed results') : null, ks.map(k => knowledgeCard(k))), h('footer', { class: 'pf' }, h('button', { class: 'btn pri', onclick: closePanel }, 'Close')));
}
function openObjectInfo(kind, objectId) {
  const c = CATALOG[kind] || { name: 'Front counter', ability: 'Where agents wait when work needs your approval. Click it to see everything waiting.' };
  const o = objectId && state.objects[objectId];
  openPanel(head(c.name, o ? `In ${ROOMS[o.room]?.name}${o.by ? ' · placed by ' + o.by : ''}` : 'Lobby fixture'), h('div', { class: 'pb' },
    h('div', { class: 'row' }, h('span', { html: icon(c.icon || 'approve', 44), style: 'color:#1f6f9c' }), h('p', { style: 'flex:1;font-size:16px' }, c.ability)),
    c.station ? h('p', { class: 'muted' }, `Station for: ${c.station.map(s => stageOf(s).name).join(', ')}.`) : null,
    o?.note ? h('div', { class: 'card' }, h('b', {}, 'Note: '), o.note) : null), h('footer', { class: 'pf' }, h('button', { class: 'btn pri', onclick: closePanel }, 'Close')));
}

export function openKnowledge(agentId, adding = false) {
  const a = state.agents[agentId]; if (!a) return;
  const title = h('input', { type: 'text', id: 'k-title', placeholder: 'Document title', maxlength: 120 });
  const text = h('textarea', { id: 'k-text', placeholder: 'Paste text or Markdown here, or choose a file below' });
  const file = h('input', { type: 'file', accept: '.md,.txt,.markdown,.csv,.json,text/*', onchange: async e => { const f = e.target.files[0]; if (!f) return; if (f.size > 400000) { tip('That file is over 400 KB. Paste the part the agent needs.'); return; } text.value = await f.text(); if (!title.value) title.value = f.name.replace(/\.[^.]+$/, ''); } });
  const ks = knowledgeFor(agentId);
  openPanel(head('Knowledge', `${a.name}'s reference shelf`, faceOf(a)), h('div', { class: 'pb' },
    h('p', { class: 'muted' }, abilitiesOf(a).knowledge ? 'Documents here feed every work order and chat.' : 'Place a reference shelf in the room so work orders can use these.'),
    h('label', { class: 'f' }, 'Title', title), h('label', { class: 'f' }, 'Text', text), h('label', { class: 'f' }, 'Or load a text file', file),
    ks.length ? h('h3', {}, `On the shelf (${ks.length})`) : null, ks.map(k => knowledgeCard(k, agentId))),
  h('footer', { class: 'pf' }, h('button', { class: 'btn', onclick: closePanel }, 'Close'), h('button', { class: 'btn go', onclick: () => {
    if (!text.value.trim()) { tip('Add some text first'); return; }
    put('knowledge', uid('k'), { agentId, kind: 'doc', title: title.value.trim() || 'Untitled', text: text.value.slice(0, 200000), by: 'You', studied: false, createdAt: nowIso() });
    Sfx.play('place'); tip('Added to the shelf'); openKnowledge(agentId);
  } }, ico('upload', 18), 'Add to shelf')));
  if (adding) setTimeout(() => text.focus(), 80);
}

export function openTalk(agentId) {
  const a = state.agents[agentId]; if (!a) return;
  const hist = (ui.chats ||= {})[agentId] ||= [];
  const log = h('div', { class: 'chat' });
  const draw = () => { log.textContent = ''; if (!hist.length) log.append(h('p', { class: 'muted' }, `Say hello to ${a.name}. Chats use your Claude.`)); for (const m of hist) log.append(h('div', { class: 'msg ' + (m.role === 'user' ? 'me' : 'them') }, m.content)); log.parentElement && (log.parentElement.scrollTop = 1e6); };
  const input = h('input', { type: 'text', id: 'talk-input', placeholder: `Message ${a.name}`, maxlength: 2000 });
  const send = async () => {
    const t = input.value.trim(); if (!t) return; input.value = '';
    hist.push({ role: 'user', content: t }); draw(); Sfx.play('click');
    ui.game.setPose(agentId, 'talk', 6);
    try { if (!a.platform || a.platform === 'claude') spendCall(); const r = await talk(a, hist); hist.push({ role: 'assistant', content: r.text }); Sfx.play('notify'); }
    catch (e) { hist.push({ role: 'assistant', content: `(I couldn't answer: ${e?.message || e?.code || 'error'})` }); }
    patch('agents', agentId, { needs: { ...(state.agents[agentId].needs || {}), teamwork: Math.min(100, (state.agents[agentId].needs?.teamwork ?? 70) + 4) } });
    draw();
  };
  input.addEventListener('keydown', e => { if (e.key === 'Enter') send(); });
  const body = h('div', { class: 'pb' }, log);
  openPanel(head(`Talk with ${a.name}`, ROLES[a.role]?.name, faceOf(a)), body, h('footer', { class: 'pf', style: 'flex-wrap:nowrap' }, input, h('button', { class: 'btn pri', onclick: send }, ico('send', 18), 'Send')));
  draw();
}

async function askStatus(id) {
  const a = state.agents[id];
  ui.game.setPose(id, 'talk', 5);
  notify({ title: `${a.name} is thinking…`, text: 'Asking how it’s going', sound: 'ai', ttl: 2500 });
  try { if (!a.platform || a.platform === 'claude') spendCall(); const t = await statusUpdate(a); notify({ title: a.name, text: t, kind: 'good', ttl: 12000 }); }
  catch (e) { notify({ title: `${a.name} couldn't answer`, text: e?.message || String(e), kind: 'bad' }); }
}
function setTrust(id, rung) {
  // A diploma is recommended before rung 2, not required (Mr. Pena's call): say so once, then promote.
  if (rung > 1 && !hasDiploma(id) && window.confirmPromote !== id) { window.confirmPromote = id; tip(`${state.agents[id].name} has no K-12 diploma yet. One is recommended before rung 2. Press Promote again to go ahead anyway.`, 6000); return; }
  window.confirmPromote = null;
  patch('agents', id, { trust: rung }); Sfx.play(rung > 1 ? 'success' : 'click');
  notify({ title: rung > 1 ? 'Promoted' : 'Demoted', text: `${state.agents[id].name} is now at rung ${rung}: ${trustName(rung)}.`, kind: 'good', sound: null });
}

export function openFunds() {
  const b = budget();
  const lim = h('input', { type: 'text', id: 'fund-limit', value: String(b.limit), inputmode: 'numeric' });
  const kind = backendKind();
  openPanel(head('Claude usage', 'This month'), h('div', { class: 'pb' },
    h('div', { class: 'grid2' }, h('div', { class: 'card' }, h('b', { style: 'font-size:28px' }, String(b.used)), h('div', { class: 'muted' }, 'Claude calls this month')), h('div', { class: 'card' }, h('b', { style: 'font-size:28px' }, String(Math.max(0, b.limit - b.used))), h('div', { class: 'muted' }, 'calls left in your monthly budget'))),
    h('p', {}, kind === 'claude' ? 'On claude.ai, agents use your own Claude plan through this page. Each stage of a work order is one call; a full order with every object is about four to six calls.' : kind === 'api' ? 'Agents call the Claude API with your key. Your provider bills you directly.' : kind === 'server' ? 'Agents call Claude through this site’s server, which keeps the key; the site owner’s account is billed. Up to 200 calls a day.' : 'No AI is connected, so practice mode runs with scripted answers.'),
    h('p', { class: 'muted' }, `This session: ${usage.calls} calls, about ${Math.round(usage.chars / 4).toLocaleString()} tokens of replies (rough estimate).`),
    h('label', { class: 'f' }, 'Monthly call budget (agents warn you past it)', lim)),
  h('footer', { class: 'pf' }, h('button', { class: 'btn pri', onclick: () => { const n = Math.max(1, Math.min(5000, parseInt(lim.value, 10) || 50)); patch('office', 'main', { budget: { ...b, limit: n } }); closePanel(); } }, 'Save')));
}

export function openManager() {
  const draw = () => {
    const mgrs = list('managers').sort((a, b) => (b.lastSeen || '').localeCompare(a.lastSeen || ''));
    const feed = list('feed').sort((a, b) => (b.t || '').localeCompare(a.t || '')).slice(0, 25);
    const cmd = h('textarea', { id: 'mgr-cmd', style: 'font-family:ui-monospace,monospace;font-size:13px;min-height:120px', placeholder: '{"manager":"Claude","commands":[{"do":"checkin","status":"Hello"}]}' });
    const out = h('pre', { class: 'code', hidden: true });
    const manual = h('div', { class: 'result', style: 'max-height:260px' }); renderMarkdown(MANUAL, manual);
    const body = h('div', { class: 'pb' },
      h('div', { class: 'row' }, h('span', { class: 'pill ' + (conn.mode === 'shared' ? 'live' : 'local') }, conn.mode === 'shared' ? 'Shared store: managers can drive this office' : 'Local office: managers send commands'), conn.error ? h('span', { class: 'pill' }, 'Store: ' + conn.error) : null),
      h('p', {}, 'Managers are AI assistants, like Claude, that run the work and use this office to show you what they are doing. They hire and outfit agents, load their knowledge, move work orders through each stage, and stop at the counter when you need to decide.'),
      h('h3', {}, 'Managers'), mgrs.length ? h('div', { class: 'grid2' }, mgrs.map(m => h('div', { class: 'card' }, h('div', { class: 'row' }, ico('manager', 18), h('b', {}, m.name || m.id)), h('div', { class: 'muted' }, `${m.kind || 'AI manager'} · last check-in ${ago(m.lastSeen)}`), m.status ? h('p', { style: 'margin-top:6px' }, m.status) : null))) : h('p', { class: 'muted' }, 'No manager has checked in yet.'),
      h('h3', {}, 'Recent activity'), h('div', { class: 'events' }, feed.length ? feed.map(f => h('div', { class: 'ev' }, h('time', {}, fmtTime(f.t)), h('div', {}, f.text))) : h('p', { class: 'muted' }, 'Nothing yet.')),
      h('h3', {}, 'Commands'), h('p', { class: 'muted' }, 'Paste a command block from your manager.'), cmd, out,
      h('div', { class: 'row' }, h('button', { class: 'btn go', onclick: () => { try { const log = applyCommands(cmd.value); out.hidden = false; out.textContent = log.join('\n'); Sfx.play('place'); } catch (e) { out.hidden = false; out.textContent = 'Could not read that: ' + e.message; Sfx.play('error'); } } }, 'Apply commands'),
        h('button', { class: 'btn', onclick: e => copy(MANUAL, e.currentTarget) }, ico('copy', 16), 'Copy the manager guide')),
      h('h3', {}, 'How a manager drives this office'), manual);
    openPanel(head('Managers', 'Who runs the work'), body, h('footer', { class: 'pf' }, h('button', { class: 'btn pri', onclick: closePanel }, 'Close')));
    ui.onPanelChange = (coll) => { if (coll === 'managers' || coll === 'feed') { if (!document.activeElement?.closest('#mgr-cmd')) draw(); } };
  };
  draw();
}

export function openSettings() {
  const g = ui.game;
  const q = h('select', { id: 's-quality' }, ['low', 'medium', 'high'].map(v => h('option', { value: v, selected: g.quality === v }, v[0].toUpperCase() + v.slice(1))));
  const walls = h('select', { id: 's-walls' }, [['cut', 'Cutaway'], ['up', 'Walls up'], ['down', 'Walls down']].map(([v, n]) => h('option', { value: v, selected: g.world.wallMode === v }, n)));
  const clock = h('select', { id: 's-clock' }, [['game', 'Game time (speed buttons move the clock)'], ['real', 'Real time (agents keep your hours)']].map(([v, n]) => h('option', { value: v, selected: g.clockMode === v }, n)));
  const vol = h('input', { type: 'range', id: 's-vol', min: 0, max: 100, value: Math.round(g.settings.vol * 100) });
  const music = h('input', { type: 'checkbox', id: 's-music', checked: g.settings.music });
  const amb = h('input', { type: 'checkbox', id: 's-amb', checked: g.settings.amb });
  const fps = h('input', { type: 'checkbox', id: 's-fps', checked: g.settings.fps });
  const kind = backendKind();
  const key = h('input', { type: 'password', id: 's-api-key', autocomplete: 'off', placeholder: getKey() ? 'Key saved in this browser' : 'sk-ant-…' });
  const base = h('input', { type: 'url', id: 's-api-base', value: getBase(), placeholder: 'Default: Anthropic API' });
  const imp = h('textarea', { id: 's-import', style: 'min-height:60px;font-family:ui-monospace,monospace;font-size:12px', placeholder: 'Paste an exported office here to load it' });
  openPanel(head('Settings', `Simgentic ${VERSION}`), h('div', { class: 'pb' },
    h('h3', {}, 'Graphics'), h('div', { class: 'grid2' }, h('label', { class: 'f' }, 'Quality', q), h('label', { class: 'f' }, 'Walls', walls)),
    h('label', { class: 'row', style: 'font-weight:700' }, fps, 'Show frame rate'),
    h('p', { class: 'muted' }, 'The game lowers its resolution by itself if the frame rate drops below 60.'),
    h('h3', {}, 'Time'), h('label', { class: 'f' }, 'Clock', clock),
    h('h3', {}, 'Sound'), h('label', { class: 'f' }, 'Volume', vol), h('label', { class: 'row', style: 'font-weight:700' }, music, 'Music'), h('label', { class: 'row', style: 'font-weight:700' }, amb, 'Ambience'),
    h('h3', {}, 'Claude'),
    h('p', {}, kind === 'claude' ? 'Connected through claude.ai: agents use your own Claude plan. No key needed.' : kind === 'api' ? 'Using your API key, stored only in this browser.' : kind === 'server' ? 'Connected through this site’s server, which keeps the key. Web search isn’t available this way.' : 'Not connected: practice mode. On claude.ai this connects by itself; elsewhere add an Anthropic API key.'),
    kind !== 'claude' ? h('label', { class: 'f' }, 'Anthropic API key (kept only in this browser)', key) : null,
    kind !== 'claude' ? h('label', { class: 'f' }, 'API address (optional, for a proxy)', base) : null,
    platformSettings(),
    accountSettings(),
    h('h3', {}, 'Office data'),
    h('p', { class: 'muted' }, conn.mode === 'shared' ? 'This office is saved in the page’s shared store, where your managers can see it.' : conn.mode === 'server' ? `This office is saved to your account, @${net.me?.handle}.` : 'This office is saved in this browser only.'),
    h('div', { class: 'row' }, h('button', { class: 'btn', onclick: e => copy(exportJson(), e.currentTarget) }, ico('copy', 16), 'Copy office as JSON'),
      conn.mode === 'local' ? h('button', { class: 'btn warn', onclick: e => { if (e.currentTarget.dataset.sure) { resetLocal(); closePanel(); tip('Office cleared'); } else { e.currentTarget.dataset.sure = 1; e.currentTarget.textContent = 'Press again to clear'; } } }, 'Clear office') : null),
    imp, h('button', { class: 'btn', onclick: () => { try { importJson(imp.value); tip('Office loaded'); closePanel(); } catch (e) { tip('That isn’t an exported office'); } } }, 'Load pasted office')),
  h('footer', { class: 'pf' }, h('button', { class: 'btn pri', onclick: async () => {
    g.settings.vol = vol.value / 100; g.settings.music = music.checked; g.settings.amb = amb.checked; g.settings.fps = fps.checked;
    g.applySettings({ quality: q.value, walls: walls.value, clock: clock.value });
    if (key.value.trim()) setKey(key.value.trim());
    if (kind !== 'claude') setBase(base.value.trim());
    await getBackend(); closePanel(); refreshHud();
  } }, 'Save')));
}

// 0.5: your account on the public Simgentic site. Nothing here on claude.ai.
function accountSettings() {
  if (!net.onServer) return null;
  const box = h('div', { id: 's-account' }, h('h3', {}, 'Your account'));
  if (!net.me) {
    box.append(h('p', {}, 'You’re playing as a guest, so this office is saved in this browser only. Sign in to save it to your account and get your own WebID.'),
      h('div', { class: 'row' }, h('a', { class: 'btn pri', href: signInUrl() }, 'Sign in'), h('a', { class: 'btn', href: '/signup' }, 'Create an account')));
    return box;
  }
  const m = net.me;
  const find = h('input', { type: 'text', id: 's-find', placeholder: 'handle', autocomplete: 'off', spellcheck: 'false', maxlength: 24 });
  box.append(h('p', {}, `Signed in as ${m.displayName} (@${m.handle}).`),
    h('label', { class: 'f' }, 'Your WebID', h('div', { class: 'row' }, h('code', { style: 'flex:1;overflow-wrap:anywhere;user-select:text' }, m.webId), h('button', { class: 'btn', onclick: e => copy(m.webId, e.currentTarget) }, ico('copy', 16), 'Copy'))),
    h('div', { class: 'row' }, h('a', { class: 'btn', href: '/account' }, 'Account settings'), h('a', { class: 'btn', href: `/id/${m.handle}`, target: '_blank', rel: 'noopener' }, 'Your profile'), h('button', { class: 'btn', onclick: () => signOut() }, 'Sign out')));
  if (conn.localWaiting && localCount() > 0) {
    box.append(h('p', { class: 'muted' }, `This browser also has an office saved from before you signed in (${localCount()} items). It stays here until you choose.`),
      h('button', { class: 'btn warn', onclick: async e => {
        const b = e.currentTarget;
        if (!b.dataset.sure) { b.dataset.sure = 1; b.textContent = 'Press again: this replaces the office in your account'; return; }
        b.disabled = true; b.textContent = 'Moving…';
        try { const n = await moveLocalToAccount(); tip(`Moved ${n} items to your account`); closePanel(); }
        catch (err) { b.disabled = false; b.textContent = 'Try again'; tip(err.message); }
      } }, 'Use this browser’s office in my account'));
  }
  box.append(h('label', { class: 'f' }, 'Look someone up by handle', h('div', { class: 'row' }, find, h('button', { class: 'btn', onclick: () => {
    const v = find.value.trim().toLowerCase();
    if (/^(?=.{3,24}$)[a-z0-9]+(?:-[a-z0-9]+)*$/.test(v)) window.open(`/id/${v}`, '_blank', 'noopener'); else tip('A handle is 3 to 24 letters, numbers and hyphens');
  } }, 'Open profile'))));
  if (conn.signedOut) box.append(h('p', { class: 'bad' }, 'You were signed out, so recent changes weren’t saved. Sign in again to keep saving.'));
  return box;
}

// 0.4: other platforms. Keys never come into the page: they stay in the relay.
function platformSettings() {
  const box = h('div', { id: 's-platforms' });
  const draw = () => {
    box.textContent = '';
    box.append(h('h3', {}, 'Other platforms'));
    if (onClaudeAi()) {
      box.append(h('p', {}, 'Pages on claude.ai can’t reach other services, so agents here think on Claude. To add ChatGPT, Grok or Gemini agents, run your own copy of Simgentic with the relay (see docs/relay.md in the zip).'));
      return;
    }
    const addr = h('input', { type: 'url', id: 's-relay', value: getRelay(), placeholder: 'https://your-relay.example.com' });
    const tok = h('input', { type: 'password', id: 's-relay-token', autocomplete: 'off', placeholder: getRelayToken() ? 'Token saved in this browser' : 'The RELAY_TOKEN you set' });
    box.append(h('p', { class: 'muted' }, 'Your relay keeps your platform keys. This page never holds them; it keeps only the relay’s address and token, in this browser.'),
      h('label', { class: 'f' }, 'Relay address', addr), h('label', { class: 'f' }, 'Relay token', tok),
      h('div', { class: 'row' }, h('button', { class: 'btn', id: 's-relay-check', onclick: async () => {
        try { setRelay(addr.value, tok.value ? tok.value : undefined); } catch (e) { tip(e.message); return; }
        await checkRelay(); draw();
      } }, ico('plug', 16), 'Save and check relay')));
    if (relay.error) box.append(h('p', { class: 'bad' }, relay.error));
    for (const p of PLATFORMS.filter(x => x.id !== 'claude')) {
      const s = platformStatus(p.id);
      const dc = h('button', { class: 'btn', onclick: async e => {
        const b = e.currentTarget;
        if (!b.dataset.sure) { b.dataset.sure = 1; b.textContent = 'Press again to disconnect'; return; }
        await getPlatform(p.id).disconnect(disconnectTokenFor(p.id)); draw();
      } }, 'Disconnect');
      box.append(h('div', { class: 'row', 'data-platform': p.id }, h('b', { style: 'flex:1' }, p.name), h('span', { class: 'pill' + (s.status === 'ready' ? ' live' : ' local') }, s.status === 'ready' ? 'Ready' : 'Not ready'),
        s.status === 'ready' ? dc : /disconnected/.test(s.why) ? h('button', { class: 'btn', onclick: () => { reconnect(p.id); draw(); } }, 'Reconnect') : null), h('small', { class: 'muted' }, s.why));
    }
  };
  draw();
  return box;
}

export function openHelp(first = false) {
  const steps = [
    ['hire', 'Hire an agent', 'One character, one job, one room. It arrives with a desk and a file cabinet.'],
    ['buy', 'Furnish the room', 'Objects give abilities: a reference shelf uses your documents, a research terminal searches the web, a planning board checks for flaws, a workbench does deep work, a review desk adds an independent reviewer.'],
    ['order', 'Give a work order', 'Click the agent. It walks station to station: Brief, Restate, Premise check, Build, Verify, Approve, Done.'],
    ['approve', 'You decide', 'Agents wait at the front counter for anything you need to approve.'],
    ['meeting', 'Meet the team', 'In the Commons, west of the office: the meeting room is where you set the team goal, answer the questions agents pin on the board, and hold meetings by typing or speaking.'],
    ['breakroom', 'Breaks and teamwork', 'Agents take breaks in the break room and chat. Time together lets two of them huddle into a working agreement that changes how they hand work to each other.'],
    ['manager', 'Bring a manager', 'An AI manager like Claude can run the work and use this office to show you its progress. See Managers.'],
  ];
  openPanel(head(first ? 'Welcome to Simgentic' : 'How to play', 'An office where AI agents do real work'), h('div', { class: 'pb' },
    steps.map(([i, t, d]) => h('div', { class: 'row', style: 'align-items:flex-start;flex-wrap:nowrap' }, h('span', { html: icon(i, 30), style: 'color:#1f6f9c;flex:none' }), h('div', {}, h('b', {}, t), h('p', { class: 'muted' }, d)))),
    h('h3', {}, 'Controls'),
    h('p', { class: 'muted' }, 'Drag to pan, right-drag or Q/E to rotate, scroll or pinch to zoom, WASD or arrows to move. Click agents and objects for their ring menu. Space pauses. 1–4 switch modes. M opens the meeting room, B the break room.')),
  h('footer', { class: 'pf' }, h('button', { class: 'btn pri', onclick: closePanel }, first ? 'Open the office' : 'Close')));
}
