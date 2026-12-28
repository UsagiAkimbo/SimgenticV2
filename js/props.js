// Simgentic 0.2 — low-poly furniture, built from boxes and cylinders.
// Every mesh shares a small set of materials so the office stays cheap to draw.

import * as THREE from '../vendor/three.min.js';
import { mergeGeometries } from '../vendor/three.min.js';

const M = {};
export function mat(hex, o = {}) {
  const k = hex + JSON.stringify(o);
  if (!M[k]) M[k] = new THREE.MeshStandardMaterial({ color: hex, roughness: o.r ?? 0.75, metalness: o.m ?? 0, flatShading: true, emissive: o.e ?? 0x000000, emissiveIntensity: o.ei ?? 1, transparent: !!o.t, opacity: o.t ?? 1 });
  return M[k];
}
const G = {};
const box = (w, h, d) => (G[`b${w},${h},${d}`] ||= new THREE.BoxGeometry(w, h, d));
const cyl = (rt, rb, h, s = 10) => (G[`c${rt},${rb},${h},${s}`] ||= new THREE.CylinderGeometry(rt, rb, h, s));
const sph = (r, d = 1) => (G[`s${r},${d}`] ||= new THREE.IcosahedronGeometry(r, d));

function part(g, geo, m, x, y, z, ry = 0) {
  const mesh = new THREE.Mesh(geo, m);
  mesh.position.set(x, y, z); mesh.rotation.y = ry;
  mesh.castShadow = true; mesh.receiveShadow = true;
  g.add(mesh); return mesh;
}

const WOOD = 0xb07a4f, WOOD_D = 0x7a5232, METAL = 0x8b95a1, DARK = 0x2b3240, WHITE = 0xf4f1ea, PAPER = 0xfaf7ef;

