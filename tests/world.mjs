// Builds the world headless (no GPU), counts draws per group, compares the school
// with the 0.2 build, and walks to every school and Commons spot.
import { fakeRenderer } from './env.mjs';
const root = process.argv[2] || '/home/user/sg/web';
const orig = process.argv[3] || '/home/user/sg/orig';
const THREE = await import(root + '/vendor/three.min.js');
const { World } = await import(root + '/js/world.js');
const { Grid } = await import(root + '/js/agents3d.js');
const D = await import(root + '/js/data.js');
let fails = 0; const ok = (c, m) => { if (!c) { fails++; console.log('FAIL', m); } };
const meshes = o => { let n = 0, v = 0; o.traverseVisible(x => { if (x.isMesh || x.isInstancedMesh || x.isPoints) { n++; v += x.geometry.attributes.position.count; } }); return { n, v }; };
const canvas = document.getElementById('scene');
for (const q of ['low', 'medium', 'high']) {
  const w = new World(canvas, q, { renderer: fakeRenderer() });
  const all = meshes(w.scene), sch = meshes(w.school.group), com = meshes(w.commons.group);
  console.log(`${q}: scene ${all.n} draw objects; school ${sch.n} (${sch.v} verts); commons ${com.n} (${com.v} verts); lights ${w.nightLights.length}`);
  ok(com.n <= sch.n + 2, `${q}: commons draws ${com.n} vs school ${sch.n}`);
  if (q === 'medium') {
    // the school must be unchanged by the refactor
    const W0 = (await import(orig + '/js/world.js')).World;
    const w0 = new W0(canvas, 'medium', { renderer: fakeRenderer() });
    const s0 = meshes(w0.school.group);
    console.log(`0.2 school: ${s0.n} draws, ${s0.v} verts; whole 0.2 scene ${meshes(w0.scene).n}`);
    ok(s0.n === sch.n && s0.v === sch.v, 'school geometry changed');
    for (const [k, v] of w0.school.stands) { const n = w.school.stands.get(k); ok(n && Math.abs(n.x - v.x) < 1e-6 && Math.abs(n.z - v.z) < 1e-6 && Math.abs(n.face - v.face) < 1e-6 && n.pose === v.pose, 'school stand moved ' + k); }
    // walks: from the lobby, a room, the school and home to every Commons and school spot
    const grid = new Grid(); grid.rebuild(w.blockers);
    const reach = (si, sj, ti, tj) => { const seen = new Set([si + ',' + sj]), q = [[si, sj]]; while (q.length) { const [i, j] = q.shift(); if (i === ti && j === tj) return true; for (const [a, b] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { const k = (i + a) + ',' + (j + b); if (!seen.has(k) && grid.free(i + a, j + b)) { seen.add(k); q.push([i + a, j + b]); } } } return false; };
    const starts = [[0, 4], [-4.5, -3.5], [4.5, -3.5], [14, -3], [0, 18.5], [-16.5, -2]];
    const spots = [...D.MEETING_SEATS, ...D.BREAK_SPOTS, 'mt-board', ...w.school.stands.keys()];
    let walks = 0;
    for (const [sx, sz] of starts) for (const id of spots) {
      const sp = w.standPoint(id); const path = grid.find(sx, sz, sp.x, sp.z); walks++;
      // every leg but the last (into the seat) must be clear
      let prev = { x: sx, z: sz }, bad = false;
      const [ti, tj] = grid.nearestFree(...grid.cell(sp.x, sp.z)), [si, sj] = grid.nearestFree(...grid.cell(sx, sz));
      if (!reach(si, sj, ti, tj)) bad = true;
      if (path.length === 1 && !grid.los({ x: sx, z: sz }, { x: -24 + (ti + 0.5) * 0.5, z: -22 + (tj + 0.5) * 0.5 })) bad = true;
      for (let i = 0; i < path.length - 1; i++) { if (i > 0 && !grid.los(prev, path[i])) bad = true; prev = path[i]; }
      // the last leg reaches the free cell nearest the spot, and that cell is close to it
      const tf = { x: -24 + (ti + 0.5) * 0.5, z: -22 + (tj + 0.5) * 0.5 };
      if (path.length > 1 && !grid.los(prev, tf)) bad = true;
      if (Math.hypot(tf.x - sp.x, tf.z - sp.z) > 1.2) bad = true;
      ok(!bad, `walk from ${sx},${sz} to ${id}`);
    }
    console.log(`walks checked: ${walks}`);
    // seats face their table, spots face what they use
    const face = id => w.standPoint(id).face, near = (a, b) => Math.abs(Math.atan2(Math.sin(a - b), Math.cos(a - b))) < 0.01;
    for (const i of [1, 2, 3]) ok(near(face('mt-seat-' + i), 0), 'north seats face +z');
    for (const i of [4, 5, 6]) ok(near(Math.abs(face('mt-seat-' + i)), Math.PI), 'south seats face -z');
    ok(near(face('br-seat-1'), Math.PI / 2) && near(face('br-seat-2'), -Math.PI / 2), 'stools face the table');
    ok(w.standPoint('br-sofa-1').pose === 'sit' && w.standPoint('br-coffee').pose === 'drink' && w.standPoint('mt-board').pose === 'inspect', 'poses');
    for (const id of D.MEETING_SEATS.concat(D.BREAK_SPOTS)) ok(w.standPoint(id), 'missing spot ' + id);
    // Commons inside its rooms; nothing overlapping a wall
    for (const f of D.COMMONS_FIXTURES) { const r = D.COMMONS.rooms[f.room]; ok(f.x > r.x0 + 0.2 && f.x < r.x1 - 0.2 && f.z > r.z0 + 0.2 && f.z < r.z1 - 0.2, 'outside room ' + f.id); }
  }
}
console.log(fails ? `${fails} FAILED` : 'world: all checks pass');
process.exit(fails ? 1 : 0);
