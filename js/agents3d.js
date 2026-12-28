// Simgentic 0.3 — characters: look, animation, walking (A* on a 0.5 m grid)
// and the everyday routine between work orders.

import * as THREE from '../vendor/three.min.js';
import { ROOMS, CATALOG, moodOf, stageOf, WORK_DAY } from './data.js';
import { mergeGeometries } from '../vendor/three.min.js';

const CELL = 0.5, GX0 = -24, GZ0 = -22, GW = 96, GH = 92;

// ---------- path finding ----------
export class Grid {
  constructor() { this.block = new Uint8Array(GW * GH); this.sig = ''; }
  rebuild(blockers) {
    const sig = blockers.length + ':' + blockers.map(b => `${b.x0.toFixed(1)},${b.z0.toFixed(1)}`).join('|');
    if (sig === this.sig) return; this.sig = sig;
    this.block.fill(0);
    for (const b of blockers) {
      const i0 = Math.max(0, Math.floor((b.x0 - GX0) / CELL)), i1 = Math.min(GW - 1, Math.floor((b.x1 - GX0) / CELL));
      const j0 = Math.max(0, Math.floor((b.z0 - GZ0) / CELL)), j1 = Math.min(GH - 1, Math.floor((b.z1 - GZ0) / CELL));
      for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) this.block[j * GW + i] = 1;
    }
  }
  cell(x, z) { return [Math.round((x - GX0) / CELL - 0.5), Math.round((z - GZ0) / CELL - 0.5)]; }
  free(i, j) { return i >= 0 && j >= 0 && i < GW && j < GH && !this.block[j * GW + i]; }
  nearestFree(i, j) {
    if (this.free(i, j)) return [i, j];
    for (let r = 1; r < 8; r++) for (let dj = -r; dj <= r; dj++) for (let di = -r; di <= r; di++) if (this.free(i + di, j + dj)) return [i + di, j + dj];
    return [i, j];
  }
  find(x0, z0, x1, z1) {
    let [si, sj] = this.nearestFree(...this.cell(x0, z0)), [ti, tj] = this.nearestFree(...this.cell(x1, z1));
    const N = GW * GH, g = new Float32Array(N).fill(1e9), from = new Int32Array(N).fill(-1), closed = new Uint8Array(N);
    const open = [[0, si, sj]]; g[sj * GW + si] = 0;
    const h = (i, j) => Math.hypot(i - ti, j - tj);
    let guard = 0;
    while (open.length && guard++ < 12000) {
      let bi = 0; for (let k = 1; k < open.length; k++) if (open[k][0] < open[bi][0]) bi = k;
      const [, i, j] = open.splice(bi, 1)[0], id = j * GW + i;
      if (closed[id]) continue; closed[id] = 1;
      if (i === ti && j === tj) break;
      for (let dj = -1; dj <= 1; dj++) for (let di = -1; di <= 1; di++) {
        if (!di && !dj) continue;
        const ni = i + di, nj = j + dj; if (!this.free(ni, nj)) continue;
        if (di && dj && (!this.free(i + di, j) || !this.free(i, j + dj))) continue;
        const nid = nj * GW + ni, ng = g[id] + (di && dj ? 1.414 : 1);
        if (ng < g[nid]) { g[nid] = ng; from[nid] = id; open.push([ng + h(ni, nj), ni, nj]); }
      }
    }
    const tid = tj * GW + ti; if (from[tid] < 0 && tid !== sj * GW + si) return [{ x: x1, z: z1 }];
    const pts = []; for (let c = tid; c >= 0; c = from[c]) pts.push({ x: GX0 + (c % GW + 0.5) * CELL, z: GZ0 + (Math.floor(c / GW) + 0.5) * CELL });
    pts.reverse();
    // string-pull: drop points we can see past
    const out = [pts[0]];
    for (let k = 1; k < pts.length; k++) { if (!this.los(out[out.length - 1], pts[k + 1] || pts[k])) out.push(pts[k]); }
    out.push({ x: x1, z: z1 });
    return out.slice(1);
  }
  los(a, b) {
    const n = Math.ceil(Math.hypot(b.x - a.x, b.z - a.z) / (CELL * 0.5));
    for (let k = 1; k < n; k++) { const t = k / n; const [i, j] = this.cell(a.x + (b.x - a.x) * t, a.z + (b.z - a.z) * t); if (!this.free(i, j)) return false; }
    return true;
  }
}