const builders = {
  desk(g) {
    part(g, box(1.8, 0.08, 0.8), mat(WOOD), 0, 0.74, 0);
    for (const [x, z] of [[-0.82, -0.32], [0.82, -0.32], [-0.82, 0.32], [0.82, 0.32]]) part(g, box(0.07, 0.72, 0.07), mat(WOOD_D), x, 0.36, z);
    part(g, box(0.6, 0.38, 0.04), mat(DARK, { r: 0.4 }), 0, 1.03, -0.22);
    g.userData.screen = part(g, box(0.54, 0.31, 0.01), mat(0x86c5ff, { e: 0x3a8de0, ei: 0.6 }), 0, 1.03, -0.195);
    part(g, box(0.5, 0.02, 0.16), mat(0xd9dde3), 0, 0.79, 0.08);
    part(g, box(0.22, 0.03, 0.3), mat(PAPER), 0.6, 0.79, 0.05, 0.3);
    part(g, cyl(0.05, 0.04, 0.1, 8), mat(0xe76f51), -0.65, 0.83, -0.1);
    // chair
    part(g, box(0.5, 0.07, 0.5), mat(0x3d5a80), 0, 0.48, 0.65);
    part(g, box(0.5, 0.55, 0.07), mat(0x3d5a80), 0, 0.78, 0.92);
    part(g, cyl(0.03, 0.03, 0.45, 6), mat(METAL, { m: 0.6, r: 0.4 }), 0, 0.23, 0.65);
    g.userData.stand = new THREE.Vector3(0, 0, 0.75); g.userData.pose = 'type';
  },
  cabinet(g) {
    part(g, box(0.6, 1.3, 0.6), mat(0x9aa6b2, { m: 0.3, r: 0.5 }), 0, 0.65, 0);
    for (let i = 0; i < 3; i++) {
      part(g, box(0.54, 0.36, 0.02), mat(0xb6c0ca, { m: 0.3, r: 0.5 }), 0, 0.25 + i * 0.42, 0.31);
      part(g, box(0.16, 0.03, 0.03), mat(DARK), 0, 0.33 + i * 0.42, 0.33);
    }
    g.userData.stand = new THREE.Vector3(0, 0, 0.8); g.userData.pose = 'file';
  },
  shelf(g) {
    part(g, box(1.8, 1.9, 0.4), mat(WOOD_D), 0, 0.95, -0.02);
    const cols = [0xe63946, 0x457b9d, 0xf4a261, 0x2a9d8f, 0x8d99ae, 0xe9c46a, 0x6d597a];
    for (let s = 0; s < 4; s++) {
      part(g, box(1.7, 0.04, 0.36), mat(WOOD), 0, 0.15 + s * 0.45, 0.02);
      let x = -0.78;
      for (let b = 0; b < 11; b++) {
        const w = 0.07 + ((b * 7 + s * 3) % 5) * 0.015, h = 0.26 + ((b * 5 + s) % 4) * 0.03;
        part(g, box(w, h, 0.26), mat(cols[(b + s * 2) % cols.length]), x + w / 2, 0.17 + s * 0.45 + h / 2, 0.04);
        x += w + 0.02; if (x > 0.75) break;
      }
    }
    g.userData.stand = new THREE.Vector3(0, 0, 0.8); g.userData.pose = 'read';
  },
  terminal(g) {
    part(g, box(0.8, 0.06, 0.6), mat(0xdfe3e8), 0, 0.74, 0);
    part(g, box(0.06, 0.72, 0.5), mat(METAL), -0.35, 0.36, 0); part(g, box(0.06, 0.72, 0.5), mat(METAL), 0.35, 0.36, 0);
    part(g, box(0.62, 0.42, 0.05), mat(DARK, { r: 0.3 }), 0, 1.06, -0.15);
    g.userData.screen = part(g, box(0.56, 0.36, 0.01), mat(0x6ee7b7, { e: 0x10b981, ei: 0.7 }), 0, 1.06, -0.12);
    part(g, cyl(0.12, 0.12, 0.03, 12), mat(0xcbd5e1), 0.25, 0.79, 0.12);
    // little antenna dish: reads as "connected to the world"
    part(g, cyl(0.01, 0.01, 0.3, 4), mat(METAL), 0.28, 1.42, -0.18);
    part(g, sph(0.05, 0), mat(0xef4444, { e: 0xef4444, ei: 0.8 }), 0.28, 1.58, -0.18);
    g.userData.stand = new THREE.Vector3(0, 0, 0.7); g.userData.pose = 'type';
  },
  board(g) {
    part(g, box(1.8, 1.1, 0.05), mat(WHITE, { r: 0.3 }), 0, 1.45, 0);
    part(g, box(1.9, 0.06, 0.08), mat(METAL), 0, 0.88, 0.02);
    part(g, box(1.9, 0.05, 0.07), mat(METAL), 0, 2.02, 0);
    for (const x of [-0.85, 0.85]) part(g, box(0.05, 0.9, 0.05), mat(METAL), x, 0.45, 0);
    const notes = [[-0.6, 1.7, 0xfde047], [-0.35, 1.72, 0xf9a8d4], [-0.62, 1.42, 0x93c5fd], [0.5, 1.68, 0xfde047], [0.62, 1.38, 0x86efac]];
    for (const [x, y, c] of notes) part(g, box(0.2, 0.2, 0.01), mat(c), x, y, 0.03);
    for (let i = 0; i < 4; i++) part(g, box(0.55, 0.02, 0.01), mat(0x334155), 0.02, 1.75 - i * 0.14, 0.03);
    part(g, box(0.4, 0.02, 0.01), mat(0xef4444), 0.05, 1.18, 0.03, 0);
    g.userData.stand = new THREE.Vector3(0.2, 0, 0.9); g.userData.pose = 'think';
  },
  bench(g) {
    part(g, box(1.9, 0.1, 0.9), mat(0xc2884f), 0, 0.88, 0);
    part(g, box(1.8, 0.06, 0.8), mat(WOOD_D), 0, 0.3, 0);
    for (const [x, z] of [[-0.88, -0.38], [0.88, -0.38], [-0.88, 0.38], [0.88, 0.38]]) part(g, box(0.09, 0.88, 0.09), mat(WOOD_D), x, 0.44, z);
    part(g, box(1.8, 0.7, 0.04), mat(0x64748b), 0, 1.3, -0.43);
    for (let i = 0; i < 6; i++) part(g, box(0.04, 0.22, 0.04), mat(i % 2 ? 0xf59e0b : 0x94a3b8), -0.7 + i * 0.28, 1.4, -0.38);
    part(g, box(0.5, 0.25, 0.35), mat(0x1e293b), -0.45, 1.06, 0.05);
    g.userData.screen = part(g, box(0.44, 0.18, 0.01), mat(0x93c5fd, { e: 0x3b82f6, ei: 0.7 }), -0.45, 1.08, 0.23);
    part(g, box(0.35, 0.1, 0.25), mat(0xe2e8f0), 0.4, 0.98, 0.1);
    part(g, cyl(0.03, 0.03, 0.4, 6), mat(0xef4444), 0.2, 0.96, -0.1, 1.2);
    g.userData.stand = new THREE.Vector3(0, 0, 0.85); g.userData.pose = 'build';
  },
  review(g) {
    part(g, box(1.8, 0.08, 0.9), mat(0x5b6b7a), 0, 0.76, 0);
    for (const [x, z] of [[-0.8, -0.35], [0.8, -0.35], [-0.8, 0.35], [0.8, 0.35]]) part(g, box(0.07, 0.74, 0.07), mat(DARK), x, 0.37, z);
    part(g, box(0.36, 0.02, 0.48), mat(PAPER), -0.35, 0.81, 0.05, 0.1);
    part(g, box(0.36, 0.02, 0.48), mat(PAPER), 0.15, 0.81, 0.02, -0.08);
    // the lamp
    part(g, cyl(0.1, 0.12, 0.04, 10), mat(DARK), 0.65, 0.82, -0.25);
    part(g, cyl(0.015, 0.015, 0.5, 5), mat(METAL), 0.65, 1.07, -0.25);
    g.userData.glow = part(g, cyl(0.06, 0.16, 0.14, 10), mat(0xfacc15, { e: 0xfacc15, ei: 0.5 }), 0.55, 1.3, -0.18);
    // checkmark plaque
    part(g, box(0.3, 0.3, 0.03), mat(0x16a34a), -0.7, 1.05, -0.4);
    part(g, box(0.15, 0.04, 0.01), mat(WHITE), -0.74, 1.02, -0.38, 0).rotation.z = -0.8;
    part(g, box(0.08, 0.04, 0.01), mat(WHITE), -0.8, 1.0, -0.38, 0).rotation.z = 0.8;
    g.userData.stand = new THREE.Vector3(0, 0, 0.85); g.userData.pose = 'inspect';
  },
  counter(g) {
    part(g, box(3.2, 1.0, 0.8), mat(0x4b6a88), 0, 0.5, 0);
    part(g, box(3.3, 0.06, 0.9), mat(0xe9e3d5), 0, 1.03, 0);
    part(g, box(0.5, 0.2, 0.06), mat(0xfacc15, { e: 0xf59e0b, ei: 0.5 }), 0, 1.25, 0.1);
    part(g, cyl(0.08, 0.1, 0.06, 10), mat(METAL, { m: 0.7, r: 0.3 }), 1.1, 1.09, 0.1);
    part(g, box(0.3, 0.02, 0.22), mat(PAPER), -1.0, 1.07, 0.1, 0.2);
    g.userData.stand = new THREE.Vector3(0, 0, 0.9); g.userData.pose = 'talk';
  },
  coffee(g) {
    part(g, box(0.6, 0.9, 0.5), mat(0x374151), 0, 0.45, 0);
    part(g, box(0.5, 0.55, 0.45), mat(0xb91c1c, { r: 0.4 }), 0, 1.18, 0);
    part(g, box(0.2, 0.08, 0.05), mat(0x111827), 0, 1.2, 0.24);
    part(g, cyl(0.05, 0.04, 0.09, 8), mat(WHITE), 0, 0.98, 0.15);
    g.userData.glow = part(g, box(0.06, 0.06, 0.01), mat(0x22c55e, { e: 0x22c55e, ei: 1 }), 0.17, 1.35, 0.23);
    g.userData.stand = new THREE.Vector3(0, 0, 0.7); g.userData.pose = 'drink';
  },
  sofa(g) {
    part(g, box(2.0, 0.42, 0.85), mat(0x6d8a96), 0, 0.3, 0);
    part(g, box(2.0, 0.6, 0.22), mat(0x5c7783), 0, 0.68, -0.32);
    for (const x of [-0.95, 0.95]) part(g, box(0.18, 0.55, 0.85), mat(0x5c7783), x, 0.45, 0);
    part(g, box(0.5, 0.35, 0.12), mat(0xf4a261), -0.5, 0.65, -0.15, 0.2);
    g.userData.stand = new THREE.Vector3(0, 0, 0.1); g.userData.pose = 'sit'; g.userData.sitY = 0.5;
  },
  plant(g) {
    part(g, cyl(0.22, 0.17, 0.4, 10), mat(0xd97757), 0, 0.2, 0);
    part(g, cyl(0.2, 0.2, 0.04, 10), mat(0x5a3d2b), 0, 0.39, 0);
        for (let i = 0; i < 5; i++) {
      const a = i / 5 * Math.PI * 2;
      const leaf = part(g, sph(0.2 + (i % 2) * 0.06, 0), mat(i % 2 ? 0x3f9b4a : 0x58b368), Math.cos(a) * 0.12, 0.65 + (i % 3) * 0.12, Math.sin(a) * 0.12);
      leaf.scale.set(1, 1.4, 1);
    }
    g.userData.swayAll = true;
  },
  lamp(g) {
    part(g, cyl(0.18, 0.2, 0.04, 10), mat(DARK), 0, 0.02, 0);
    part(g, cyl(0.02, 0.02, 1.5, 6), mat(METAL, { m: 0.6 }), 0, 0.77, 0);
    g.userData.glow = part(g, cyl(0.16, 0.26, 0.3, 12), mat(0xfff1c1, { e: 0xffd27a, ei: 0.2 }), 0, 1.6, 0);
    g.userData.lamp = true;
  },

  // ---------- school (0.2) ----------
  schooldesk(g) {
    // A student desk; the agent sits on the +z side, facing -z.
    part(g, box(1.0, 0.06, 0.6), mat(0xd8b384), 0, 0.72, 0);
    part(g, box(0.96, 0.22, 0.04), mat(0x8b95a1, { m: 0.5, r: 0.45 }), 0, 0.58, -0.27);
    for (const [x, z] of [[-0.45, -0.25], [0.45, -0.25], [-0.45, 0.25], [0.45, 0.25]]) part(g, box(0.05, 0.7, 0.05), mat(METAL, { m: 0.5, r: 0.45 }), x, 0.35, z);
    part(g, box(0.34, 0.03, 0.25), mat(0x3b82f6), -0.18, 0.765, -0.02, 0.15);
    part(g, box(0.3, 0.012, 0.22), mat(PAPER), 0.22, 0.756, 0.05, -0.1);
    part(g, box(0.16, 0.012, 0.012), mat(0xfacc15), 0.25, 0.77, 0.1, 0.5);
    // chair
    part(g, box(0.44, 0.05, 0.42), mat(0x2f6f73), 0, 0.45, 0.55);
    part(g, box(0.44, 0.36, 0.05), mat(0x2f6f73), 0, 0.72, 0.76);
    for (const [x, z] of [[-0.19, 0.37], [0.19, 0.37], [-0.19, 0.73], [0.19, 0.73]]) part(g, box(0.035, 0.43, 0.035), mat(METAL, { m: 0.5, r: 0.45 }), x, 0.215, z);
    g.userData.stand = new THREE.Vector3(0, 0, 0.6); g.userData.pose = 'type';
  },
  examtable(g) {
    // A long grading table: the agent stands at +z, the reviewer's chair is at -z.
    part(g, box(2.4, 0.07, 0.9), mat(0x7a5232), 0, 0.76, 0);
    for (const [x, z] of [[-1.12, -0.38], [1.12, -0.38], [-1.12, 0.38], [1.12, 0.38]]) part(g, box(0.07, 0.74, 0.07), mat(DARK), x, 0.37, z);
    part(g, box(2.2, 0.05, 0.05), mat(DARK), 0, 0.2, 0);
    for (let i = 0; i < 4; i++) part(g, box(0.3, 0.02, 0.4), mat(PAPER), -0.75 + (i % 2) * 0.02, 0.81 + i * 0.022, 0.05, (i % 2 ? 0.05 : -0.04));
    part(g, box(0.3, 0.012, 0.4), mat(PAPER), 0.15, 0.806, 0.12, 0.12);
    part(g, box(0.12, 0.012, 0.03), mat(0xdc2626), 0.12, 0.815, 0.05, 0.12);
    // grading stamp and an hourglass
    part(g, cyl(0.06, 0.07, 0.05, 10), mat(0xdc2626), 0.7, 0.82, 0.1);
    part(g, cyl(0.025, 0.025, 0.12, 6), mat(0x7a5232), 0.7, 0.9, 0.1);
    part(g, cyl(0.07, 0.01, 0.12, 8), mat(0xf4f1ea, { r: 0.2 }), 0.95, 0.86, -0.12);
    part(g, cyl(0.01, 0.07, 0.12, 8), mat(0xf4f1ea, { r: 0.2 }), 0.95, 0.98, -0.12);
    part(g, cyl(0.08, 0.08, 0.02, 8), mat(0x7a5232), 0.95, 0.8, -0.12);
    part(g, cyl(0.08, 0.08, 0.02, 8), mat(0x7a5232), 0.95, 1.05, -0.12);
    // reviewer's chair, facing the agent
    part(g, box(0.48, 0.06, 0.45), mat(0x4b5563), 0, 0.47, -0.72);
    part(g, box(0.48, 0.5, 0.06), mat(0x4b5563), 0, 0.78, -0.95);
    part(g, cyl(0.03, 0.03, 0.44, 6), mat(METAL, { m: 0.6, r: 0.4 }), 0, 0.22, -0.72);
    part(g, cyl(0.22, 0.22, 0.03, 8), mat(DARK), 0, 0.02, -0.72);
    g.userData.stand = new THREE.Vector3(0, 0, 0.85); g.userData.pose = 'inspect';
  },
  chalkboard(g) {
    // A rolling chalkboard on legs (free-standing, so it stays when walls drop).
    part(g, box(2.4, 1.3, 0.06), mat(0x7a5232), 0, 1.5, 0);
    part(g, box(2.24, 1.14, 0.02), mat(0x24473a, { r: 0.95 }), 0, 1.5, 0.035);
    part(g, box(2.3, 0.05, 0.12), mat(0x7a5232), 0, 0.86, 0.06);
    for (const x of [-1.05, 1.05]) { part(g, box(0.07, 0.86, 0.07), mat(0x7a5232), x, 0.43, 0); part(g, box(0.07, 0.05, 0.6), mat(DARK), x, 0.03, 0); }
    // chalk writing: a few strokes, a boxed sum and a tick
    for (let i = 0; i < 4; i++) part(g, box(0.5 + (i * 37 % 5) * 0.08, 0.025, 0.005), mat(0xf1f5f9), -0.55, 1.88 - i * 0.16, 0.048);
    part(g, box(0.5, 0.025, 0.005), mat(0xf1f5f9), 0.55, 1.82, 0.048);
    part(g, box(0.5, 0.025, 0.005), mat(0xf1f5f9), 0.55, 1.5, 0.048);
    part(g, box(0.025, 0.34, 0.005), mat(0xf1f5f9), 0.3, 1.66, 0.048);
    part(g, box(0.025, 0.34, 0.005), mat(0xf1f5f9), 0.8, 1.66, 0.048);
    part(g, box(0.2, 0.03, 0.005), mat(0xfde047), 0.5, 1.25, 0.048).rotation.z = -0.7;
    part(g, box(0.1, 0.03, 0.005), mat(0xfde047), 0.38, 1.22, 0.048).rotation.z = 0.7;
    part(g, box(0.08, 0.02, 0.02), mat(0xf1f5f9), -0.6, 0.9, 0.1);
    part(g, box(0.12, 0.05, 0.05), mat(0xf4a261), 0.6, 0.91, 0.1);
    g.userData.stand = new THREE.Vector3(0.6, 0, 0.9); g.userData.pose = 'think';
  },
  diploma(g) {
    // A framed diploma on a small easel. Later steps hang these in an agent's room.
    for (const [x, rz] of [[-0.22, 0.12], [0.22, -0.12]]) part(g, box(0.04, 1.3, 0.04), mat(0x7a5232), x, 0.62, 0.06).rotation.z = rz;
    part(g, box(0.04, 1.2, 0.04), mat(0x7a5232), 0, 0.58, -0.2).rotation.x = -0.3;
    part(g, box(0.7, 0.04, 0.08), mat(0x7a5232), 0, 0.82, 0.08);
    part(g, box(0.66, 0.52, 0.04), mat(0xb8862b, { r: 0.45, m: 0.3 }), 0, 1.12, 0.07);
    part(g, box(0.56, 0.42, 0.01), mat(0xfaf3dc), 0, 1.12, 0.095);
    for (let i = 0; i < 3; i++) part(g, box(0.36 - i * 0.08, 0.018, 0.004), mat(0x334155), 0, 1.24 - i * 0.07, 0.1);
    part(g, cyl(0.05, 0.05, 0.012, 10), mat(0xb91c1c), 0.16, 0.98, 0.1).rotation.x = Math.PI / 2;
    part(g, box(0.03, 0.1, 0.004), mat(0xb91c1c), 0.13, 0.92, 0.1).rotation.z = 0.25;
    part(g, box(0.03, 0.1, 0.004), mat(0xb91c1c), 0.19, 0.92, 0.1).rotation.z = -0.25;
    g.userData.stand = new THREE.Vector3(0, 0, 0.75); g.userData.pose = 'inspect';
  },
  wallframe(g) {
    // A diploma hung on an agent's room wall (no floor space, no blocker).
    part(g, box(0.56, 0.44, 0.04), mat(0xb8862b, { r: 0.45, m: 0.3 }), 0, 2.2, 0.04);
    part(g, box(0.46, 0.34, 0.01), mat(0xfaf3dc), 0, 2.2, 0.065);
    for (let i = 0; i < 3; i++) part(g, box(0.3 - i * 0.07, 0.016, 0.004), mat(0x334155), 0, 2.29 - i * 0.06, 0.072);
    part(g, cyl(0.045, 0.045, 0.01, 10), mat(0xb91c1c), 0.13, 2.08, 0.072).rotation.x = Math.PI / 2;
    g.userData.stand = new THREE.Vector3(0, 0, 1.0); g.userData.pose = 'inspect';
  },
  honorboard(g) {
    // A display board of framed diplomas: the school's wall of honor.
    part(g, box(2.1, 1.3, 0.06), mat(0x1f3b57), 0, 1.5, 0);
    part(g, box(2.2, 0.16, 0.08), mat(0xb8862b, { r: 0.45, m: 0.3 }), 0, 2.2, 0.01);
    for (const x of [-0.95, 0.95]) { part(g, box(0.07, 0.9, 0.07), mat(DARK), x, 0.45, 0); part(g, box(0.07, 0.05, 0.5), mat(DARK), x, 0.03, 0); }
    for (let r = 0; r < 2; r++) for (let c = 0; c < 3; c++) {
      const x = -0.62 + c * 0.62, y = 1.78 - r * 0.55;
      part(g, box(0.44, 0.34, 0.03), mat(0xb8862b, { r: 0.45, m: 0.3 }), x, y, 0.04);
      part(g, box(0.36, 0.26, 0.01), mat(0xfaf3dc), x, y, 0.058);
      part(g, cyl(0.03, 0.03, 0.01, 8), mat(0xb91c1c), x + 0.11, y - 0.07, 0.065).rotation.x = Math.PI / 2;
    }
    g.userData.stand = new THREE.Vector3(0, 0, 0.9); g.userData.pose = 'inspect';
  },
  globe(g) {
    part(g, cyl(0.3, 0.3, 0.04, 12), mat(0x7a5232), 0, 0.7, 0);
    part(g, cyl(0.04, 0.06, 0.68, 6), mat(0x7a5232), 0, 0.34, 0);
    part(g, cyl(0.2, 0.24, 0.04, 10), mat(0x7a5232), 0, 0.02, 0);
    part(g, cyl(0.03, 0.05, 0.12, 6), mat(METAL, { m: 0.6, r: 0.4 }), 0, 0.78, 0);
    part(g, sph(0.24, 1), mat(0x3b82c4, { r: 0.5 }), 0, 1.06, 0);
    for (const [a, b, s] of [[0.4, 0.3, 0.1], [2.2, -0.2, 0.12], [4.1, 0.5, 0.08], [5.2, -0.5, 0.07]]) {
      const l = part(g, sph(s, 0), mat(0x4caf50), Math.cos(a) * Math.cos(b) * 0.2, 1.06 + Math.sin(b) * 0.2, Math.sin(a) * Math.cos(b) * 0.2);
      l.scale.set(1, 0.6, 1);
    }
    g.userData.stand = new THREE.Vector3(0, 0, 0.7); g.userData.pose = 'inspect';
  },

  // ---------- the Commons (0.3) ----------
  conftable(g) {
    // A long meeting table: dark wood top on two pedestals, notepads, glasses
    // and a speakerphone in the middle.
    part(g, box(3.6, 0.08, 1.3), mat(0x6b4a2f, { r: 0.55 }), 0, 0.74, 0);
    part(g, box(3.5, 0.04, 1.2), mat(0x5a3d26, { r: 0.6 }), 0, 0.69, 0);
    for (const x of [-1.1, 1.1]) { part(g, box(0.5, 0.66, 0.36), mat(0x3f2c1d), x, 0.35, 0); part(g, box(0.8, 0.04, 0.7), mat(DARK), x, 0.02, 0); }
    part(g, cyl(0.16, 0.18, 0.05, 3), mat(0x1f2937, { r: 0.35 }), 0, 0.805, 0);
    g.userData.puck = part(g, cyl(0.03, 0.03, 0.012, 8), mat(0x22c55e, { e: 0x22c55e, ei: 0.8 }), 0, 0.835, 0.05);
    for (const x of [-1.2, 0, 1.2]) for (const z of [-0.38, 0.38]) {
      part(g, box(0.22, 0.012, 0.3), mat(PAPER), x + 0.08, 0.786, z, z > 0 ? 0.1 : -0.1);
      part(g, box(0.14, 0.012, 0.012), mat(0x1f6f9c), x + 0.08, 0.795, z + (z > 0 ? -0.05 : 0.05), 0.4);
      part(g, cyl(0.04, 0.035, 0.11, 8), mat(0xdbeafe, { r: 0.15 }), x - 0.22, 0.835, z * 0.85);
    }
  },
  mchair(g) {
    // A meeting chair. Its front (+z) is the way the sitter faces; the back is at -z.
    part(g, box(0.48, 0.07, 0.46), mat(0x2f4b6e), 0, 0.46, 0);
    part(g, box(0.48, 0.5, 0.07), mat(0x2f4b6e), 0, 0.76, -0.22);
    for (const x of [-0.25, 0.25]) part(g, box(0.05, 0.05, 0.36), mat(DARK), x, 0.64, -0.02);
    part(g, cyl(0.03, 0.03, 0.4, 6), mat(METAL, { m: 0.6, r: 0.4 }), 0, 0.22, 0);
    part(g, cyl(0.24, 0.24, 0.03, 5), mat(DARK), 0, 0.02, 0);
    g.userData.stand = new THREE.Vector3(0, 0, 0); g.userData.pose = 'sit'; g.userData.faceFront = true;
  },
  callscreen(g) {
    // A wall-height call screen on a stand. The picture is a canvas the world draws.
    for (const x of [-0.9, 0.9]) { part(g, box(0.07, 1.5, 0.07), mat(DARK), x, 0.75, -0.05); part(g, box(0.07, 0.05, 0.6), mat(DARK), x, 0.03, 0); }
    part(g, box(2.3, 1.36, 0.08), mat(0x111827, { r: 0.35 }), 0, 1.55, 0);
    part(g, box(0.16, 0.06, 0.06), mat(0x111827), 0, 2.27, 0.02);
    part(g, cyl(0.02, 0.02, 0.012, 8), mat(0x22c55e, { e: 0x22c55e, ei: 0.8 }), 0.05, 2.27, 0.05).rotation.x = Math.PI / 2;
    part(g, box(1.2, 0.1, 0.12), mat(0x374151), 0, 0.82, 0.04);
    g.userData.stand = new THREE.Vector3(0, 0, 1.2); g.userData.pose = 'talk';
  },
  qboard(g) {
    // A free-standing cork board for agents' questions; the notes are a canvas the world draws.
    part(g, box(2.0, 1.2, 0.06), mat(0x7a5232), 0, 1.5, 0);
    part(g, box(1.88, 1.08, 0.02), mat(0xc79a62, { r: 0.95 }), 0, 1.5, 0.035);
    for (const x of [-0.9, 0.9]) { part(g, box(0.07, 0.92, 0.07), mat(0x7a5232), x, 0.46, 0); part(g, box(0.07, 0.05, 0.55), mat(DARK), x, 0.03, 0); }
    part(g, box(2.0, 0.05, 0.1), mat(0x7a5232), 0, 0.92, 0.05);
    part(g, box(0.1, 0.04, 0.06), mat(0xfde047), -0.6, 0.96, 0.06);
    part(g, box(0.1, 0.04, 0.06), mat(0xf472b6), -0.45, 0.96, 0.06);
    g.userData.stand = new THREE.Vector3(0, 0, 0.9); g.userData.pose = 'inspect';
  },
  credenza(g) {
    part(g, box(1.6, 0.72, 0.45), mat(0x8a6a4a), 0, 0.36, 0);
    part(g, box(1.64, 0.04, 0.49), mat(0x5a3d26), 0, 0.74, 0);
    for (const x of [-0.4, 0.4]) part(g, box(0.02, 0.5, 0.01), mat(0x5a3d26), x, 0.38, 0.226);
    part(g, cyl(0.08, 0.07, 0.26, 10), mat(0xdbeafe, { r: 0.15 }), -0.45, 0.89, 0);
    for (let i = 0; i < 4; i++) part(g, cyl(0.04, 0.035, 0.1, 8), mat(WHITE), -0.1 + i * 0.12, 0.81, 0.05);
    part(g, box(0.3, 0.08, 0.22), mat(0x1f6f9c), 0.5, 0.8, 0);
  },
  kitchenette(g) {
    // Base cabinets with a counter, sink, coffee maker and microwave. Front faces +z.
    part(g, box(2.6, 0.86, 0.6), mat(0xe7ecef), 0, 0.43, 0);
    part(g, box(2.64, 0.05, 0.64), mat(0x37474f, { r: 0.45 }), 0, 0.885, 0);
    for (const x of [-0.98, -0.33, 0.33, 0.98]) part(g, box(0.6, 0.7, 0.01), mat(0xd5dde2), x, 0.45, 0.301);
    part(g, box(0.5, 0.02, 0.36), mat(0x9aa5ad, { m: 0.5, r: 0.35 }), 0.15, 0.905, 0.02);
    part(g, box(0.04, 0.26, 0.04), mat(METAL, { m: 0.6, r: 0.35 }), 0.15, 1.04, -0.2);
    part(g, box(0.04, 0.04, 0.18), mat(METAL, { m: 0.6, r: 0.35 }), 0.15, 1.17, -0.12);
    // coffee maker (left, local x -0.5) and mugs
    part(g, box(0.3, 0.42, 0.3), mat(0x1f2937, { r: 0.4 }), -0.5, 1.12, -0.06);
    part(g, box(0.24, 0.06, 0.2), mat(0xb91c1c), -0.5, 1.36, -0.04);
    part(g, cyl(0.05, 0.045, 0.1, 8), mat(WHITE), -0.5, 0.96, 0.12);
    for (let i = 0; i < 3; i++) part(g, cyl(0.045, 0.04, 0.09, 8), mat([0xf4a261, 0x60a5fa, 0xf472b6][i]), -0.95 + i * 0.12, 0.955, 0.08);
    // microwave (right)
    part(g, box(0.5, 0.3, 0.36), mat(0xd1d5db), 0.85, 1.06, -0.06);
    part(g, box(0.32, 0.2, 0.01), mat(0x1f2937, { r: 0.3 }), 0.78, 1.06, 0.125);
  },
  fridge(g) {
    part(g, box(0.72, 1.8, 0.66), mat(0xf1f5f9, { r: 0.4 }), 0, 0.9, 0);
    part(g, box(0.72, 0.02, 0.01), mat(0x94a3b8), 0, 1.22, 0.335);
    for (const y of [0.85, 1.55]) part(g, box(0.04, 0.32, 0.05), mat(METAL, { m: 0.6, r: 0.35 }), 0.28, y, 0.36);
    part(g, box(0.12, 0.1, 0.01), mat(0xfde047), -0.15, 1.45, 0.336);
    part(g, box(0.1, 0.12, 0.01), mat(0x60a5fa), 0.02, 1.6, 0.336);
  },
  cooler(g) {
    part(g, box(0.36, 0.92, 0.36), mat(0xe5e7eb), 0, 0.46, 0);
    part(g, box(0.2, 0.1, 0.04), mat(0x374151), 0, 0.82, 0.19);
    part(g, cyl(0.15, 0.15, 0.42, 12), mat(0x7dd3fc, { r: 0.15 }), 0, 1.13, 0);
    part(g, cyl(0.06, 0.15, 0.08, 12), mat(0x7dd3fc, { r: 0.15 }), 0, 1.38, 0);
    part(g, cyl(0.04, 0.03, 0.08, 8), mat(WHITE), 0.24, 0.75, 0.08);
    g.userData.stand = new THREE.Vector3(0, 0, 0.7); g.userData.pose = 'drink';
  },
  cafetable(g) {
    part(g, cyl(0.42, 0.42, 0.05, 14), mat(0xe8dcc6, { r: 0.5 }), 0, 0.75, 0);
    part(g, cyl(0.05, 0.06, 0.72, 8), mat(DARK), 0, 0.37, 0);
    part(g, cyl(0.26, 0.28, 0.03, 10), mat(DARK), 0, 0.02, 0);
    part(g, cyl(0.045, 0.04, 0.1, 8), mat(0xf4a261), -0.14, 0.825, 0.08);
    part(g, cyl(0.045, 0.04, 0.1, 8), mat(0x60a5fa), 0.15, 0.825, -0.06);
    part(g, cyl(0.05, 0.04, 0.12, 8), mat(0xdbeafe, { r: 0.15 }), 0, 0.835, -0.16);
    part(g, sph(0.05, 0), mat(0xf472b6), 0, 0.92, -0.16);
  },
  stool(g) {
    part(g, cyl(0.2, 0.2, 0.06, 10), mat(0xf4a261), 0, 0.5, 0);
    part(g, cyl(0.03, 0.03, 0.46, 6), mat(METAL, { m: 0.6, r: 0.4 }), 0, 0.24, 0);
    part(g, cyl(0.18, 0.18, 0.025, 8), mat(DARK), 0, 0.02, 0);
    g.userData.stand = new THREE.Vector3(0, 0, 0); g.userData.pose = 'sit'; g.userData.faceFront = true;
  },
  puzzletable(g) {
    // A low table with a half-finished jigsaw: something to do together on a break.
    part(g, box(1.2, 0.06, 0.8), mat(0xb07a4f), 0, 0.7, 0);
    for (const [x, z] of [[-0.54, -0.34], [0.54, -0.34], [-0.54, 0.34], [0.54, 0.34]]) part(g, box(0.06, 0.68, 0.06), mat(WOOD_D), x, 0.34, z);
    const cols = [0x60a5fa, 0x34d399, 0xfbbf24, 0xf472b6, 0xa78bfa, 0xf87171];
    for (let i = 0; i < 6; i++) for (let j = 0; j < 4; j++) if ((i * 7 + j * 3) % 5 !== 0) part(g, box(0.13, 0.012, 0.13), mat(cols[(i + j) % 6]), -0.36 + i * 0.14, 0.737, -0.21 + j * 0.14);
    part(g, box(0.3, 0.08, 0.22), mat(0x1f6f9c), 0.42, 0.77, 0.24, 0.2);
    for (let i = 0; i < 4; i++) part(g, box(0.1, 0.012, 0.1), mat(cols[i]), 0.25 - i * 0.12, 0.737, 0.3, i * 0.4);
  },
  spot(g) {
    // An empty place to stand or sit (a sofa seat, a spot at a counter). No meshes.
    g.userData.stand = new THREE.Vector3(0, 0, 0); g.userData.pose = 'idle'; g.userData.faceFront = true;
  },
};

