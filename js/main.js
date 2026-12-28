// Simgentic 0.3 — boot, game loop, input and the glue between the store, the
// world, the characters, the work order pipeline and the HUD.

import * as THREE from '../vendor/three.min.js';
import { World, QUALITY } from './world.js';
import { Character, Grid, Bursts, decide } from './agents3d.js';
import { buildProp } from './props.js';
import { ROOMS, AGENT_ROOMS, CATALOG, stageOf, moodOf, COMMONS, MEETING_SEATS, BREAK_SPOTS, WORK_DAY } from './data.js';
import { openMeeting, addTogether, flushTogether, setCommonsHooks } from './commons.js';
import { openQuestions } from './team.js';
import { prepareVoice, speakLines } from './voice.js';
import { hasDiploma, markStudied } from './school.js';
import { subjectOf } from './exams.js';
import { state, conn, connect, onChange, put, patch, list, agentsList, uid, knowledgeFor } from './store.js';
import { net } from './net.js';
import { layoutRoom } from './manager.js';
import { setHooks, isRunningHere } from './orders.js';
import { probeSample, getBackend } from './ai.js';
import { Sfx } from './audio.js';
import * as UI from './ui.js';

const SET_LS = 'simgentic.settings';
const DEFAULTS = { quality: 'medium', vol: 0.8, music: false, amb: true, fps: false, walls: 'cut', clock: 'game', readAloud: false };
const loadSettings = () => { try { return { ...DEFAULTS, ...JSON.parse(localStorage.getItem(SET_LS) || '{}') }; } catch { return { ...DEFAULTS }; } };
const bootFill = (p, msg) => { const f = document.getElementById('boot-fill'); if (f) f.style.width = p + '%'; if (msg) document.getElementById('boot-msg').textContent = msg; };

class Game {
  constructor() {
    this.settings = loadSettings();
    this.quality = QUALITY[this.settings.quality] ? this.settings.quality : 'medium';
    this.clockMode = this.settings.clock;
    this.speed = 1;
    const now = new Date();
    this.simMin = now.getHours() * 60 + now.getMinutes();
    this.day = now.getDay();
    this.chars = new Map();       // agentId -> {c, plan, until, tag}
    this.standby = new Map();     // room -> Character (grey, unhired)
    this.lastStage = new Map();
    this.seenFeed = new Set();
    this.seenMgr = new Map();
    this.grid = new Grid();
    this.loaded = false;
    this.placing = null;
    this.frameAvg = 16.7; this.slow = 0; this.fast = 0;
    this.fpsWin = []; this.fpsWinT = 0;   // 30-second average for phone tests
    this.studyReq = new Set();             // agents sent to study for a retake
    this.frames = new Map();               // agentId -> diploma frame on the room wall
    this.spots = new Map();                // agentId -> break room spot it is using
    this.pinned = new Set();               // questions already pinned on the board (this session)
    this.seenMsgs = new Map();             // meetingId -> messages already shown
    this.lastFlush = 0;
  }