// ---------- the character ----------
const SKIN = [0xf2c9a0, 0xd9a173, 0xa8714a, 0x7a4a2c, 0xf5d6b8];
const HAIR = [0x2b1d14, 0x5b3a21, 0xd9a441, 0x111111, 0x8a3b1f, 0x4a4a4a];

// One material for every character: colours live in vertex colours, so each
// character draws as 6 meshes (2 legs, torso, 2 arms, head) instead of 14.
const CHAR_MAT = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.78, metalness: 0, flatShading: true });
const _c = new THREE.Color();
function tinted(geo, hex, ox = 0, oy = 0, oz = 0, rx = 0) {
  const g = (geo.index ? geo.toNonIndexed() : geo.clone());
  if (rx) g.rotateX(rx);
  g.translate(ox, oy, oz);
  for (const k of Object.keys(g.attributes)) if (!['position', 'normal'].includes(k)) g.deleteAttribute(k);
  _c.setHex(hex); const n = g.attributes.position.count, col = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) { col[i * 3] = _c.r; col[i * 3 + 1] = _c.g; col[i * 3 + 2] = _c.b; }
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  return g;
}
const LIMB = {};   // shared base geometries
function limbGeos() {
  if (LIMB.leg) return LIMB;
  LIMB.leg = new THREE.BoxGeometry(0.16, 0.7, 0.18).translate(0, -0.35, 0);
  LIMB.shoe = new THREE.BoxGeometry(0.17, 0.08, 0.26);
  LIMB.body = new THREE.CylinderGeometry(0.2, 0.24, 0.62, 8).translate(0, 0.31, 0);
  LIMB.arm = new THREE.BoxGeometry(0.12, 0.56, 0.13).translate(0, -0.27, 0);
  LIMB.hand = new THREE.IcosahedronGeometry(0.07, 0);
  LIMB.head = new THREE.IcosahedronGeometry(0.2, 1);
  LIMB.hair = new THREE.SphereGeometry(0.215, 10, 6, 0, Math.PI * 2, 0, Math.PI * 0.55);
  LIMB.eye = new THREE.IcosahedronGeometry(0.028, 0);
  return LIMB;
}

export class Character {
  constructor(id, { color = '#3b82f6', seed = 1, standby = false } = {}) {
    this.id = id; this.g = new THREE.Group(); this.g.userData.agentId = id;
    const L = limbGeos();
    const shirt = standby ? 0x4b5563 : new THREE.Color(color).getHex();
    const skin = standby ? 0x6b7280 : SKIN[seed % SKIN.length];
    const hair = standby ? 0x374151 : HAIR[(seed >> 2) % HAIR.length];
    const pants = standby ? 0x374151 : 0x2f3b52, shoe = 0x1f2937;
    const mesh = (geos, parent, x = 0, y = 0, z = 0) => { const o = new THREE.Mesh(mergeGeometries(geos, false), CHAR_MAT); o.position.set(x, y, z); o.castShadow = true; parent.add(o); return o; };
    this.hip = new THREE.Group(); this.hip.position.y = 0.72; this.g.add(this.hip);
    this.legL = new THREE.Group(); this.legR = new THREE.Group();
    this.legL.position.set(-0.11, 0, 0); this.legR.position.set(0.11, 0, 0); this.hip.add(this.legL, this.legR);
    const legGeo = [tinted(L.leg, pants), tinted(L.shoe, shoe, 0, -0.7, 0.04)];
    mesh(legGeo, this.legL); mesh(legGeo, this.legR);
    this.torso = new THREE.Group(); this.torso.position.y = 0.0; this.hip.add(this.torso);
    mesh([tinted(L.body, shirt)], this.torso);
    this.armL = new THREE.Group(); this.armR = new THREE.Group();
    this.armL.position.set(-0.29, 0.56, 0); this.armR.position.set(0.29, 0.56, 0); this.torso.add(this.armL, this.armR);
    const armGeo = [tinted(L.arm, shirt), tinted(L.hand, skin, 0, -0.58, 0)];
    mesh(armGeo, this.armL); mesh(armGeo, this.armR);
    this.head = new THREE.Group(); this.head.position.y = 0.78; this.torso.add(this.head);
    const headGeo = [tinted(L.head, skin), tinted(L.hair, hair, 0, 0.02, -0.01, -0.25)];
    if (!standby) for (const x of [-0.07, 0.07]) headGeo.push(tinted(L.eye, 0x111827, x, 0.02, 0.18));
    mesh(headGeo, this.head);
    // Mood ring on the floor (also the selection marker)
    this.ring = new THREE.Mesh(new THREE.RingGeometry(0.42, 0.52, 28), new THREE.MeshBasicMaterial({ color: 0x22c55e, transparent: true, opacity: 0.0, depthWrite: false }));
    this.ring.rotation.x = -Math.PI / 2; this.ring.position.y = 0.14; this.g.add(this.ring);
    this.standby = standby;
    this.pos = new THREE.Vector3(); this.path = []; this.face = 0; this.pose = 'idle'; this.t = Math.random() * 10; this.speed = 1.6;
    this.walking = false; this.selected = false; this.visible = true; this.stepAcc = 0;
  }
  place(x, z) { this.pos.set(x, 0.12, z); this.g.position.copy(this.pos); }
  walkTo(grid, x, z) {
    if (Math.hypot(this.goal?.x - x, this.goal?.z - z) < 0.2 && (this.path.length || this.arrived)) return;
    this.goal = { x, z }; this.arrived = false;
    this.path = grid.find(this.pos.x, this.pos.z, x, z);
  }
  headWorld(v = new THREE.Vector3()) { return v.set(this.pos.x, this.pos.y + (this.pose === 'sit' ? 1.65 : 2.05), this.pos.z); }