// Merge each prop's static parts into one mesh per material (fewer draw calls).
// Parts the game animates or recolours (screens, glows, leaves) stay separate.
export function buildProp(kind) {
  const g = new THREE.Group();
  (builders[kind] || builders.plant)(g);
  g.userData.kind = kind;
  const keep = new Set([g.userData.screen, g.userData.glow, ...(g.userData.sway || [])].filter(Boolean));
  const byMat = new Map();
  for (const m of [...g.children]) {
    if (!m.isMesh || keep.has(m)) continue;
    m.updateMatrix();
    const geo = m.geometry.index ? m.geometry.toNonIndexed() : m.geometry.clone();
    geo.applyMatrix4(m.matrix);
    for (const k of Object.keys(geo.attributes)) if (!['position', 'normal'].includes(k)) geo.deleteAttribute(k);
    (byMat.get(m.material) || byMat.set(m.material, []).get(m.material)).push(geo);
    g.remove(m);
  }
  for (const [material, geos] of byMat) {
    const merged = new THREE.Mesh(mergeGeometries(geos, false), material);
    merged.castShadow = true; merged.receiveShadow = true; g.add(merged);
  }
  return g;
}
export const PROP_KINDS = Object.keys(builders);

// Bake many fixed props into a few meshes: the colour of each part goes into a
// vertex colour, so a whole building of furniture draws as one call per
// shading class (matte, metal). items: [{kind, x, y, z, ry}].
// Returns { group, stands: Map(id -> {x, z, face, pose}) }.
const SHADE = {
  matte: () => new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.78, metalness: 0, flatShading: true }),
  metal: () => new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.42, metalness: 0.45, flatShading: true }),
};
export function bakeProps(items, extra = []) {
  const buckets = { matte: [], metal: [] }, stands = new Map();
  const tmp = new THREE.Group(), q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0);
  const take = (mesh, world) => {
    const geo = mesh.geometry.index ? mesh.geometry.toNonIndexed() : mesh.geometry.clone();
    geo.applyMatrix4(world);
    for (const k of Object.keys(geo.attributes)) if (!['position', 'normal'].includes(k)) geo.deleteAttribute(k);
    const c = mesh.material.color, n = geo.attributes.position.count, col = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) { col[i * 3] = c.r; col[i * 3 + 1] = c.g; col[i * 3 + 2] = c.b; }
    geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
    buckets[(mesh.material.metalness ?? 0) > 0.2 ? 'metal' : 'matte'].push(geo);
  };
  for (const it of items) {
    const g = new THREE.Group();
    (builders[it.kind] || builders.plant)(g);
    g.position.set(it.x, it.y ?? 0.12, it.z); g.rotation.y = it.ry || 0;
    tmp.add(g); g.updateMatrixWorld(true);
    for (const m of g.children) if (m.isMesh) { m.updateMatrixWorld(true); take(m, m.matrixWorld); }
    if (it.id && g.userData.stand) {
      const s = g.userData.stand.clone().applyQuaternion(q.setFromAxisAngle(up, g.rotation.y)).add(g.position);
      // A chair or a spot faces its own front; anything else faces the object.
      const face = g.userData.faceFront ? g.rotation.y : Math.atan2(g.position.x - s.x, g.position.z - s.z);
      stands.set(it.id, { x: s.x, z: s.z, face, pose: it.pose || g.userData.pose || 'idle' });
    }
    tmp.remove(g);
  }
  for (const m of extra) { m.updateMatrixWorld(true); take(m, m.matrixWorld); }
  const group = new THREE.Group();
  for (const [k, geos] of Object.entries(buckets)) {
    if (!geos.length) continue;
    const mesh = new THREE.Mesh(mergeGeometries(geos, false), SHADE[k]());
    mesh.castShadow = true; mesh.receiveShadow = true; mesh.userData.baked = k; group.add(mesh);
  }
  return { group, stands };
}