  async boot() {
    bootFill(15, 'Building the office…');
    this.canvas = document.getElementById('scene');
    this.world = new World(this.canvas, this.quality);
    this.world.setWallMode(this.settings.walls);
    this.bursts = new Bursts(this.world.scene);
    this.world.setHour(this.hour());
    UI.initHud(this);
    this.#input();
    addEventListener('resize', () => this.world.resize());
    bootFill(45, 'Opening the doors…');
    this.loop(performance.now());

    onChange((coll, id) => this.#onStore(coll, id));
    setHooks({ onStage: (id, stage) => this.#stageFx(id, stage, true), onNotify: n => this.#onPipeline(n) });
    setCommonsHooks({ onNotify: n => this.#onPipeline(n) });
    prepareVoice();
    const c = await connect();
    bootFill(80, c.mode === 'shared' ? 'Office loaded from the shared store' : c.mode === 'server' ? 'Office loaded from your account' : 'Office loaded');
    if (net.onServer && !net.me) setTimeout(() => UI.notify({ title: 'Playing as a guest', text: 'This office is saved in this browser only. Sign in to save it to your account.', onclick: () => { location.href = '/signin?next=%2Fplay'; }, ttl: 9000 }), 1500);
    else if (c.localWaiting) setTimeout(() => UI.notify({ title: 'Office loaded from your account', text: 'This browser also has an older office. Settings → Your account lets you move it in.', onclick: () => UI.openSettings(), ttl: 9000 }), 1500);
    this.loaded = true;
    this.#syncAll(true);
    getBackend().then(() => UI.refreshHud());
    // focus the first agent
    const first = agentsList()[0];
    if (first) UI.select(first.id, false);
    UI.refreshHud();
    bootFill(100);
    setTimeout(() => document.getElementById('boot').classList.add('gone'), 250);
    let seen = false; try { seen = localStorage.getItem('simgentic.welcomed'); localStorage.setItem('simgentic.welcomed', '1'); } catch { }
    if (!seen && !agentsList().length) setTimeout(() => UI.openHelp(true), 600);
    // restore camera after a republish (claude.hot)
    const hot = window.claude?.hot;
    if (hot?.snapshot) hot.snapshot(() => ({ rig: this.world.rig, sel: UI.ui.selected }));
    const restore = d => { if (d?.rig) Object.assign(this.world.rig, d.rig); if (d?.sel && state.agents[d.sel]) UI.select(d.sel); };
    if (hot?.ready) hot.ready(restore);
  }

  // ---------------------------------------------------------------- time
  hour() {
    if (this.clockMode === 'real') { const d = new Date(); return d.getHours() + d.getMinutes() / 60 + d.getSeconds() / 3600; }
    return (this.simMin % 1440) / 60;
  }
  setSpeed(s) { this.speed = s; UI.setSpeedUi(s); Sfx.setSpeed(s); }

  // ---------------------------------------------------------------- store → world
  #onStore(coll, id) {
    if (!this.loaded) return;
    if (coll === 'objects' || coll === 'agents' || coll === '*' || coll === 'office') this.#syncAll(false);
    if (coll === 'grades') this.syncFrames();
    if (coll === 'orders' || coll === '*') this.#watchOrders();
    if (coll === 'feed' || coll === '*') this.#watchFeed();
    if (coll === 'managers' || coll === '*') this.#watchManagers();
    if (coll === 'meetings' || coll === 'questions' || coll === 'agents' || coll === '*') this.#watchCommons(!this.commonsSeen);
    UI.refreshHud();
    UI.ui.onPanelChange?.(coll, id);
  }
  #syncAll(first) {
    const placed = [...layoutRoom('A'), ...layoutRoom('B'), ...layoutRoom('lobby')].filter(o => CATALOG[o.kind]);
    const born = this.world.syncObjects(placed);
    if (!first && born.length) { Sfx.play('place'); for (const g of born) this.bursts.emit(g.position.x, 0.6, g.position.z, 26, [0xfde047, 0xffffff, 0x93c5fd], 0.8, 2); }
    this.placed = placed;
    this.grid.rebuild(this.world.blockers);
    // characters
    const alive = new Set();
    for (const a of agentsList()) {
      alive.add(a.id);
      let e = this.chars.get(a.id);
      if (!e) {
        const c = new Character(a.id, { color: a.color, seed: hash(a.id) });
        const r = ROOMS[a.room] || ROOMS.A;
        if (first) c.place(r.door.x, r.z0 + 3.5); else { c.place(0, 9); this.bursts.emit(0, 1.2, 9, 40, [a.color, 0xffffff, 0xfde047], 1.2, 3); }
        c.g.traverse(o => { if (o.isMesh) { o.userData.pick = c.g; this.world.pickables.push(o); } });
        this.world.scene.add(c.g);
        const tag = document.createElement('div'); tag.className = 'tag3d'; document.getElementById('labels').append(tag);
        e = { c, plan: null, until: 0, tag, agent: a }; this.chars.set(a.id, e);
      }
      e.agent = a;
    }
    for (const [id, e] of this.chars) if (!alive.has(id)) { this.world.scene.remove(e.c.g); e.tag.remove(); this.world.pickables = this.world.pickables.filter(m => m.userData.pick !== e.c.g); this.chars.delete(id); }
    // grey stand-ins for empty rooms (they never use AI)
    for (const r of AGENT_ROOMS) {
      const taken = agentsList().some(a => a.room === r);
      let s = this.standby.get(r);
      if (!taken && !s) { s = new Character('standby-' + r, { standby: true, seed: r.charCodeAt(0) }); s.place((ROOMS[r].x0 + ROOMS[r].x1) / 2, -3.5); s.face = 0.4; s.g.traverse(o => { if (o.isMesh) { o.userData.pick = s.g; this.world.pickables.push(o); } }); s.g.userData.standbyRoom = r; this.world.scene.add(s.g); this.standby.set(r, s); }
      if (taken && s) { this.world.scene.remove(s.g); this.world.pickables = this.world.pickables.filter(m => m.userData.pick !== s.g); this.standby.delete(r); }
    }
    if (!first && !UI.ui.selected && agentsList().length) UI.select(agentsList()[0].id);
    this.syncFrames();
    // paint
    const paint = state.office.main?.paint || {};
    for (const [rid, f] of Object.entries(this.world.floors)) f.material.color.set(paint[rid]?.floor || '#ffffff');
    for (const w of this.world.walls) {
      const u = w.userData, mx = (u.x0 + u.x1) / 2, mz = (u.z0 + u.z1) / 2;
      const rid = mz < -0.1 && mx < -0.1 ? 'A' : mz < -0.1 && mx > 0.1 ? 'B' : mz > 0.1 ? 'lobby' : (mx < 0 ? 'A' : 'B');
      const col = paint[rid]?.wall;
      if (col) { if (!u.own) { w.material = w.material.clone(); u.own = true; } w.material.color.set(col); }
    }
  }
  /** Diplomas hang on the back wall of the agent's room, one spot per teammate. */
  syncFrames() {
    const want = new Map();
    for (const r of AGENT_ROOMS) agentsList().filter(a => a.room === r).sort((a, b) => a.id.localeCompare(b.id)).forEach((a, i) => { if (hasDiploma(a.id)) want.set(a.id, { x: ROOMS[r].x0 + [3.15, 5.85, 0.9][i % 3], z: ROOMS[r].z0 + 0.1 }); });
    for (const [id, g] of this.frames) if (!want.has(id)) { this.world.scene.remove(g); this.world.pickables = this.world.pickables.filter(m => m.userData.pick !== g); this.frames.delete(id); }
    for (const [id, p] of want) {
      let g = this.frames.get(id);
      if (!g) {
        g = buildProp('wallframe'); g.userData.kind = 'diploma'; g.userData.agentFrame = id;
        g.traverse(o => { if (o.isMesh) { o.castShadow = false; o.userData.pick = g; this.world.pickables.push(o); } });
        this.world.scene.add(g); this.frames.set(id, g);
        if (this.loaded) this.bursts.emit(p.x, 2.2, p.z + 0.3, 40, [0xfde047, 0xffffff, 0xb8862b], 0.6, 1.5);
      }
      g.position.set(p.x, 0.12, p.z);
    }
  }
  #watchOrders() {
    for (const o of list('orders')) {
      const prev = this.lastStage.get(o.id);
      const key = o.stage + '|' + o.status;
      if (prev && prev !== key) {
        // Orders moved by someone else (a manager, or another tab) get the same effects.
        const [ps, pst] = prev.split('|');
        if (!isRunningHere(o.id)) {
          if (ps !== o.stage) this.#stageFx(o.id, o.stage, false);
          if (o.status === 'waiting' && pst !== 'waiting') UI.notify({ title: `${state.agents[o.agentId]?.name || 'An agent'} needs you`, text: o.title, kind: 'wait', ttl: 9000, onclick: () => UI.openOrder(o.id) });
          if (o.status === 'done' && pst !== 'done' && o.mode === 'managed') UI.notify({ title: 'Filed', text: o.title, kind: 'good', sound: 'success' });
        }
      }
      this.lastStage.set(o.id, key);
    }
  }
  #watchFeed() {
    const first = !this.seenFeed.size;
    for (const f of list('feed')) {
      if (this.seenFeed.has(f.id)) continue; this.seenFeed.add(f.id);
      if (!first && f.kind === 'manager' && Date.now() - new Date(f.t).getTime() < 120000) UI.notify({ title: f.by || 'Manager', text: f.text.replace(/^[^:]+:\s*/, ''), kind: 'mgr' });
    }
  }
  #watchManagers() {
    for (const m of list('managers')) {
      const prev = this.seenMgr.get(m.id);
      if (prev && prev !== m.lastSeen) for (const a of agentsList()) if ((a.hiredBy || '').toLowerCase() === (m.name || '').toLowerCase()) this.#needBump(a.id, 'teamwork', 15, true);
      this.seenMgr.set(m.id, m.lastSeen);
    }
  }
  /** Meeting room: new questions, new meeting lines (speech bubbles, read-aloud), the call screen and the board. */
  #watchCommons(first) {
    this.commonsSeen = true;
    const qs = openQuestions();
    for (const q of qs) {
      if ((this.seenQs ||= new Set()).has(q.id)) continue; this.seenQs.add(q.id);
      if (!first) UI.notify({ title: `${state.agents[q.agentId]?.name || 'An agent'} has a question`, text: q.text, kind: 'wait', ttl: 10000, onclick: () => UI.openMeetingRoom() });
    }
    this.world.drawBoard(qs.slice(0, 6).map(q => ({ name: state.agents[q.agentId]?.name || '', color: state.agents[q.agentId]?.color, text: q.text })));
    const lines = [];
    for (const mt of list('meetings')) {
      const msgs = mt.messages || [], seen = this.seenMsgs.get(mt.id) ?? (first ? msgs.length : 0);
      if (msgs.length > seen && mt.status === 'open') for (const x of msgs.slice(seen)) {
        if (x.kind === 'system') continue;
        const e = this.chars.get(x.who);
        if (e) { e.say = { text: x.text, until: performance.now() + Math.min(9000, Math.max(3500, x.text.length * 55)) }; }
        if (x.who !== 'you') lines.push({ id: x.who, name: x.name || state.agents[x.who]?.name || x.who, text: x.text });
        this.speaker = { name: x.who === 'you' ? 'You' : (x.name || ''), until: performance.now() + 9000 };
      }
      if (!first && mt.status === 'open' && !this.seenMsgs.has(mt.id)) { Sfx.play('meeting'); UI.notify({ title: 'A meeting started', text: mt.title, kind: 'mgr', sound: null, onclick: () => UI.openMeetingRoom() }); }
      this.seenMsgs.set(mt.id, msgs.length);
    }
    if (lines.length && !first && this.settings.readAloud) speakLines(lines);
    this.#drawScreen();
  }
  #drawScreen() {
    const m = openMeeting();
    const sp = this.speaker && performance.now() < this.speaker.until ? this.speaker.name : null;
    if (!m) { this.world.drawCallScreen({ title: '', attendees: [], speaker: null }); return; }
    const tiles = [{ name: 'You', color: '#1f6f9c', kind: '' }];
    if (m.mode === 'managed' || (m.by && m.by !== 'You')) tiles.push({ name: m.by || 'Manager', color: '#d97757', kind: 'manager' });
    for (const a of m.attendees || []) if (state.agents[a]) tiles.push({ name: state.agents[a].name, color: state.agents[a].color, kind: '' });
    this.world.drawCallScreen({ title: m.title, attendees: tiles, speaker: sp });
  }
  #stageFx(orderId, stage, mine) {
    const o = state.orders[orderId]; if (!o) return;
    const e = this.chars.get(o.agentId);
    if (e) { const p = e.c.headWorld(); this.bursts.emit(p.x, p.y, p.z, stage === 'done' ? 60 : 18, stage === 'done' ? [0x22c55e, 0xfde047, 0x60a5fa, 0xf472b6] : [0xfde047, 0xffffff], stage === 'done' ? 1.4 : 0.6, stage === 'done' ? 3.5 : 1.8); e.until = 0; }
    Sfx.play(stage === 'done' ? (o.type === 'exam' || o.type === 'study' ? (mine ? '' : 'stamp') : 'success') : stage === 'exam' || stage === 'quiz' ? 'schoolbell' : stage === 'study' || stage === 'grade' ? 'page' : 'stage');
    if (!mine && o.mode === 'managed') UI.tip(`${state.agents[o.agentId]?.name || 'Agent'}: ${stageOf(stage).label}`, 2600);
  }
  #onPipeline(n) {
    const e = n.agentId && this.chars.get(n.agentId);
    if (n.type === 'ai') { if (!n.platform || n.platform === 'claude') UI.spendCall(); Sfx.play('ai'); if (e) { const p = e.c.headWorld(); this.bursts.emit(p.x, p.y + 0.2, p.z, 14, [0xa78bfa, 0xffffff, 0x93c5fd], 0.5, 1.2); } }
    if (n.type === 'stream') { (UI.ui.stream ||= {})[n.orderId] = n.text; UI.ui.onStream?.(n.orderId); }
    if (n.type === 'wait') UI.notify({ title: `${state.agents[n.agentId]?.name || 'Agent'}: ${n.text}`, text: state.orders[n.orderId]?.title, kind: 'wait', ttl: 10000, onclick: () => UI.openOrder(n.orderId) });
    if (n.type === 'done') UI.notify({ title: 'Work filed', text: state.orders[n.orderId]?.title, kind: 'good', sound: null, onclick: () => UI.openOrder(n.orderId) });
    if (n.type === 'bell') Sfx.play('schoolbell');
    if (n.type === 'page') Sfx.play('page');
    if (n.type === 'stamp') { Sfx.play('stamp'); const o = state.orders[n.orderId]; if (o?.type === 'exam') UI.notify({ title: `${state.agents[n.agentId]?.name || 'Agent'}: ${subjectOf(o.subject)?.name || 'Exam'} ${o.practice ? 'practice run' : n.pass ? 'passed' : 'not passed yet'}`, text: `${Math.round((o.score || 0) * 100)}% · tap for the report card`, kind: n.pass ? 'good' : '', sound: null, onclick: () => UI.openReportCard(n.agentId) }); }
    if (n.type === 'diploma') { Sfx.play('diploma'); UI.notify({ title: `${state.agents[n.agentId]?.name || 'Agent'} earned a K-12 diploma`, text: 'Promotion to rung 2 is suggested. It is your call.', kind: 'good', sound: null, ttl: 12000, onclick: () => UI.openReportCard(n.agentId) }); if (e) { const p = e.c.headWorld(); this.bursts.emit(p.x, p.y, p.z, 80, [0xfde047, 0xb8862b, 0xffffff, 0x60a5fa], 1.5, 4); } }
    if (n.type === 'pass') Sfx.play('success');
    if (n.type === 'fail') Sfx.play('fail');
    if (n.type === 'error') UI.notify({ title: 'Work stopped', text: n.text, kind: 'bad', sound: 'error', ttl: 10000 });
    if (n.type === 'meeting-open' || n.type === 'meeting-closed') { Sfx.play(n.type === 'meeting-open' ? 'meeting' : 'stamp'); this.#drawScreen(); }
    if (n.type === 'huddle-start') for (const id of n.agents) { const en = this.chars.get(id); if (en) { const p = en.c.headWorld(); this.bursts.emit(p.x, p.y, p.z, 16, [0xf472b6, 0xffffff, 0x60a5fa], 0.5, 1.2); } }
    if (n.type === 'huddle-done') {
      const names = n.agents.map(id => state.agents[id]?.name || id).join(' and ');
      if (n.status === 'active') { Sfx.play('success'); UI.notify({ title: `${names} made a working agreement`, text: n.text, kind: 'good', sound: null, ttl: 10000, onclick: () => UI.openBreakRoom() }); for (const id of n.agents) { const en = this.chars.get(id); if (en) { const p = en.c.headWorld(); this.bursts.emit(p.x, p.y, p.z, 50, [0xf472b6, 0xfde047, 0x60a5fa], 1, 2.5); } } }
      else UI.notify({ title: n.status === 'practice' ? `${names}: practice huddle` : `${names}: agreement rejected by the screen`, text: n.status === 'practice' ? 'No AI is connected, so nothing changes.' : n.why, kind: n.status === 'practice' ? '' : 'bad', sound: n.status === 'practice' ? 'notify' : 'fail', ttl: 10000, onclick: () => UI.openBreakRoom() });
    }
  }

  // ---------------------------------------------------------------- routine
  #routine(dt, simDt) {
    const orders = list('orders');
    const hour = this.hour();
    // School seats: each agent in an exam or a study quiz gets its own classroom
    // desk; graders share the two exam tables.
    const seats = new Map(); let d = 0, t = 0;
    for (const o of orders) {
      if (!(o.type === 'exam' || o.type === 'study') || !['working', 'waiting-manager', 'queued'].includes(o.status) || (o.status === 'queued' && o.mode !== 'managed') || seats.has(o.agentId)) continue;
      seats.set(o.agentId, { desk: `sc-desk-${(d++ % 4) + 1}`, table: `sc-exam-${(t++ % 2) + 1}` });
    }
    // Meeting room: attendees of the open meeting take seats in list order.
    const mtg = openMeeting(), mSeat = new Map();
    if (mtg) (mtg.attendees || []).forEach((aid, i) => mSeat.set(aid, MEETING_SEATS[i % MEETING_SEATS.length]));
    // Questions: an order stopped on its agent's questions waits at the board;
    // any other new question gets pinned there once.
    const openQs = openQuestions(), asking = new Set(), toPin = new Map();
    for (const q of openQs) {
      const o = q.orderId && state.orders[q.orderId];
      if (o && o.status === 'waiting' && (o.waiting === 'restate' || o.waiting === 'premise')) asking.add(q.agentId);
      else if (!this.pinned.has(q.id) && !toPin.has(q.agentId)) toPin.set(q.agentId, q.id);
    }
    const inHours = hour >= WORK_DAY.start && hour < WORK_DAY.end;
    const now = performance.now();
    for (const [id, e] of this.chars) {
      const a = state.agents[id]; if (!a) continue;
      const c = e.c;
      const objs = (this.placed || []).filter(o => o.room === a.room);
      // A break-room drop-in is rolled every ~20 s, so the plan doesn't flicker.
      if (!(e.rollAt > now)) { e.roll = Math.random(); e.rollAt = now + 20000 / Math.max(1, this.speed); }
      const tw = this.needs?.[id]?.teamwork ?? a.needs?.teamwork ?? 70;
      const plan = decide(a, {
        orders, objects: objs, hour, world: this.world, seat: seats.get(id), studyFor: this.studyReq.has(id),
        meetingSeat: mSeat.get(id), meetingId: mtg?.id, asking: asking.has(id), toPin: toPin.get(id),
        social: e.forceBreakUntil > now || (inHours && e.roll < (tw < 65 ? 0.55 : 0.15)), breakSpot: () => this.#spotFor(id),
      });
      if (!String(plan.objectId || '').startsWith('br-')) this.spots.delete(id);
      const changed = !e.plan || plan.kind !== e.plan.kind || (plan.kind === 'station' && (plan.objectId !== e.plan.objectId || plan.stage !== e.plan.stage || plan.waiting !== e.plan.waiting));
      // A break's clock starts when the agent gets there, not while it walks.
      if (e.plan && (e.plan.kind === 'need' || e.plan.kind === 'social') && !c.arrived) e.until = Math.max(e.until, now + 1500);
      const idleTurn = e.plan && (e.plan.kind === 'idle' || e.plan.kind === 'need' || e.plan.kind === 'social') && performance.now() > e.until && this.speed > 0;
      if (changed || idleTurn) {
        if (!changed && e.plan.kind === 'need') this.#finishNeed(a, e.plan);
        e.plan = plan; e.pinAt = 0;
        const dur = plan.breakRoom ? (plan.kind === 'need' ? 35000 : 40000 + Math.random() * 20000) : plan.kind === 'need' ? 9000 : 12000 + Math.random() * 14000;
        e.until = performance.now() + dur / Math.max(1, this.speed);
        e.target = plan.objectId || null;
        if (plan.objectId) {
          const sp = this.world.standPoint(plan.objectId);
          if (sp) {
            // Teammates at the same object stand side by side instead of on top of each other.
            let k = 0; for (const [oid, o2] of this.chars) if (oid !== id && o2.target === plan.objectId) k++;
            if (k) { const off = [0, 0.75, -0.75, 1.4, -1.4][k % 5], tx = Math.cos(sp.face), tz = -Math.sin(sp.face); sp.x += tx * off; sp.z += tz * off; }
            c.walkTo(this.grid, sp.x, sp.z); c.wantFace = sp.face; e.pose = sp.pose; e.sitY = sp.sitY;
          }
        } else if (plan.x !== undefined) { c.walkTo(this.grid, plan.x, plan.z); c.wantFace = undefined; e.pose = 'idle'; }
        if (plan.kind === 'station' && plan.waiting) e.pose = 'wave';
        if (plan.kind === 'station' && plan.stage === 'approve' && !plan.waiting) e.pose = 'talk';
      }
      // Pinning a question: a few seconds at the board, then it stays pinned.
      if (plan.kind === 'pin' && c.arrived && e.plan?.kind === 'pin') {
        e.pinAt ||= now;
        if (now - e.pinAt > 4000 / Math.max(1, this.speed)) { this.pinned.add(plan.questionId); Sfx.play('pin'); e.plan = null; e.until = 0; }
      }
      if (e.forcePose && performance.now() < e.forcePoseUntil) c.pose = e.forcePose;
      else if (e.say && now < e.say.until && c.arrived && e.pose !== 'sit') c.pose = 'talk';
      else if (e.chatting && c.arrived && e.pose !== 'sit' && e.chatting.speaking) c.pose = 'talk';
      else c.pose = c.arrived ? (e.pose || 'idle') : 'idle';
      if (c.pose === 'sit' && c.arrived) c.pos.y = 0.12; // hip drop handled in the pose
      // go home / come back
      const home = plan.kind === 'home';
      if (home && c.arrived && c.g.visible) { c.g.visible = false; }
      if (!home && !c.g.visible) { c.g.visible = true; c.place(0, 18.5); e.plan = null; }
      c.update(dt * (this.speed === 0 ? 0.35 : 1), ch => { if (UI.ui.selected === ch.id) Sfx.footstep(0); });
      // needs (sim minutes)
      if (simDt > 0) this.#decay(a, simDt, plan);
    }
    for (const s of this.standby.values()) { s.pose = 'idle'; s.update(dt); }
    this.#breakRoom(simDt, now);
  }
  /** A free break room spot for an agent: next to a teammate already at a table if possible. */
  #spotFor(id) {
    if (this.spots.has(id)) return this.spots.get(id);
    const taken = new Set(this.spots.values());
    const free = BREAK_SPOTS.filter(s => !taken.has(s));
    if (!free.length) return null;
    // Prefer the empty seat at a table where one person already sits.
    const partner = { 'br-seat-1': 'br-seat-2', 'br-seat-2': 'br-seat-1', 'br-seat-3': 'br-seat-4', 'br-seat-4': 'br-seat-3', 'br-sofa-1': 'br-sofa-2', 'br-sofa-2': 'br-sofa-1' };
    const pick = free.find(s => partner[s] && taken.has(partner[s])) || free[0];
    this.spots.set(id, pick); return pick;
  }
  /** Agents on a break at the same time chat: Teamwork rises, time together adds up. */
  #breakRoom(simDt, now) {
    const here = [];
    for (const [id, e] of this.chars) {
      const p = e.plan; e.chatting = null;
      if (p?.breakRoom && String(p.objectId).startsWith('br-') && e.c.arrived && e.c.g.visible) here.push(id);
    }
    if (here.length > 1) {
      const turn = Math.floor(now / 3500) % here.length;
      here.forEach((id, i) => {
        const e = this.chars.get(id), others = here.filter(x => x !== id).map(x => state.agents[x]?.name || x);
        e.chatting = { with: others, speaking: i === turn };
        if (simDt > 0) {
          const n = (this.needs ||= {})[id]; if (n) n.teamwork = clamp(n.teamwork + simDt * 0.12);
          for (const o of here) if (o > id) addTogether(id, o, simDt);
        }
      });
    }
    // Energy comes back a little while on any break-room plan.
    if (simDt > 0) for (const id of here) { const n = this.needs?.[id]; if (n) n.energy = clamp(n.energy + simDt * 0.15); }
    if (now - this.lastFlush > 30000 && conn.canWrite && document.visibilityState === 'visible') { this.lastFlush = now; flushTogether(); }
  }
  #decay(a, simMinutes, plan) {
    const n = this.needs ||= {};
    const cur = n[a.id] ||= { ...{ energy: 80, memory: 80, practice: 60, teamwork: 70 }, ...(a.needs || {}) };
    const busy = plan.kind === 'station';
    // Home is where Energy comes back: full from empty in about five game hours.
    cur.energy = clamp(cur.energy + simMinutes * (plan.kind === 'home' ? 0.35 : busy ? -0.06 : -0.03));
    if (a.resting && cur.energy >= 95 && !this.restDone?.has(a.id)) {
      (this.restDone ||= new Set()).add(a.id);
      patch('agents', a.id, { resting: false, needs: roundAll(cur) }).then(() => this.restDone.delete(a.id));
      UI.notify({ title: `${a.name} is rested and back at work`, kind: 'good', sound: 'hire' });
    }
    cur.teamwork = clamp(cur.teamwork + simMinutes * (plan.kind === 'meeting' && this.chars.get(a.id)?.c.arrived ? 0.1 : -0.02));
    cur.practice = clamp(cur.practice - simMinutes * 0.008);
    const unstudied = knowledgeFor(a.id).filter(k => !k.studied).length;
    const memTarget = clamp(100 - unstudied * 9);
    cur.memory += (memTarget - cur.memory) * Math.min(1, simMinutes * 0.02);
    // Show live values; write them back now and then (one write per agent per ~45 s).
    a.needs = { ...a.needs, ...roundAll(cur) };
    const now = performance.now();
    if (conn.canWrite && document.visibilityState === 'visible' && now - (this.lastNeedWrite?.[a.id] || 0) > 45000) {
      (this.lastNeedWrite ||= {})[a.id] = now;
      const stored = state.agents[a.id]?.needs || {};
      if (Object.keys(cur).some(k => Math.abs((stored[k] ?? 0) - cur[k]) > 1.5)) patch('agents', a.id, { needs: roundAll(cur) });
    }
  }
  #needBump(id, need, d, write) {
    const n = (this.needs ||= {})[id] ||= { ...(state.agents[id]?.needs || {}) };
    n[need] = clamp((n[need] ?? 70) + d);
    if (write && conn.canWrite) patch('agents', id, { needs: roundAll(n) });
  }
  #finishNeed(a, plan) {
    if (plan.need === 'energy') { this.#needBump(a.id, 'energy', 40, true); }
    if (plan.need === 'memory') {
      if (this.studyReq.delete(a.id)) {
        const freed = markStudied(a.id);
        if (freed.length) UI.notify({ title: `${a.name} studied for a retake`, text: `${freed.map(f => subjectOf(f)?.name || f).join(', ')} can be retaken now.`, kind: 'good', sound: 'page', onclick: () => UI.openReportCard(a.id) });
      }
      const docs = knowledgeFor(a.id).filter(k => !k.studied && k.agentId === a.id).slice(0, 2);
      for (const k of docs) patch('knowledge', k.id, { studied: true });
      this.#needBump(a.id, 'memory', 20, true);
      if (docs.length) UI.tip(`${a.name} studied ${docs.map(d => d.title).join(' and ')}`, 3000);
    }
  }
  sendTo(agentId, objectId, need) {
    const e = this.chars.get(agentId); if (!e) return;
    e.plan = { kind: 'need', need, objectId, label: 'Recharging' }; e.until = performance.now() + 9000;
    const sp = this.world.standPoint(objectId); if (sp) { e.c.walkTo(this.grid, sp.x, sp.z); e.c.wantFace = sp.face; e.pose = sp.pose; }
  }
  /** Send an agent home to rest, or call it back. Stored, so every viewer sees it. */
  setResting(agentId, on) {
    const e = this.chars.get(agentId); if (e) { e.plan = null; e.until = 0; }
    patch('agents', agentId, { resting: !!on });
  }
  /** Send an agent to the break room for a while (during office hours; after hours it goes home). */
  sendBreak(agentId) { const e = this.chars.get(agentId); if (e) { e.forceBreakUntil = performance.now() + 45000 / Math.max(1, this.speed); e.plan = null; e.until = 0; } }
  walkHere(agentId, p) { const en = this.chars.get(agentId); if (en) { en.c.walkTo(this.grid, p.x, p.z); en.plan = { kind: 'idle' }; en.until = performance.now() + 15000; en.pose = 'idle'; } }
  focusCommons(room) { this.world.focus(-16.3, room === 'break' ? -10.8 : -4.3, 20); }
  studyForRetake(agentId) { this.studyReq.add(agentId); const e = this.chars.get(agentId); if (e) { e.plan = null; e.until = 0; } }
  setPose(agentId, pose, secs) { const e = this.chars.get(agentId); if (e) { e.forcePose = pose; e.forcePoseUntil = performance.now() + secs * 1000; } }

  // ---------------------------------------------------------------- selection & camera
  onSelect(id, focus) {
    for (const [cid, e] of this.chars) e.c.selected = cid === id;
    if (focus && id) { const e = this.chars.get(id); if (e) this.world.focus(e.c.pos.x, e.c.pos.z, 18); Sfx.play('camera'); }
  }
  setBuildView(on) { this.world.setWallMode(on ? 'down' : this.settings.walls); }

  // ---------------------------------------------------------------- placement (Buy mode)
  startPlace(kind, moveId = null) {
    this.cancelPlace();
    const g = buildProp(kind);
    g.traverse(o => { if (o.isMesh) { o.material = o.material.clone(); o.material.transparent = true; o.material.opacity = 0.7; o.castShadow = false; } });
    this.world.scene.add(g);
    this.placing = { kind, g, rot: moveId ? (this.placed.find(p => p.id === moveId)?.rot || 0) : 0, moveId, ok: false };
    if (moveId) { const pg = this.world.propGroups.get(moveId); if (pg) pg.visible = false; }
    UI.tip(`Place the ${CATALOG[kind]?.name || kind}: click inside a room. R rotates, Esc cancels.`, 0);
    this.setBuildView(true);
  }
  cancelPlace() {
    if (!this.placing) return;
    this.world.scene.remove(this.placing.g);
    if (this.placing.moveId) { const pg = this.world.propGroups.get(this.placing.moveId); if (pg) pg.visible = true; }
    this.placing = null; UI.hideTip();
    if (UI.ui.mode === 'live') this.setBuildView(false);
  }
  #placeAt(p) {
    const P = this.placing; if (!P) return;
    const c = CATALOG[P.kind];
    let w = c.w, d = c.d; if (P.rot % 2) [w, d] = [d, w];
    const x = Math.round(p.x * 2) / 2 + (w % 2 ? 0 : 0), z = Math.round(p.z * 2) / 2;
    P.g.position.set(x, 0.12, z); P.g.rotation.y = -P.rot * Math.PI / 2;
    // room check
    const room = Object.values(ROOMS).find(r => x - w / 2 >= r.x0 + 0.15 && x + w / 2 <= r.x1 - 0.15 && z - d / 2 >= r.z0 + 0.15 && z + d / 2 <= r.z1 - 0.15);
    let ok = !!room && (room.id === 'lobby' ? !!c.lobbyOk : agentsList().some(a => a.room === room.id));
    if (ok) {
      for (const b of this.world.blockers) {
        if (b.wall || b.id === P.moveId) continue;
        if (x - w / 2 < b.x1 - 0.15 && x + w / 2 > b.x0 + 0.15 && z - d / 2 < b.z1 - 0.15 && z + d / 2 > b.z0 + 0.15) { ok = false; break; }
      }
    }
    P.ok = ok; P.room = room?.id; P.x = x; P.z = z;
    P.g.traverse(o => { if (o.isMesh) o.material.emissive?.set(ok ? 0x0a4d1f : 0x5c0a0a); });
  }
  #commitPlace() {
    const P = this.placing; if (!P) return;
    if (!P.ok) { Sfx.play('error'); UI.tip(P.room === 'lobby' ? 'Only comfort and decor go in the lobby' : 'Place it inside a hired agent’s room, on a free spot', 2500); return; }
    const id = P.moveId || uid('ob');
    put('objects', id, { ...(state.objects[id] || {}), kind: P.kind, room: P.room, x: P.x, z: P.z, rot: P.rot, by: state.objects[id]?.by || 'You' });
    const kind = P.kind, moved = !!P.moveId;
    this.cancelPlace();
    if (!moved && CATALOG[kind].key) { const a = agentsList().find(a => a.room === P.room); if (a) UI.notify({ title: `${a.name} can now: ${CATALOG[kind].ability.toLowerCase()}`, kind: 'good', sound: null }); }
  }

  // ---------------------------------------------------------------- input
  #input() {
    const cv = this.canvas, W = this.world;
    const ptrs = new Map(); let drag = null, pinch = null;
    const ndc = e => ({ x: (e.clientX / innerWidth) * 2 - 1, y: -(e.clientY / innerHeight) * 2 + 1 });
    cv.addEventListener('contextmenu', e => e.preventDefault());
    cv.addEventListener('pointerdown', e => {
      Sfx.init(); this.#applyAudio();
      cv.setPointerCapture(e.pointerId); ptrs.set(e.pointerId, { x: e.clientX, y: e.clientY });
      UI.closePie();
      if (ptrs.size === 2) { const [a, b] = [...ptrs.values()]; pinch = { d: Math.hypot(a.x - b.x, a.y - b.y), ang: Math.atan2(b.y - a.y, b.x - a.x) }; drag = null; return; }
      drag = { x: e.clientX, y: e.clientY, sx: e.clientX, sy: e.clientY, btn: e.button, moved: 0 };
    });
    cv.addEventListener('pointermove', e => {
      if (this.placing && e.pointerType !== 'touch') { const h = W.pick(ndc(e).x, ndc(e).y); if (h) this.#placeAt(h.point); }
      if (!ptrs.has(e.pointerId)) return;
      ptrs.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (pinch && ptrs.size === 2) {
        const [a, b] = [...ptrs.values()]; const d = Math.hypot(a.x - b.x, a.y - b.y), ang = Math.atan2(b.y - a.y, b.x - a.x);
        W.zoom(pinch.d / d); W.rotate(ang - pinch.ang); pinch = { d, ang }; return;
      }
      if (!drag) return;
      const dx = e.clientX - drag.x, dy = e.clientY - drag.y; drag.x = e.clientX; drag.y = e.clientY;
      drag.moved += Math.abs(dx) + Math.abs(dy);
      if (drag.btn === 2 || e.shiftKey) W.rotate(-dx * 0.006);
      else if (drag.moved > 6 && !(this.placing && e.pointerType === 'touch')) W.pan(-dx * 0.045, -dy * 0.06);
      if (this.placing && e.pointerType === 'touch') { const h = W.pick(ndc(e).x, ndc(e).y); if (h) this.#placeAt(h.point); }
    });
    const up = e => {
      ptrs.delete(e.pointerId);
      if (ptrs.size < 2) pinch = null;
      if (drag && drag.moved < 8 && drag.btn === 0) this.#click(e);
      if (!ptrs.size) drag = null;
    };
    cv.addEventListener('pointerup', up); cv.addEventListener('pointercancel', e => { ptrs.delete(e.pointerId); drag = null; pinch = null; });
    cv.addEventListener('wheel', e => { e.preventDefault(); W.zoom(e.deltaY > 0 ? 1.1 : 0.9); }, { passive: false });
    const keys = new Set();
    addEventListener('keydown', e => {
      if (e.target.closest?.('input,textarea,select')) return;
      keys.add(e.key.toLowerCase());
      if (this.placing && e.key.toLowerCase() === 'r') { this.placing.rot = (this.placing.rot + 1) % 4; Sfx.play('camera'); if (this.placing.x !== undefined) this.#placeAt({ x: this.placing.x, z: this.placing.z }); }
      if (e.key === 'q' || e.key === 'Q') { W.rotate(Math.PI / 4); Sfx.play('camera'); }
      if (e.key === 'e' || e.key === 'E') { W.rotate(-Math.PI / 4); Sfx.play('camera'); }
    });
    addEventListener('keyup', e => keys.delete(e.key.toLowerCase()));
    addEventListener('blur', () => keys.clear());
    this.keys = keys;
  }
  #click(e) {
    const W = this.world, x = (e.clientX / innerWidth) * 2 - 1, y = -(e.clientY / innerHeight) * 2 + 1;
    if (this.placing) { const h = W.pick(x, y); if (h) { this.#placeAt(h.point); this.#commitPlace(); } return; }
    const h = W.pick(x, y); if (!h) return;
    const g = h.obj;
    if (g?.userData.agentId && state.agents[g.userData.agentId]) { UI.select(g.userData.agentId); UI.agentPie(g.userData.agentId, e.clientX, e.clientY); return; }
    if (g?.userData.standbyRoom) { UI.openPie(e.clientX, e.clientY, 'Unhired', [{ label: 'Hire for this room', icon: 'hire', run: () => UI.setMode('hire') }]); return; }
    if (g?.userData.commons) { UI.commonsPie(h.point.z < COMMONS.rooms.break.z1 ? 'break' : 'meeting', e.clientX, e.clientY, h.point); return; }
    if (g?.userData.kind) { UI.objectPie({ kind: g.userData.kind, objectId: g.userData.objectId, fixtureId: g.userData.fixtureId, agentFrame: g.userData.agentFrame }, e.clientX, e.clientY); return; }
    if (UI.ui.selected && UI.ui.mode === 'live' && state.agents[UI.ui.selected]) {
      const p = h.point, sel = UI.ui.selected;
      UI.openPie(e.clientX, e.clientY, 'Here', [{ label: 'Go here', icon: 'move', run: () => { const en = this.chars.get(sel); if (en) { en.c.walkTo(this.grid, p.x, p.z); en.plan = { kind: 'idle' }; en.until = performance.now() + 15000; en.pose = 'idle'; } } }, { label: 'Look here', icon: 'camera', run: () => W.focus(p.x, p.z) }]);
    }
  }
  #applyAudio() {
    if (this.audioApplied) return; this.audioApplied = true;
    Sfx.setVolume(this.settings.vol); Sfx.setMusic(this.settings.music); Sfx.setAmbient(this.settings.amb);
  }
  applySettings({ quality, walls, clock }) {
    this.settings.walls = walls; this.world.setWallMode(walls);
    this.clockMode = clock; this.settings.clock = clock;
    Sfx.setVolume(this.settings.vol); Sfx.setMusic(this.settings.music); Sfx.setAmbient(this.settings.amb);
    document.getElementById('fps').hidden = !this.settings.fps;
    const changedQ = quality !== this.quality; this.settings.quality = quality;
    try { localStorage.setItem(SET_LS, JSON.stringify(this.settings)); } catch { }
    if (changedQ) location.reload();
  }

  // ---------------------------------------------------------------- loop
  loop(t) {
    requestAnimationFrame(tt => this.loop(tt));
    const dt = Math.min(0.1, (t - (this.lastT || t)) / 1000); this.lastT = t;
    if (!dt) return;
    // sim clock: Play = 1 game minute per second, Fast = 3, Faster = 10
    const mult = [0, 1, 3, 10][this.speed];
    const simDt = this.clockMode === 'real' ? (this.speed ? dt / 60 : 0) : dt * mult;
    if (this.clockMode !== 'real') { this.simMin += simDt; if (this.simMin >= 1440) { this.simMin -= 1440; this.day++; } }
    const hour = this.hour();
    if (Math.abs(hour - (this.lastHourSet ?? -9)) > 0.02) { this.world.setHour(hour); this.lastHourSet = hour; Sfx.setTimeOfDay(hour); }
    UI.setClockUi(hour, this.clockMode === 'real' ? new Date().getDay() : this.day);
    // keyboard pan
    const k = this.keys;
    if (k?.size) {
      const s = dt * 14; let dx = 0, dz = 0;
      if (k.has('w') || k.has('arrowup')) dz -= s; if (k.has('s') || k.has('arrowdown')) dz += s;
      if (k.has('a') || k.has('arrowleft')) dx -= s; if (k.has('d') || k.has('arrowright')) dx += s;
      if (dx || dz) this.world.pan(dx, dz);
    }
    if (this.loaded) this.#routine(dt, simDt);
    this.bursts.update(dt);
    this.world.update(dt);
    this.#labels();
    this.#screens(t);
    this.world.render();
    this.#perf(dt);
  }
  #screens(t) {
    // Screens of objects in use flicker gently; the review lamp glows while grading.
    if ((this.scrT = (this.scrT || 0) + 1) % 6) return;
    let typing = false;
    for (const e of this.chars.values()) if (e.c.arrived && (e.c.pose === 'type' || e.c.pose === 'build') && e.plan?.kind === 'station') typing = true;
    Sfx.typing(typing && this.speed > 0);
    for (const g of this.frames.values()) g.visible = this.world.wallMode !== 'down';
    if (this.speaker && performance.now() > this.speaker.until) { this.speaker = null; this.#drawScreen(); }   // diplomas hang on walls that drop in build view
    for (const g of this.world.propGroups.values()) if (g.userData.screen) g.userData.screen.material.emissiveIntensity = 0.5 + Math.sin(t * 0.004 + g.position.x) * 0.15;
  }
  #labels() {
    const v = new THREE.Vector3(), out = {};
    for (const [id, e] of this.chars) {
      const a = state.agents[id]; if (!a) continue;
      if (!e.c.g.visible) { e.tag.style.opacity = 0; continue; }
      this.world.toScreen(e.c.headWorld(v), out);
      let label = e.plan?.label || '';
      const waiting = e.plan?.waiting;
      const saying = e.say && performance.now() < e.say.until;
      if (e.chatting) label = `Chatting with ${e.chatting.with[0]}${e.chatting.with.length > 1 ? ` and ${e.chatting.with.length - 1} more` : ''}`;
      const txt = saying ? `${a.name}: ${e.say.text.length > 110 ? e.say.text.slice(0, 107) + '…' : e.say.text}` : label ? `${a.name} · ${label}` : a.name;
      if (e.tag.textContent !== txt) e.tag.textContent = txt;
      e.tag.className = 'tag3d' + (saying ? ' say' : waiting ? ' wait' : label ? '' : ' name');
      e.tag.style.opacity = out.vis ? 1 : 0;
      e.tag.style.left = out.x + 'px'; e.tag.style.top = out.y + 'px';
    }
  }
  #perf(dt) {
    const ms = dt * 1000; this.frameAvg += (ms - this.frameAvg) * 0.05;
    if (this.frameAvg > 18.5) { this.slow += dt; this.fast = 0; } else if (this.frameAvg < 14.5) { this.fast += dt; this.slow = 0; } else { this.slow = 0; this.fast = 0; }
    if (this.slow > 1.5) { this.world.setDprScale(this.world.dprScale - 0.1); this.slow = 0; }
    if (this.fast > 5 && this.world.dprScale < 1) { this.world.setDprScale(this.world.dprScale + 0.05); this.fast = 0; }
    // 30-second average and worst second, for phone tests (buckets of 1 s).
    this.fpsWinT += dt; this.fpsWinN = (this.fpsWinN || 0) + 1;
    if (this.fpsWinT >= 1) { this.fpsWin.push(this.fpsWinN / this.fpsWinT); if (this.fpsWin.length > 30) this.fpsWin.shift(); this.fpsWinT = 0; this.fpsWinN = 0; }
    if (this.settings.fps && (this.fpsT = (this.fpsT || 0) + dt) > 0.5) {
      this.fpsT = 0; const el = document.getElementById('fps'); el.hidden = false;
      const info = this.world.renderer.info.render;
      const w = this.fpsWin, avg = w.length ? w.reduce((x, y) => x + y, 0) / w.length : 0, low = w.length ? Math.min(...w) : 0;
      el.textContent = `${Math.round(1000 / this.frameAvg)} fps · ${w.length}s avg ${Math.round(avg)} · low ${Math.round(low)} · ${info.calls} draws · ${Math.round(this.world.dprScale * 100)}% res`;
    }
  }
}

function clamp(v) { return Math.max(0, Math.min(100, v)); }
function roundAll(o) { const r = {}; for (const k in o) r[k] = Math.round(o[k] * 10) / 10; return r; }
function hash(s) { let x = 0; for (const ch of s) x = (x * 31 + ch.charCodeAt(0)) | 0; return Math.abs(x); }

const game = new Game();
window.__simgentic = game;     // handy for debugging and headless tests
game.boot().catch(e => { console.error(e); bootFill(100, 'Something went wrong while opening the office: ' + (e?.message || e)); });