  update(dt, onStep) {
    this.t += dt;
    // walking
    if (this.path.length) {
      const p = this.path[0], dx = p.x - this.pos.x, dz = p.z - this.pos.z, d = Math.hypot(dx, dz);
      const v = this.speed * dt;
      if (d <= v) { this.pos.x = p.x; this.pos.z = p.z; this.path.shift(); if (!this.path.length) this.arrived = true; }
      else { this.pos.x += dx / d * v; this.pos.z += dz / d * v; this.face = Math.atan2(dx, dz); }
      this.walking = true;
      this.stepAcc += dt; if (this.stepAcc > 0.32) { this.stepAcc = 0; onStep?.(this); }
    } else this.walking = false;
    if (!this.walking && this.wantFace !== undefined && this.arrived) this.face = lerpAngle(this.face, this.wantFace, Math.min(1, dt * 6));
    this.g.position.set(this.pos.x, this.pos.y, this.pos.z);
    this.g.rotation.y = lerpAngle(this.g.rotation.y, this.face, Math.min(1, dt * 10));
    this.#animate(dt);
    // ring
    const target = this.selected ? 0.9 : (this.standby ? 0 : 0.35);
    this.ring.material.opacity += (target - this.ring.material.opacity) * Math.min(1, dt * 6);
    const s = 1 + (this.selected ? Math.sin(this.t * 4) * 0.06 : 0); this.ring.scale.set(s, s, s);
  }

  #animate(dt) {
    const t = this.t, k = Math.min(1, dt * 10);
    let lL = 0, lR = 0, aL = 0, aR = 0, aLz = 0, aRz = 0, hipY = 0.72, tilt = 0, headX = 0, headY = 0, bob = 0;
    const pose = this.walking ? 'walk' : this.pose;
    switch (pose) {
      case 'walk': { const w = t * 9; lL = Math.sin(w) * 0.6; lR = -lL; aL = -lL * 0.8; aR = lL * 0.8; bob = Math.abs(Math.cos(w)) * 0.05; break; }
      case 'type': case 'build': aL = -1.1 + Math.sin(t * 18) * 0.08; aR = -1.1 + Math.cos(t * 17) * 0.08; headX = 0.15; tilt = 0.08; if (pose === 'build') { aR = -1.3 + Math.sin(t * 6) * 0.4; } break;
      case 'think': aR = -2.2; aRz = 0.5; headX = -0.15; headY = Math.sin(t * 0.7) * 0.25; aL = -0.4; break;
      case 'read': aL = -1.4; aR = -1.4; aLz = 0.3; aRz = -0.3; headX = 0.3; break;
      case 'inspect': aR = -1.2 + Math.sin(t * 1.5) * 0.2; headX = 0.35; headY = Math.sin(t * 0.9) * 0.4; tilt = 0.15; break;
      case 'talk': aR = -0.6 + Math.sin(t * 3.1) * 0.5; aL = -0.2 + Math.sin(t * 2.3) * 0.2; headY = Math.sin(t * 1.7) * 0.2; bob = Math.abs(Math.sin(t * 3)) * 0.02; break;
      case 'wave': aR = -2.8 + Math.sin(t * 9) * 0.3; aRz = 0.3; break;
      case 'file': aL = -0.9; aR = -0.9; tilt = 0.25; headX = 0.2; bob = Math.sin(t * 2) * 0.02; break;
      case 'drink': aR = -1.9 + Math.sin(t * 0.8) * 0.15; aRz = 0.4; headX = -0.1; break;
      case 'sit': lL = -1.45; lR = -1.45; hipY = 0.5; aL = -0.3; aR = -0.3; headY = Math.sin(t * 0.5) * 0.15; break;
      default: aL = Math.sin(t * 1.4) * 0.04; aR = -aL; bob = Math.sin(t * 2) * 0.008; headY = Math.sin(t * 0.37) * 0.15;
    }
    const L = (o, p, v) => { o[p] += (v - o[p]) * k; };
    L(this.legL.rotation, 'x', lL); L(this.legR.rotation, 'x', lR);
    L(this.armL.rotation, 'x', aL); L(this.armR.rotation, 'x', aR);
    L(this.armL.rotation, 'z', -0.08 + aLz); L(this.armR.rotation, 'z', 0.08 - aRz);
    L(this.torso.rotation, 'x', tilt); L(this.head.rotation, 'x', headX); L(this.head.rotation, 'y', headY);
    this.hip.position.y += (hipY + bob - this.hip.position.y) * k;
  }
}
function lerpAngle(a, b, t) { let d = ((b - a + Math.PI) % (Math.PI * 2)) - Math.PI; if (d < -Math.PI) d += Math.PI * 2; return a + d * t; }

// ---------- particles (sparkles, confetti) ----------
export class Bursts {
  constructor(scene) {
    this.n = 240; this.p = new Float32Array(this.n * 3); this.v = new Float32Array(this.n * 3); this.life = new Float32Array(this.n); this.c = new Float32Array(this.n * 3);
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(this.p, 3)); g.setAttribute('color', new THREE.BufferAttribute(this.c, 3));
    this.pts = new THREE.Points(g, new THREE.PointsMaterial({ size: 0.12, vertexColors: true, transparent: true, opacity: 0.95, depthWrite: false }));
    this.pts.frustumCulled = false; scene.add(this.pts); this.i = 0;
    for (let k = 0; k < this.n; k++) this.p[k * 3 + 1] = -99;
  }
  emit(x, y, z, count, colors, spread = 1, up = 2.5) {
    const col = new THREE.Color();
    for (let k = 0; k < count; k++) {
      const i = this.i = (this.i + 1) % this.n;
      this.p.set([x, y, z], i * 3);
      this.v.set([(Math.random() - 0.5) * spread * 2, up * (0.5 + Math.random()), (Math.random() - 0.5) * spread * 2], i * 3);
      col.set(colors[k % colors.length]); this.c.set([col.r, col.g, col.b], i * 3);
      this.life[i] = 1 + Math.random() * 0.5;
    }
  }
  update(dt) {
    let any = false;
    for (let i = 0; i < this.n; i++) {
      if (this.life[i] <= 0) continue; any = true;
      this.life[i] -= dt;
      this.v[i * 3 + 1] -= 4.5 * dt;
      for (let a = 0; a < 3; a++) this.p[i * 3 + a] += this.v[i * 3 + a] * dt;
      if (this.life[i] <= 0) this.p[i * 3 + 1] = -99;
    }
    if (any || this.was) { this.pts.geometry.attributes.position.needsUpdate = true; this.pts.geometry.attributes.color.needsUpdate = true; }
    this.was = any;
  }
}

// ---------- routine: where should this agent be right now? ----------
/**
 * decide(agent, ctx) -> { kind: 'station'|'need'|'idle'|'home', objectId?, x?, z?, pose, label }
 * ctx: { orders, objects (resolved, in room), hour, world }
 */
export function decide(agent, ctx) {
  // An order the person accepted is finished for the agent, even before its manager files it.
  const active = ctx.orders.find(o => o.agentId === agent.id && ['working', 'waiting', 'waiting-manager', 'queued'].includes(o.status) && (o.status !== 'queued' || o.mode === 'managed') && !(o.accepted && o.stage === 'done'));
  // Sent home to rest by the person: stays home until rested (orders wait).
  if (agent.resting) return { kind: 'home', x: 0, z: 18.5, label: 'Resting at home' };
  // A meeting the person or a manager opened is active work: attendees take their seat.
  if (ctx.meetingSeat) return { kind: 'meeting', objectId: ctx.meetingSeat, label: 'In a meeting', meetingId: ctx.meetingId };
  // Team rooms: an agent's own desk first, then any desk in the room.
  const objIn = kind => (kind === 'desk' && ctx.objects.find(o => o.id === agent.id + '-desk')) || ctx.objects.find(o => o.kind === kind);
  const h = ctx.hour, offHours = h >= WORK_DAY.end || h < WORK_DAY.start;
  const n = agent.needs || {}, tired = (n.energy ?? 80) < WORK_DAY.breakBelow;
  // Breaks happen in the break room (the lobby coffee and sofa if it is full).
  const brk = label => ({ kind: 'need', need: 'energy', objectId: ctx.breakSpot?.() || ((agent.id.length % 2) ? 'fx-coffee' : 'fx-sofa'), label, breakRoom: true });
  // Waiting on the person's approval (or on the manager) is not work: the agent
  // keeps normal hours and takes breaks instead of standing at the counter.
  const awaiting = active && (active.status === 'waiting' || active.status === 'waiting-manager' || (active.status === 'queued' && active.mode === 'managed'));
  if (awaiting && offHours) return { kind: 'home', x: 0, z: 18.5, label: active.status === 'waiting' ? 'Gone home · job waits for your approval' : 'Gone home · waiting on the manager' };
  if (awaiting && tired) return brk(active.status === 'waiting' ? 'On a break · job waits for you' : 'On a break');
  if (active) {
    const st = stageOf(active.stage);
    let id = null;
    if (st.station === 'counter') id = 'fx-counter';
    else if (st.station === 'school-desk') id = ctx.seat?.desk || 'sc-desk-1';     // a desk in the classroom
    else if (st.station === 'exam-table') id = ctx.seat?.table || 'sc-exam-1';     // the reviewer's table in the exam hall
    else if (st.station === 'shelf' && active.type === 'study' && !objIn('shelf')) id = 'sc-shelf';
    else id = objIn(st.station)?.id || objIn('desk')?.id;
    let label = active.status === 'waiting' ? (active.waiting === 'restate' ? 'Needs you: confirm goal' : active.waiting === 'premise' ? 'Needs you: flaw found' : 'Needs your approval') : st.label;
    // An order stopped on the agent's own questions waits at the question board.
    if (active.status === 'waiting' && ctx.asking) { id = 'mt-board'; label = 'Needs you: a question'; }
    return { kind: 'station', objectId: id, label, stage: st.id, orderId: active.id, waiting: active.status === 'waiting' };
  }
  if (offHours) return { kind: 'home', x: 0, z: 18.5, label: 'Gone home' };
  // A new question (from a meeting or a manager) gets pinned on the board once.
  if (ctx.toPin) return { kind: 'pin', objectId: 'mt-board', label: 'Pinning a question', questionId: ctx.toPin };
  if (tired) return brk('On a break');
  if (ctx.studyFor && objIn('shelf')) return { kind: 'need', need: 'memory', objectId: objIn('shelf').id, label: 'Studying for a retake' };
  if (ctx.studyFor) return { kind: 'need', need: 'memory', objectId: 'sc-shelf', label: 'Studying for a retake' };
  if ((n.memory ?? 80) < 40 && objIn('shelf')) return { kind: 'need', need: 'memory', objectId: objIn('shelf').id, label: 'Studying' };
  // Now and then (more often when Teamwork is low) an idle agent drops into the break room.
  if (ctx.social) { const spot = ctx.breakSpot?.(); if (spot) return { kind: 'social', objectId: spot, label: 'On a break', breakRoom: true }; }
  // idle: wander between the objects in the room
  const choices = ctx.objects.filter(o => CATALOG[o.kind]);
  if (!choices.length) { const r = ROOMS[agent.room]; return { kind: 'idle', x: (r.x0 + r.x1) / 2, z: (r.z0 + r.z1) / 2, label: '' }; }
  const o = choices[Math.floor(Math.random() * choices.length)];
  return { kind: 'idle', objectId: o.id, label: o.kind === 'shelf' ? 'Browsing the shelf' : o.kind === 'board' ? 'Sketching ideas' : o.kind === 'bench' ? 'Tinkering' : o.kind === 'terminal' ? 'Reading the news' : '' };
}
export { moodOf };
