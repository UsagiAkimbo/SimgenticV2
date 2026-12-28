// Simgentic 0.3 — the 3D world: lot, office, school, Commons, sky, light, water and foliage.
// Performance first: one shadow-casting sun, instanced foliage, a capped pixel
// ratio and an adaptive resolution scaler that protects 60 frames per second.

import * as THREE from '../vendor/three.min.js';
import { mergeGeometries } from '../vendor/three.min.js';
import { BUILDING, ROOMS, FIXTURES, SCHOOL, SCHOOL_FIXTURES, COMMONS, COMMONS_FIXTURES } from './data.js';
import { buildProp, bakeProps, mat } from './props.js';

export const QUALITY = {
  low:    { shadow: 0, grass: 0, trees: 18, lamps: false, maxDpr: 1, aa: false, env: false },
  medium: { shadow: 1024, grass: 500, trees: 30, lamps: true, maxDpr: 1.5, aa: true, env: true },
  high:   { shadow: 2048, grass: 1400, trees: 42, lamps: true, maxDpr: 2, aa: true, env: true },
};

export class World {
  constructor(canvas, quality = 'medium', opts = {}) {
    this.canvas = canvas;
    this.q = QUALITY[quality] ? quality : 'medium';
    const Q = QUALITY[this.q];
    // opts.renderer lets a test build the world without a GPU.
    this.renderer = opts.renderer || new THREE.WebGLRenderer({ canvas, antialias: Q.aa, powerPreference: 'high-performance' });
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.0;
    this.renderer.shadowMap.enabled = Q.shadow > 0;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    this.dprScale = 1;           // adaptive resolution multiplier (0.6 .. 1)
    this.scene = new THREE.Scene();
    this.clock = 0;
    this.pickables = [];          // meshes that answer clicks
    this.walls = [];
    this.wallMode = 'cut';
    this.blockers = [];           // axis-aligned rects for path finding {x0,x1,z0,z1}
    this.propGroups = new Map();  // objectId -> Group
    this.uniforms = { uTime: { value: 0 }, uWind: { value: 1 } };

    this.camera = new THREE.PerspectiveCamera(42, 1, 0.5, 400);
    this.rig = { tx: 0, tz: 1, yaw: -0.62, pitch: 0.86, dist: 30, ttx: 0, ttz: 1, tyaw: -0.62, tdist: 30 };

    this.#lights(Q);
    this.#sky();
    this.#ground();
    this.#building();
    this.#school();
    this.#commons();
    this.#outdoors(Q);
    this.#fixtures();
    if (Q.env && !opts.renderer) this.#envMap();
    this.resize();
  }

  // ---------- light ----------
  #lights(Q) {
    this.hemi = new THREE.HemisphereLight(0xdfefff, 0x6b8a4a, 1.0);
    this.scene.add(this.hemi);
    this.sun = new THREE.DirectionalLight(0xfff2dd, 3.0);
    this.sun.castShadow = Q.shadow > 0;
    if (Q.shadow) {
      this.sun.shadow.mapSize.set(Q.shadow, Q.shadow);
      const c = this.sun.shadow.camera; c.left = -24; c.right = 24; c.top = 24; c.bottom = -24; c.near = 1; c.far = 100;
      this.sun.shadow.bias = -0.0004; this.sun.shadow.normalBias = 0.03; this.sun.shadow.radius = 3;
    }
    this.scene.add(this.sun, this.sun.target);
    // Night lights: a warm light over each room and two street lamps. Physical
    // units (candela, decay 2): 14 cd reads as a soft pool ~3 m across.
    this.nightLights = [];
    if (Q.lamps) {
      for (const [x, y, z, i, c] of [[-4.5, 3.2, -3.5, 14, 0xffd9a0], [4.5, 3.2, -3.5, 14, 0xffd9a0], [0, 3.2, 3.5, 12, 0xffe2b5], [-5, 4.2, 15.2, 22, 0xffc98a], [5, 4.2, 15.2, 22, 0xffc98a]]) {
        const l = new THREE.PointLight(c, 0, 0, 2); l.position.set(x, y, z); l.userData.full = i;
        this.scene.add(l); this.nightLights.push(l);
      }
    }
  }

  // ---------- sky dome (gradient shader) ----------
  #sky() {
    this.skyU = { top: { value: new THREE.Color(0x4a90d9) }, bottom: { value: new THREE.Color(0xcfe6f5) }, sunDir: { value: new THREE.Vector3(0, 1, 0) }, sunCol: { value: new THREE.Color(0xfff2c8) }, stars: { value: 0 } };
    const m = new THREE.ShaderMaterial({
      uniforms: this.skyU, side: THREE.BackSide, depthWrite: false, fog: false,
      vertexShader: `varying vec3 vP; void main(){ vP = normalize(position); gl_Position = projectionMatrix*modelViewMatrix*vec4(position,1.); }`,
      fragmentShader: `uniform vec3 top, bottom, sunDir, sunCol; uniform float stars; varying vec3 vP;
        float h(vec3 p){ return fract(sin(dot(p, vec3(12.9898,78.233,45.164)))*43758.5453); }
        void main(){ float y = max(vP.y, 0.); vec3 c = mix(bottom, top, pow(y, .55));
          float s = max(dot(normalize(vP), normalize(sunDir)), 0.); c += sunCol * (pow(s, 900.) * 3. + pow(s, 12.) * .25);
          vec3 q = floor(vP * 260.); float st = step(.9965, h(q)) * stars * smoothstep(.05,.4,y); c += vec3(st);
          gl_FragColor = vec4(c, 1.);
#include <colorspace_fragment>
        }`,
    });
    this.sky = new THREE.Mesh(new THREE.SphereGeometry(180, 24, 12), m);
    this.scene.add(this.sky);
    this.scene.fog = new THREE.Fog(0xcfe6f5, 60, 170);
  }

  #envMap() {
    // A small neutral room for reflections, made once (cheap at runtime).
    const pm = new THREE.PMREMGenerator(this.renderer);
    const s = new THREE.Scene();
    const room = new THREE.Mesh(new THREE.BoxGeometry(10, 6, 10), new THREE.MeshBasicMaterial({ color: 0x8fa6b8, side: THREE.BackSide }));
    const top = new THREE.Mesh(new THREE.PlaneGeometry(6, 6), new THREE.MeshBasicMaterial({ color: 0xffffff }));
    top.position.y = 2.9; top.rotation.x = Math.PI / 2;
    s.add(room, top);
    this.scene.environment = pm.fromScene(s, 0.04).texture;
    this.scene.environmentIntensity = 0.35;
    pm.dispose();
  }

  // ---------- ground, paths, street ----------
  #ground() {
    const g = new THREE.PlaneGeometry(140, 140, 70, 70);
    g.rotateX(-Math.PI / 2);
    const pos = g.attributes.position, col = [];
    const a = new THREE.Color(0x67b346), b = new THREE.Color(0x4f9a38), c = new THREE.Color();
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i), z = pos.getZ(i);
      const r = Math.hypot(x, z);
      const n = Math.sin(x * 0.31) * Math.cos(z * 0.27) * 0.5 + Math.sin(x * 0.07 + z * 0.11) * 0.5;
      if (r > 30) pos.setY(i, Math.max(0, (r - 30) * 0.08 * (1 + n * 0.6)) - 0.02);
      c.copy(a).lerp(b, 0.5 + n * 0.5); col.push(c.r, c.g, c.b);
    }
    g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    g.computeVertexNormals();
    const ground = new THREE.Mesh(g, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95, flatShading: false }));
    ground.receiveShadow = true; ground.position.y = -0.02; ground.userData.ground = true;
    this.scene.add(ground); this.ground = ground;

    const pathM = mat(0xd9c39a, { r: 0.9 });
    const slab = (w, d, x, z, m = pathM, y = 0.0) => { const s = new THREE.Mesh(new THREE.BoxGeometry(w, 0.06, d), m); s.position.set(x, y, z); s.receiveShadow = true; this.scene.add(s); return s; };
    slab(2.4, 9.5, 0, 11.9);                         // front walk
    slab(46, 2.0, 0, 16.6, mat(0xcfc6b6, { r: 0.9 }));   // sidewalk
    slab(60, 5.5, 0, 20.4, mat(0x3c4148, { r: 0.85 }), -0.01); // street
    const dashes = new THREE.InstancedMesh(new THREE.BoxGeometry(1.8, 0.06, 0.18), mat(0xf3f0e6), 15);
    for (let i = 0; i < 15; i++) dashes.setMatrixAt(i, new THREE.Matrix4().makeTranslation(-28 + i * 4, 0.005, 20.4));
    this.scene.add(dashes);
    slab(1.6, 7, 12.5, 3.8, pathM);                    // side walk to the pond
    // Lot fence (low pickets)
    const fenceM = mat(0xf7f3ea), postG = new THREE.BoxGeometry(0.1, 0.8, 0.1), railG = new THREE.BoxGeometry(1, 0.08, 0.06);
    const posts = [], rails = [];
    const fenceRun = (x0, z0, x1, z1) => {
      const len = Math.hypot(x1 - x0, z1 - z0), n = Math.floor(len / 1.0);
      for (let i = 0; i <= n; i++) { const t = i / n; posts.push([x0 + (x1 - x0) * t, z0 + (z1 - z0) * t]); }
      rails.push([(x0 + x1) / 2, (z0 + z1) / 2, len, Math.atan2(z1 - z0, x1 - x0)]);
    };
    fenceRun(-22, 15.4, -1.6, 15.4); fenceRun(1.6, 15.4, 22, 15.4); fenceRun(-22, -20, 22, -20); fenceRun(-22, -20, -22, 15.4); fenceRun(22, -20, 22, 15.4);
    const pi = new THREE.InstancedMesh(postG, fenceM, posts.length), m4 = new THREE.Matrix4();
    posts.forEach(([x, z], i) => { m4.makeTranslation(x, 0.4, z); pi.setMatrixAt(i, m4); });
    pi.castShadow = true; this.scene.add(pi);
    for (const [x, z, len, ang] of rails) for (const y of [0.35, 0.65]) {
      const r = new THREE.Mesh(railG, fenceM); r.scale.x = len; r.position.set(x, y, z); r.rotation.y = -ang; this.scene.add(r);
    }
  }

  // ---------- the office ----------
  #building() {
    const B = BUILDING;
    const floorTex = (kind) => {
      const c = document.createElement('canvas'); c.width = c.height = 128; const x = c.getContext('2d');
      if (kind === 'wood') {
        x.fillStyle = '#c8955f'; x.fillRect(0, 0, 128, 128);
        for (let i = 0; i < 8; i++) { x.fillStyle = i % 2 ? '#c18c56' : '#cf9e69'; x.fillRect(0, i * 16, 128, 15); x.fillStyle = '#a87747'; x.fillRect(((i * 53) % 128), i * 16, 2, 16); }
      } else {
        x.fillStyle = '#e8edf0'; x.fillRect(0, 0, 128, 128); x.fillStyle = '#d5dde2';
        x.fillRect(0, 0, 64, 64); x.fillRect(64, 64, 64, 64); x.fillStyle = '#c3ccd2'; x.fillRect(0, 63, 128, 2); x.fillRect(63, 0, 2, 128);
      }
      const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; return t;
    };
    const wood = floorTex('wood'), tile = floorTex('tile');
    this.woodTex = wood; this.tileTex = tile;
    this.floors = {};
    for (const r of Object.values(ROOMS)) {
      const w = r.x1 - r.x0, d = r.z1 - r.z0;
      const t = (r.id === 'lobby' ? tile : wood).clone(); t.needsUpdate = true; t.repeat.set(w / 2, d / 2);
      const m = new THREE.MeshStandardMaterial({ map: t, roughness: 0.6, metalness: 0, color: 0xffffff });
      const f = new THREE.Mesh(new THREE.BoxGeometry(w, 0.12, d), m);
      f.position.set((r.x0 + r.x1) / 2, 0.06, (r.z0 + r.z1) / 2); f.receiveShadow = true; f.userData.room = r.id; f.userData.ground = true;
      this.scene.add(f); this.floors[r.id] = f;
    }
    // Foundation lip
    const lip = new THREE.Mesh(new THREE.BoxGeometry(B.x1 - B.x0 + 0.8, 0.1, B.z1 - B.z0 + 0.8), mat(0xa89f91));
    lip.position.set(0, 0.03, 0); lip.receiveShadow = true; this.scene.add(lip);

    // Walls: [x0,z0,x1,z1, outward normal x,z, exterior?]
    const T = 0.16, segs = [];
    const run = (x0, z0, x1, z1, nx, nz, ext, gaps = []) => {
      // split a straight run by door gaps [{c, w}] along its axis
      const horiz = z0 === z1, a0 = horiz ? x0 : z0, a1 = horiz ? x1 : z1;
      let cur = a0;
      for (const g of gaps.sort((p, q) => p.c - q.c)) { if (g.c - g.w / 2 > cur) segs.push([cur, g.c - g.w / 2]); cur = g.c + g.w / 2; }
      if (cur < a1) segs.push([cur, a1]);
      for (const [p, q] of segs.splice(0)) {
        const s = horiz ? [p, z0, q, z0] : [x0, p, x0, q];
        this.#wall(...s, nx, nz, ext, T);
      }
    };
    run(B.x0, B.z0, B.x1, B.z0, 0, -1, true);                     // back
    run(B.x0, B.z1, B.x1, B.z1, 0, 1, true, [{ c: 0, w: 2.2 }]);   // front with entrance
    run(B.x0, B.z0, B.x0, B.z1, -1, 0, true, [{ c: COMMONS.sideDoor.z, w: COMMONS.sideDoor.w }]); // left, side door to the Commons
    run(B.x1, B.z0, B.x1, B.z1, 1, 0, true, [{ c: SCHOOL.sideDoor.z, w: SCHOOL.sideDoor.w }]); // right, side door to the school
    run(B.x0, 0, B.x1, 0, 0, 1, false, [{ c: ROOMS.A.door.x, w: 1.5 }, { c: ROOMS.B.door.x, w: 1.5 }]); // rooms / lobby
    run(0, B.z0, 0, 0, 1, 0, false);                               // between rooms
    // Wall blockers for path finding
    for (const w of this.walls) { const u = w.userData; this.blockers.push({ x0: Math.min(u.x0, u.x1) - 0.25, x1: Math.max(u.x0, u.x1) + 0.25, z0: Math.min(u.z0, u.z1) - 0.25, z1: Math.max(u.z0, u.z1) + 0.25, wall: true }); }

    // Door mats and an entrance sign (original wordmark, drawn on a canvas)
    const sign = document.createElement('canvas'); sign.width = 512; sign.height = 96;
    const sx = sign.getContext('2d'); sx.fillStyle = '#1f3b57'; sx.fillRect(0, 0, 512, 96);
    sx.fillStyle = '#fef3c7'; sx.font = 'bold 54px "Baloo 2", system-ui, sans-serif'; sx.textAlign = 'center'; sx.textBaseline = 'middle'; sx.fillText('Simgentic Office', 256, 52);
    const st = new THREE.CanvasTexture(sign); st.colorSpace = THREE.SRGBColorSpace;
    const signM = new THREE.Mesh(new THREE.BoxGeometry(4.2, 0.8, 0.12), [mat(0x1f3b57), mat(0x1f3b57), mat(0x1f3b57), mat(0x1f3b57), new THREE.MeshStandardMaterial({ map: st, roughness: 0.6 }), mat(0x1f3b57)]);
    signM.position.set(0, 0.9, 9.6); signM.castShadow = true; this.scene.add(signM);
    for (const x of [-1.8, 1.8]) { const p = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.9, 0.12), mat(0x334155)); p.position.set(x, 0.45, 9.6); this.scene.add(p); }
  }


  // ---------- annex buildings: the school (0.2) and the Commons (0.3) ----------
  // Built for the frame budget: every wall is one merged mesh that drops for
  // the cutaway view in its vertex shader (one shared set of uniforms for every
  // annex); all furniture is baked into one mesh per shading class (vertex
  // colours); decor is a separate bake that low quality leaves out.
  // D: { x0,x1,z0,z1, door:{x,w}, rooms:{...}, divider:{z, door:{x,w}}, floors:{roomId:'wood'|'tile'}, tint:{roomId:hex} }
  #annex(D, FIX, { colors, extras = [], name }) {
    const T = 0.16, A = { group: new THREE.Group(), stands: new Map(), decor: null };
    A.group.name = name;
    for (const r of Object.values(D.rooms)) {
      const w = r.x1 - r.x0, d = r.z1 - r.z0;
      const t = (D.floors[r.id] === 'tile' ? this.tileTex : this.woodTex).clone(); t.needsUpdate = true; t.repeat.set(w / 2, d / 2);
      const f = new THREE.Mesh(new THREE.BoxGeometry(w, 0.12, d), new THREE.MeshStandardMaterial({ map: t, roughness: 0.6, color: D.tint?.[r.id] ?? 0xffffff }));
      f.position.set((r.x0 + r.x1) / 2, 0.06, (r.z0 + r.z1) / 2); f.receiveShadow = true; f.userData.ground = true; f.userData.room = r.id;
      A.group.add(f); (A.floors ||= []).push(f);
    }
    // Walls: [x0,z0,x1,z1, outward nx,nz, exterior?] split by door gaps.
    const walls = [];
    const run = (x0, z0, x1, z1, nx, nz, ext, gaps = []) => {
      const horiz = z0 === z1, a0 = horiz ? x0 : z0, a1 = horiz ? x1 : z1; let cur = a0;
      const push = (p, q) => walls.push(horiz ? [p, z0, q, z0, nx, nz, ext] : [x0, p, x0, q, nx, nz, ext]);
      for (const g of gaps) { if (g.c - g.w / 2 > cur) push(cur, g.c - g.w / 2); cur = g.c + g.w / 2; }
      if (cur < a1) push(cur, a1);
    };
    run(D.x0, D.z0, D.x1, D.z0, 0, -1, true);                                  // back
    run(D.x0, D.z1, D.x1, D.z1, 0, 1, true, [{ c: D.door.x, w: D.door.w }]);    // front, entrance
    run(D.x0, D.z0, D.x0, D.z1, -1, 0, true);                                  // west
    run(D.x1, D.z0, D.x1, D.z1, 1, 0, true);                                   // east
    run(D.x0, D.divider.z, D.x1, D.divider.z, 0, 1, false, [{ c: D.divider.door.x, w: D.divider.door.w }]); // between the two rooms
    const parts = [], extC = new THREE.Color(colors.ext), intC = new THREE.Color(colors.int), capE = new THREE.Color(colors.capE), capI = new THREE.Color(colors.capI);
    const piece = (w, h, d, y, cx, cz, rotY, color, cut) => {
      const g = new THREE.BoxGeometry(w, h, d).toNonIndexed(); g.translate(0, y, 0); g.rotateY(rotY); g.translate(cx, 0, cz);
      const n = g.attributes.position.count, col = new Float32Array(n * 3), aw = new Float32Array(n * 4);
      for (let i = 0; i < n; i++) { col.set([color.r, color.g, color.b], i * 3); aw.set(cut, i * 4); }
      g.setAttribute('color', new THREE.BufferAttribute(col, 3)); g.setAttribute('aWall', new THREE.BufferAttribute(aw, 4));
      g.deleteAttribute('uv'); parts.push(g);
    };
    for (const [x0, z0, x1, z1, nx, nz, ext] of walls) {
      const len = Math.hypot(x1 - x0, z1 - z0); if (len < 0.05) continue;
      const L = len + (ext ? T : 0), cx = (x0 + x1) / 2, cz = (z0 + z1) / 2, ry = z0 === z1 ? 0 : Math.PI / 2;
      piece(L, 1, T, 0.5, cx, cz, ry, ext ? extC : intC, [nx, nz, ext ? 1 : 0, 0]);          // wall, unit height
      piece(L + 0.02, 0.06, T + 0.04, 1.0, cx, cz, ry, ext ? capE : capI, [nx, nz, ext ? 1 : 0, 1]); // trim cap
      this.blockers.push({ x0: Math.min(x0, x1) - 0.25, x1: Math.max(x0, x1) + 0.25, z0: Math.min(z0, z1) - 0.25, z1: Math.max(z0, z1) + 0.25, wall: true, annex: name });
    }
    const U = this.wallU ||= { uCamDir: { value: new THREE.Vector3(0, 0, -1) }, uCut: { value: 1 }, uDown: { value: 0 } };
    const cutaway = sh => {
      Object.assign(sh.uniforms, U);
      sh.vertexShader = 'uniform vec3 uCamDir; uniform float uCut; uniform float uDown; attribute vec4 aWall;\n' + sh.vertexShader.replace('#include <begin_vertex>', `#include <begin_vertex>
        float fac = aWall.x * uCamDir.x + aWall.y * uCamDir.z;
        float low = aWall.z > 0.5 ? 1.0 - smoothstep(0.05, 0.25, fac) : smoothstep(0.25, 0.45, abs(fac));
        float hgt = mix(2.7, 0.55, clamp(low * uCut + uDown, 0.0, 1.0));
        transformed.y = aWall.w > 0.5 ? 0.1 + hgt + (transformed.y - 1.0) : 0.1 + transformed.y * hgt;`);
    };
    const wm = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.85 }); wm.onBeforeCompile = cutaway;
    wm.customProgramCacheKey = () => 'annex-walls';
    const wallMesh = new THREE.Mesh(mergeGeometries(parts, false), wm);
    wallMesh.castShadow = true; wallMesh.receiveShadow = true; wallMesh.frustumCulled = false;
    const dm = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking }); dm.onBeforeCompile = cutaway;
    dm.customProgramCacheKey = () => 'annex-walls-depth';
    wallMesh.customDepthMaterial = dm; A.walls = wallMesh; A.group.add(wallMesh);

    // Furniture: the working pieces always, decor only above low quality.
    const item = f => ({ id: f.id, kind: f.kind, x: f.x, z: f.z, ry: -f.rot * Math.PI / 2, pose: f.pose });
    const base = bakeProps(FIX.filter(f => !f.decor).map(item), extras);
    A.group.add(base.group); base.stands.forEach((v, k) => A.stands.set(k, v)); A.base = base.group;
    if (this.q !== 'low') {   // low quality leaves the decor out
      const dec = bakeProps(FIX.filter(f => f.decor).map(item));
      A.decor = dec.group; A.group.add(dec.group); dec.stands.forEach((v, k) => A.stands.set(k, v));
    }
    for (const f of FIX) if ((f.decor ? A.decor : true) && f.kind !== 'spot' && !f.seat) this.#block(f.kind, f.x, f.z, f.rot);
    return A;
  }
  #signFace(text, w, h, bg, fg, x, y, z, ry = 0) {
    const c = document.createElement('canvas'); c.width = 512; c.height = 128;
    const g = c.getContext('2d'); g.fillStyle = bg; g.fillRect(0, 0, 512, 128);
    g.fillStyle = fg; g.font = 'bold 60px "Baloo 2", system-ui, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(text, 256, 68);
    const st = new THREE.CanvasTexture(c); st.colorSpace = THREE.SRGBColorSpace;
    const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshStandardMaterial({ map: st, roughness: 0.6 }));
    m.position.set(x, y, z); m.rotation.y = ry; return m;
  }

  #school() {
    const S = SCHOOL;
    // Static extras baked with the furniture: foundation lip, entry plaza, paths, sign posts.
    const xm = [];
    const slab = (w, h, d, x, y, z, hex) => { const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat(hex, { r: 0.9 })); m.position.set(x, y, z); xm.push(m); };
    slab(S.x1 - S.x0 + 0.8, 0.1, S.z1 - S.z0 + 0.8, (S.x0 + S.x1) / 2, 0.03, (S.z0 + S.z1) / 2, 0xa89f91);
    slab(3.6, 0.06, 1.4, S.door.x - 0.6, 0.0, S.z1 + 1.0, 0xd9c39a);                         // entry plaza
    slab(11.7 - S.sideDoor.x, 0.06, 1.6, (S.sideDoor.x + 11.7) / 2 + 0.1, 0.0, S.sideDoor.z, 0xd9c39a); // lobby side door to the pond walk
    slab(0.12, 1.0, 0.12, 15.9, 0.5, 0.75, 0x334155); slab(0.12, 1.0, 0.12, 19.1, 0.5, 0.75, 0x334155);
    slab(3.6, 0.9, 0.1, 17.5, 1.05, 0.7, 0x2e3f6e);
    const sch = this.school = this.#annex({ ...S, divider: { z: S.rooms.exam.z1, door: S.rooms.exam.door }, floors: { classroom: 'wood', exam: 'tile' }, tint: { exam: 0xf3efe6 } }, SCHOOL_FIXTURES,
      { name: 'school', extras: xm, colors: { ext: 0xe8e2f0, int: 0xf6f1e7, capE: 0x4f5d8a, capI: 0x8a99a8 } });
    sch.wallU = this.wallU;
    for (const f of SCHOOL_FIXTURES) if (f.kind === 'examtable') this.blockers.push({ x0: f.x - 0.45, x1: f.x + 0.45, z0: f.z - 1.15, z1: f.z - 0.4 }); // reviewer's chair
    // Sign face (original wordmark on a canvas)
    sch.group.add(this.#signFace(S.name, 3.4, 0.82, '#2e3f6e', '#fde68a', 17.5, 1.05, 0.76));
    this.blockers.push({ x0: 15.7, x1: 19.3, z0: 0.5, z1: 1.0 });
    // A warm night light for the school only at high quality (physical units,
    // decay 2): every extra point light costs every lit pixel, so medium keeps 5.
    if (this.q === 'high') { const l = new THREE.PointLight(0xffd9a0, 0, 0, 2); l.position.set((S.x0 + S.x1) / 2, 3.4, -6.2); l.userData.full = 26; this.scene.add(l); this.nightLights.push(l); }
    this.scene.add(sch.group);
  }

  // ---------- the Commons (0.3): meeting room + break room ----------
  #commons() {
    const C = COMMONS;
    const xm = [];
    const slab = (w, h, d, x, y, z, hex) => { const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat(hex, { r: 0.9 })); m.position.set(x, y, z); xm.push(m); };
    slab(C.x1 - C.x0 + 0.8, 0.1, C.z1 - C.z0 + 0.8, (C.x0 + C.x1) / 2, 0.03, (C.z0 + C.z1) / 2, 0xa89f91);
    slab(3.6, 0.06, 1.4, C.door.x + 0.6, 0.0, C.z1 + 1.0, 0xd9c39a);                          // entry plaza
    slab(C.sideDoor.x - -11.7, 0.06, 1.6, (C.sideDoor.x + -11.7) / 2 - 0.1, 0.0, C.sideDoor.z, 0xd9c39a); // lobby west door path
    slab(1.6, 0.06, 2.6, -12.5, 0.0, 1.0, 0xd9c39a);                                         // walk up to the plaza
    slab(0.12, 1.0, 0.12, -15.9, 0.5, 0.75, 0x334155); slab(0.12, 1.0, 0.12, -19.1, 0.5, 0.75, 0x334155);
    slab(3.6, 0.9, 0.1, -17.5, 1.05, 0.7, 0x2f5d50);
    const com = this.commons = this.#annex({ ...C, divider: { z: C.rooms.break.z1, door: C.rooms.break.door }, floors: { meeting: 'wood', break: 'tile' }, tint: { meeting: 0xf0e2d0, break: 0xeef6ee } }, COMMONS_FIXTURES,
      { name: 'commons', extras: xm, colors: { ext: 0xe3eee2, int: 0xf6f1e7, capE: 0x2f5d50, capI: 0x8a99a8 } });
    com.group.add(this.#signFace('Commons', 3.4, 0.82, '#2f5d50', '#fef3c7', -17.5, 1.05, 0.76));
    this.blockers.push({ x0: -19.3, x1: -15.7, z0: 0.5, z1: 1.0 });
    // Click anywhere on the Commons' floors or furniture for its room menu.
    for (const m of [...com.floors, ...com.base.children]) { m.userData.commons = true; m.userData.pick = m; this.pickables.push(m); }
    // Two live canvases: the call screen (who is in the meeting, who speaks) and
    // the question board (one note per open question). Redrawn only on change.
    const live = (fixId, w, h, lift, out) => {
      const f = COMMONS_FIXTURES.find(x => x.id === fixId);
      const c = document.createElement('canvas'); c.width = 512; c.height = Math.round(512 * h / w);
      const tex = new THREE.CanvasTexture(c); tex.colorSpace = THREE.SRGBColorSpace;
      const mesh = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshStandardMaterial({ map: tex, roughness: 0.5, emissive: 0xffffff, emissiveMap: out ? tex : null, emissiveIntensity: out ? 0.55 : 0 }));
      const ry = -f.rot * Math.PI / 2, off = new THREE.Vector3(0, 0, lift).applyAxisAngle(new THREE.Vector3(0, 1, 0), ry);
      mesh.position.set(f.x + off.x, 0.12 + (out ? 1.55 : 1.5), f.z + off.z); mesh.rotation.y = ry;
      mesh.userData.commons = true; mesh.userData.pick = mesh; this.pickables.push(mesh);
      com.group.add(mesh); return { canvas: c, ctx: c.getContext('2d'), tex, mesh };
    };
    com.screen = live('mt-screen', 2.16, 1.22, 0.045, true);
    com.board = live('mt-board', 1.84, 1.04, 0.05, false);
    this.drawCallScreen({ attendees: [], speaker: null, title: '' });
    this.drawBoard([]);
    if (this.q === 'high') { const l = new THREE.PointLight(0xffd9a0, 0, 0, 2); l.position.set((C.x0 + C.x1) / 2, 3.4, -6.2); l.userData.full = 26; this.scene.add(l); this.nightLights.push(l); }
    this.scene.add(com.group);
  }
  /** Draw the meeting room's call screen. s: { title, attendees: [{name, color, kind}], speaker: name|null } */
  drawCallScreen(s) {
    const S = this.commons?.screen; if (!S) return;
    const key = JSON.stringify(s); if (key === S.key) return; S.key = key;
    const g = S.ctx, W = S.canvas.width, H = S.canvas.height;
    g.fillStyle = '#0f1b2d'; g.fillRect(0, 0, W, H);
    g.fillStyle = '#93c5fd'; g.font = 'bold 26px "Baloo 2", system-ui, sans-serif'; g.textAlign = 'left'; g.textBaseline = 'top';
    g.fillText(s.title ? ('Meeting: ' + s.title).slice(0, 34) : 'No meeting right now', 18, 14);
    const tiles = s.attendees.slice(0, 8);
    if (!tiles.length) { g.fillStyle = '#64748b'; g.font = '22px system-ui, sans-serif'; g.fillText('Open the meeting room to start one', 18, 60); }
    const cols = 4, tw = (W - 36 - (cols - 1) * 10) / cols, th = 92;
    tiles.forEach((p, i) => {
      const x = 18 + (i % cols) * (tw + 10), y = 56 + Math.floor(i / cols) * (th + 10);
      const on = s.speaker && p.name === s.speaker;
      g.fillStyle = on ? '#1e3a5f' : '#16263d'; g.fillRect(x, y, tw, th);
      if (on) { g.strokeStyle = '#4ade80'; g.lineWidth = 5; g.strokeRect(x + 2.5, y + 2.5, tw - 5, th - 5); }
      g.fillStyle = /^#[0-9a-f]{3,8}$/i.test(p.color || '') ? p.color : '#64748b';
      g.beginPath(); g.arc(x + tw / 2, y + 36, 22, 0, Math.PI * 2); g.fill();
      g.fillStyle = '#fff'; g.font = 'bold 24px system-ui, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
      g.fillText(String(p.name || '?')[0].toUpperCase(), x + tw / 2, y + 37);
      g.font = '17px system-ui, sans-serif'; g.fillStyle = '#e2e8f0';
      g.fillText(String(p.name || '').slice(0, 12) + (p.kind ? ' · ' + p.kind : ''), x + tw / 2, y + 76);
      g.textAlign = 'left'; g.textBaseline = 'top';
    });
    S.tex.needsUpdate = true;
  }
  /** Draw one sticky note per open question: [{name, color, text}] */
  drawBoard(notes) {
    const B = this.commons?.board; if (!B) return;
    const key = JSON.stringify(notes); if (key === B.key) return; B.key = key;
    const g = B.ctx, W = B.canvas.width, H = B.canvas.height;
    g.fillStyle = '#c79a62'; g.fillRect(0, 0, W, H);
    for (let i = 0; i < 60; i++) { g.fillStyle = i % 2 ? 'rgba(120,80,40,.18)' : 'rgba(255,240,210,.15)'; g.fillRect((i * 97) % W, (i * 53) % H, 3, 3); }
    g.fillStyle = '#5a3d26'; g.font = 'bold 22px "Baloo 2", system-ui, sans-serif'; g.textAlign = 'left'; g.textBaseline = 'top';
    g.fillText(notes.length ? `Questions for you (${notes.length})` : 'Questions for you: none open', 14, 8);
    const pal = ['#fde68a', '#fbcfe8', '#bfdbfe', '#bbf7d0', '#fed7aa', '#ddd6fe'];
    notes.slice(0, 6).forEach((n, i) => {
      const x = 14 + (i % 3) * 164, y = 42 + Math.floor(i / 3) * 120, rot = ((i * 37) % 7 - 3) * 0.012;
      g.save(); g.translate(x + 75, y + 52); g.rotate(rot);
      g.fillStyle = pal[i % pal.length]; g.fillRect(-72, -50, 144, 104);
      g.fillStyle = /^#[0-9a-f]{3,8}$/i.test(n.color || '') ? n.color : '#64748b'; g.beginPath(); g.arc(0, -46, 7, 0, Math.PI * 2); g.fill();
      g.fillStyle = '#1f2937'; g.font = 'bold 15px system-ui, sans-serif'; g.fillText(String(n.name || '').slice(0, 14), -64, -36);
      g.font = '13px system-ui, sans-serif';
      const words = String(n.text || '').split(/\s+/); let line = '', ly = -16;
      for (const w of words) { const t = line ? line + ' ' + w : w; if (g.measureText(t).width > 128) { g.fillText(line, -64, ly); ly += 16; line = w; if (ly > 34) { line = '…'; break; } } else line = t; }
      if (line && ly <= 34) g.fillText(line, -64, ly);
      g.restore();
    });
    B.tex.needsUpdate = true;
  }

  #wall(x0, z0, x1, z1, nx, nz, ext, T) {
    const len = Math.hypot(x1 - x0, z1 - z0); if (len < 0.05) return;
    const g = new THREE.BoxGeometry(len + (ext ? T : 0), 1, T); g.translate(0, 0.5, 0);
    const m = ext ? mat(0xeee6d8, { r: 0.85 }) : mat(0xf6f1e7, { r: 0.85 });
    const w = new THREE.Mesh(g, m);
    w.position.set((x0 + x1) / 2, 0.1, (z0 + z1) / 2);
    w.rotation.y = z0 === z1 ? 0 : Math.PI / 2;
    w.castShadow = true; w.receiveShadow = true;
    w.userData = { x0, z0, x1, z1, nx, nz, ext, h: 0.7, th: 0.7 };
    // trim cap
    const cap = new THREE.Mesh(new THREE.BoxGeometry(len + (ext ? T : 0) + 0.02, 0.06, T + 0.04), mat(ext ? 0x5b6b7a : 0x8a99a8));
    cap.position.y = 1.0; w.add(cap);
    w.scale.y = 0.7;
    this.scene.add(w); this.walls.push(w);
  }

  setWallMode(mode) { this.wallMode = mode; }
  #updateWalls(dt) {
    const camDir = new THREE.Vector3(); this.camera.getWorldDirection(camDir);
    if (this.wallU) {
      const U = this.wallU, k = Math.min(1, dt * 8);
      U.uCamDir.value.copy(camDir);
      U.uCut.value += ((this.wallMode === 'cut' ? 1 : 0) - U.uCut.value) * k;
      U.uDown.value += ((this.wallMode === 'down' ? 1 : 0) - U.uDown.value) * k;
    }
    for (const w of this.walls) {
      const u = w.userData;
      let target = 2.7;
      if (this.wallMode === 'down') target = 0.55;
      else if (this.wallMode === 'cut') {
        // Walls whose face points at the camera drop so you can see inside.
        const facing = u.nx * camDir.x + u.nz * camDir.z;
        target = (u.ext && facing < 0.15) || (!u.ext && Math.abs(facing) > 0.35) ? 0.55 : 2.7;
        if (!u.ext && (u.nx * camDir.x + u.nz * camDir.z) > 0.35) target = 0.55;
      }
      u.th = target;
      u.h += (u.th - u.h) * Math.min(1, dt * 8);
      w.scale.y = u.h; w.children[0].scale.y = 1 / Math.max(u.h, 0.01);
    }
  }

  // ---------- outdoors: trees, bushes, grass, pond, lamps, bench ----------
  #outdoors(Q) {
    // Wind: sway foliage in the vertex shader (one uniform, no per-frame CPU).
    const windify = (m, amt) => {
      m.onBeforeCompile = s => {
        s.uniforms.uTime = this.uniforms.uTime; s.uniforms.uWind = this.uniforms.uWind;
        s.vertexShader = 'uniform float uTime; uniform float uWind;\n' + s.vertexShader.replace('#include <begin_vertex>', `#include <begin_vertex>
          #ifdef USE_INSTANCING
          vec4 wp = instanceMatrix * vec4(0.,0.,0.,1.);
          #else
          vec4 wp = vec4(0.);
          #endif
          float sw = sin(uTime*1.6 + wp.x*0.35 + wp.z*0.27) * ${amt.toFixed(3)} * uWind * max(position.y, 0.);
          transformed.x += sw; transformed.z += sw*0.6;`);
      };
      return m;
    };
    const rng = mulberry(7);
    const spots = [];
    const ok = (x, z, r) => {
      if (x > -11 && x < 11 && z > -9.5 && z < 10.5) return false;    // building + sign
      if (Math.abs(x) < 2.5 && z > 9 && z < 17) return false;          // front walk
      if (z > 14.5) return false;                                      // street side
      if (Math.hypot(x - 14, z - 8) < 4.6) return false;               // pond
      if (x > 11 && x < 14 && z > 0 && z < 8) return false;            // side path
      if (x > SCHOOL.x0 - 1.6 && z > SCHOOL.z0 - 1.6 && z < SCHOOL.z1 + 1.8) return false; // school
      if (x < COMMONS.x1 + 1.6 && z > COMMONS.z0 - 1.6 && z < COMMONS.z1 + 1.8) return false; // Commons
      if (x < -9 && x > -13.6 && z > -1 && z < 4) return false;        // west door path
      if (x > 9 && x < 12.5 && z > 1 && z < 4) return false;          // side door path
      return spots.every(([a, b, rr]) => Math.hypot(a - x, b - z) > r + rr);
    };
    const trees = [];
    for (let i = 0; trees.length < Q.trees && i < 2000; i++) {
      const x = -21 + rng() * 42, z = -19 + rng() * 33, s = 0.8 + rng() * 0.6;
      if (ok(x, z, 1.6 * s)) { trees.push([x, z, s, rng()]); spots.push([x, z, 1.6 * s]); }
    }
    // A few trees beyond the fence for depth
    for (let i = 0; i < 26; i++) { const a = rng() * Math.PI * 2, r = 30 + rng() * 22; trees.push([Math.cos(a) * r, Math.sin(a) * r - 4, 1 + rng() * 0.8, rng()]); }
    const trunkG = new THREE.CylinderGeometry(0.14, 0.2, 1.6, 6); trunkG.translate(0, 0.8, 0);
    const crownG = new THREE.IcosahedronGeometry(1.25, 0); crownG.translate(0, 2.4, 0);
    const crown2G = new THREE.ConeGeometry(1.1, 2.6, 7); crown2G.translate(0, 2.6, 0);
    const trunks = new THREE.InstancedMesh(trunkG, mat(0x7a5232), trees.length);
    const round = trees.filter(t => t[3] < 0.65), pine = trees.filter(t => t[3] >= 0.65);
    const crowns = new THREE.InstancedMesh(crownG, windify(mat(0x4f9d3a), 0.05), round.length);
    const pines = new THREE.InstancedMesh(crown2G, windify(mat(0x2f7d4f), 0.04), pine.length);
    const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), v = new THREE.Vector3(), sc = new THREE.Vector3();
    const c = new THREE.Color();
    trees.forEach(([x, z, s, k], i) => { q.setFromAxisAngle(v.set(0, 1, 0), k * 6.28); m4.compose(v.set(x, 0, z), q, sc.set(s, s, s)); trunks.setMatrixAt(i, m4); });
    round.forEach(([x, z, s, k], i) => { q.setFromAxisAngle(v.set(0, 1, 0), k * 6.28); m4.compose(v.set(x, 0, z), q, sc.set(s, s * (0.9 + k * 0.3), s)); crowns.setMatrixAt(i, m4); crowns.setColorAt(i, c.setHSL(0.27 + k * 0.06, 0.5, 0.36 + k * 0.08)); });
    pine.forEach(([x, z, s, k], i) => { m4.compose(v.set(x, 0, z), q.identity(), sc.set(s, s, s)); pines.setMatrixAt(i, m4); });
    for (const im of [trunks, crowns, pines]) { im.castShadow = true; im.receiveShadow = true; this.scene.add(im); }

    // Bushes along the building
    const bushG = new THREE.IcosahedronGeometry(0.55, 0); bushG.translate(0, 0.35, 0);
    const bushPts = [];
    for (let x = -9.5; x <= 9.5; x += 1.3) { if (Math.abs(x) > 1.8) bushPts.push([x, 7.9]); bushPts.push([x, -7.9]); }
    for (let z = -6.5; z <= 6.5; z += 1.3) { if (Math.abs(z - COMMONS.sideDoor.z) > 1.4) bushPts.push([-9.9, z]); if (Math.abs(z - SCHOOL.sideDoor.z) > 1.4) bushPts.push([9.9, z]); }
    const bushes = new THREE.InstancedMesh(bushG, windify(mat(0x3f8f3a), 0.03), bushPts.length);
    bushPts.forEach(([x, z], i) => { const s = 0.7 + rng() * 0.5; m4.compose(v.set(x, 0, z), q.identity(), sc.set(s, s * 0.8, s)); bushes.setMatrixAt(i, m4); bushes.setColorAt(i, c.setHSL(0.28 + rng() * 0.05, 0.5, 0.3 + rng() * 0.1)); });
    bushes.castShadow = true; this.scene.add(bushes);
    // Flower dots in the beds
    const flG = new THREE.IcosahedronGeometry(0.09, 0);
    const fl = new THREE.InstancedMesh(flG, mat(0xffffff), 160);
    for (let i = 0; i < 160; i++) { const p = bushPts[i % bushPts.length]; m4.makeTranslation(p[0] + (rng() - 0.5) * 1.2, 0.62 + rng() * 0.25, p[1] + (rng() - 0.5) * 0.8); fl.setMatrixAt(i, m4); fl.setColorAt(i, c.set([0xf472b6, 0xfde047, 0xffffff, 0xf97316, 0xa78bfa][i % 5])); }
    this.scene.add(fl);

    // Grass tufts (instanced, wind)
    if (Q.grass) {
      const gG = new THREE.ConeGeometry(0.06, 0.42, 3); gG.translate(0, 0.21, 0);
      const grass = new THREE.InstancedMesh(gG, windify(mat(0x5fae3f), 0.25), Q.grass);
      let n = 0;
      for (let i = 0; n < Q.grass && i < Q.grass * 6; i++) {
        const x = -21 + rng() * 42, z = -19 + rng() * 34;
        if (!ok(x, z, 0)) continue;
        const s = 0.6 + rng() * 0.8; q.setFromAxisAngle(v.set(0, 1, 0), rng() * 6.28);
        m4.compose(v.set(x, 0, z), q, sc.set(s, s, s)); grass.setMatrixAt(n, m4); grass.setColorAt(n, c.setHSL(0.26 + rng() * 0.05, 0.55, 0.33 + rng() * 0.12)); n++;
      }
      grass.count = n; this.scene.add(grass);
    }

    // Pond with an animated water shader (cheap fresnel + ripples)
    const pond = new THREE.Mesh(new THREE.CircleGeometry(3.6, 40), new THREE.ShaderMaterial({
      transparent: true, fog: true,
      uniforms: THREE.UniformsUtils.merge([THREE.UniformsLib.fog, { uTime: this.uniforms.uTime, uSky: { value: new THREE.Color(0x8ec5ea) }, uDeep: { value: new THREE.Color(0x1f6f8b) } }]),
      vertexShader: `varying vec2 vU; varying vec3 vW;
#include <fog_pars_vertex>
        void main(){ vU = uv; vec4 w = modelMatrix*vec4(position,1.); vW = w.xyz; vec4 mvPosition = viewMatrix*w; gl_Position = projectionMatrix*mvPosition;
#include <fog_vertex>
}`,
      fragmentShader: `uniform float uTime; uniform vec3 uSky, uDeep; varying vec2 vU; varying vec3 vW;
#include <fog_pars_fragment>
        void main(){ vec2 p = vU - .5; float r = length(p);
          float rip = sin(r*48. - uTime*2.2)*.5+.5; float n = sin(vW.x*3.1+uTime*1.3)*sin(vW.z*2.7-uTime*1.1);
          vec3 c = mix(uDeep, uSky, .35 + .25*n + .15*rip*smoothstep(.0,.15,r));
          c += vec3(.9,.95,1.)*pow(max(n,0.),8.)*.6; float edge = smoothstep(.5,.46,r);
          gl_FragColor = vec4(c, .92*edge);
#include <colorspace_fragment>
#include <fog_fragment>
}`,
    }));
    pond.material.uniforms.uTime = this.uniforms.uTime;
    pond.rotation.x = -Math.PI / 2; pond.position.set(14, 0.04, 8); this.scene.add(pond); this.pond = pond;
    const rim = new THREE.Mesh(new THREE.TorusGeometry(3.65, 0.22, 6, 40), mat(0xb8b0a2));
    rim.rotation.x = Math.PI / 2; rim.position.set(14, 0.08, 8); rim.receiveShadow = true; this.scene.add(rim);
    this.blockers.push({ x0: 10.2, x1: 17.8, z0: 4.2, z1: 11.8 });
    // Fountain spout particles
    const N = 90, fp = new Float32Array(N * 3); this.fountain = { pts: null, seeds: Array.from({ length: N }, () => [rng(), rng(), rng()]) };
    const fg = new THREE.BufferGeometry(); fg.setAttribute('position', new THREE.BufferAttribute(fp, 3));
    this.fountain.pts = new THREE.Points(fg, new THREE.PointsMaterial({ color: 0xdff4ff, size: 0.09, transparent: true, opacity: 0.85, depthWrite: false }));
    this.scene.add(this.fountain.pts);
    const ped = new THREE.Mesh(new THREE.CylinderGeometry(0.25, 0.4, 0.5, 10), mat(0xc9c1b3)); ped.position.set(14, 0.25, 8); this.scene.add(ped);

    // Street lamps, park bench, mailbox, bike rack
    this.lampHeads = [];
    for (const x of [-5, 5]) {
      const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.09, 4.2, 8), mat(0x2b3240, { m: 0.5, r: 0.5 })); pole.position.set(x, 2.1, 15.6); pole.castShadow = true; this.scene.add(pole);
      const head = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.2, 0.5), mat(0xfff1c1, { e: 0xffd27a, ei: 0 })); head.position.set(x, 4.25, 15.4); this.scene.add(head); this.lampHeads.push(head);
    }
    const bench = new THREE.Group();
    const bm = mat(0x9a6b43), im = mat(0x2b3240);
    for (const [w, h, d, x, y, z] of [[1.8, 0.08, 0.5, 0, 0.45, 0], [1.8, 0.4, 0.06, 0, 0.75, -0.24], [0.08, 0.45, 0.5, -0.8, 0.22, 0], [0.08, 0.45, 0.5, 0.8, 0.22, 0]]) {
      const p = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), w > 1 ? bm : im); p.position.set(x, y, z); p.castShadow = true; bench.add(p);
    }
    bench.position.set(14, 0, 12.8); bench.rotation.y = Math.PI; this.scene.add(bench);
    const mbox = new THREE.Group();
    const post = new THREE.Mesh(new THREE.BoxGeometry(0.1, 1, 0.1), mat(0x5a3d2b)); post.position.y = 0.5;
    const boxM = new THREE.Mesh(new THREE.BoxGeometry(0.35, 0.3, 0.55), mat(0x2563eb)); boxM.position.y = 1.1;
    const flag = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.22, 0.08), mat(0xef4444)); flag.position.set(0.2, 1.2, 0.1);
    mbox.add(post, boxM, flag); mbox.position.set(2.4, 0, 15.1); mbox.traverse(o => o.castShadow = true); this.scene.add(mbox);
    // Clouds: a few soft low-poly puffs drifting overhead
    this.clouds = new THREE.Group();
    const cm = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 1, flatShading: true, transparent: true, opacity: 0.92 });
    for (let i = 0; i < 7; i++) {
      const parts = [];
      for (let j = 0; j < 4; j++) { const geo = new THREE.IcosahedronGeometry(1.4 + rng(), 0); geo.scale(1, 0.55, 1); geo.translate(j * 1.5 - 2, rng() * 0.6, rng()); parts.push(geo.toNonIndexed()); }
      const cl = new THREE.Mesh(mergeGeometries(parts, false), cm);
      cl.position.set(-60 + rng() * 120, 26 + rng() * 8, -50 + rng() * 70); this.clouds.add(cl);
    }
    this.scene.add(this.clouds);
  }

  #fixtures() {
    for (const f of FIXTURES) {
      const g = buildProp(f.kind);
      g.position.set(f.x, 0.12, f.z); g.rotation.y = -f.rot * Math.PI / 2;
      g.userData.fixtureId = f.id; g.userData.kind = f.kind;
      g.traverse(o => { if (o.isMesh) { o.userData.pick = g; this.pickables.push(o); } });
      this.scene.add(g); this.propGroups.set(f.id, g);
      this.#block(f.kind, f.x, f.z, f.rot);
    }
  }
  #block(kind, x, z, rot, id) {
    const dims = { counter: [3.3, 0.9], desk: [1.9, 0.9], sofa: [2.1, 0.9], board: [1.9, 0.3], bench: [1.9, 0.9], review: [1.9, 0.9], shelf: [1.9, 0.45], cabinet: [0.65, 0.65], terminal: [0.85, 0.65], coffee: [0.65, 0.55], plant: [0.5, 0.5], lamp: [0.4, 0.4], schooldesk: [1.05, 0.65], examtable: [2.45, 0.95], chalkboard: [2.4, 0.4], diploma: [0.7, 0.45], honorboard: [2.2, 0.4], globe: [0.6, 0.6], conftable: [3.6, 1.3], callscreen: [2.3, 0.6], qboard: [2.0, 0.55], credenza: [1.64, 0.49], kitchenette: [2.64, 0.64], fridge: [0.72, 0.66], cooler: [0.4, 0.4], cafetable: [0.84, 0.84], puzzletable: [1.2, 0.8] }[kind] || [1, 1];
    let [w, d] = dims; if (rot % 2) [w, d] = [d, w];
    this.blockers.push({ x0: x - w / 2 - 0.15, x1: x + w / 2 + 0.15, z0: z - d / 2 - 0.15, z1: z + d / 2 + 0.15, id });
  }

  /** Replace placed objects with the resolved layout [{id, kind, x, z, rot}]. */
  syncObjects(placed) {
    const keep = new Set(placed.map(p => p.id));
    for (const [id, g] of this.propGroups) {
      if (id.startsWith('fx-')) continue;
      if (!keep.has(id)) { this.scene.remove(g); this.propGroups.delete(id); this.pickables = this.pickables.filter(m => m.userData.pick !== g); }
    }
    this.blockers = this.blockers.filter(b => !b.id);
    const born = [];
    for (const p of placed) {
      let g = this.propGroups.get(p.id);
      if (!g || g.userData.kind !== p.kind) {
        if (g) { this.scene.remove(g); this.pickables = this.pickables.filter(m => m.userData.pick !== g); }
        g = buildProp(p.kind); g.userData.objectId = p.id; g.userData.kind = p.kind;
        g.traverse(o => { if (o.isMesh) { o.userData.pick = g; this.pickables.push(o); } });
        this.scene.add(g); this.propGroups.set(p.id, g); born.push(g);
        g.scale.setScalar(0.01); g.userData.pop = 0;
      }
      g.position.set(p.x, 0.12, p.z); g.rotation.y = -(p.rot || 0) * Math.PI / 2;
      this.#block(p.kind, p.x, p.z, p.rot || 0, p.id);
    }
    return born;
  }

  /** Where an agent stands to use an object, and which way it faces. */
  standPoint(id) {
    const sp = this.school?.stands.get(id) || this.commons?.stands.get(id); if (sp) return { ...sp };
    const g = this.propGroups.get(id); if (!g) return null;
    const s = (g.userData.stand || new THREE.Vector3(0, 0, 0.8)).clone();
    s.applyAxisAngle(new THREE.Vector3(0, 1, 0), g.rotation.y).add(g.position);
    return { x: s.x, z: s.z, face: Math.atan2(g.position.x - s.x, g.position.z - s.z), pose: g.userData.pose || 'idle', sitY: g.userData.sitY };
  }

  // ---------- time of day ----------
  setHour(h) {
    this.hour = h;
    const K = [
      [0, 0x0a1430, 0x1b2a4a, 0.0, 0.35, 0x8fa8ff, 1],
      [5.2, 0x1a2547, 0x5a5578, 0.05, 0.4, 0x9aa8e8, 1],
      [6.5, 0x5d7fb8, 0xf6b38a, 1.3, 0.75, 0xffc58f, 0.4],
      [9, 0x4a90d9, 0xcfe6f5, 2.9, 1.3, 0xfff2dd, 0],
      [16, 0x4a90d9, 0xd6eaf6, 2.9, 1.3, 0xfff2dd, 0],
      [18.4, 0x4b5a9a, 0xf5a06b, 1.3, 0.75, 0xffa766, 0.3],
      [20, 0x16204a, 0x3b3a66, 0.05, 0.4, 0x9aa8e8, 1],
      [24, 0x0a1430, 0x1b2a4a, 0.0, 0.35, 0x8fa8ff, 1],
    ];
    let i = 0; while (i < K.length - 2 && h >= K[i + 1][0]) i++;
    const a = K[i], b = K[i + 1], t = (h - a[0]) / (b[0] - a[0]);
    const lc = (x, y) => new THREE.Color(x).lerp(new THREE.Color(y), t);
    this.skyU.top.value.copy(lc(a[1], b[1])); this.skyU.bottom.value.copy(lc(a[2], b[2]));
    this.scene.fog.color.copy(this.skyU.bottom.value);
    const sunI = a[3] + (b[3] - a[3]) * t, night = a[6] + (b[6] - a[6]) * t;
    this.sun.intensity = Math.max(sunI, 0.25);  // at night the "sun" plays the moon
    this.sun.color.copy(lc(a[5], b[5]));
    this.hemi.intensity = a[4] + (b[4] - a[4]) * t;
    this.hemi.color.copy(new THREE.Color(0xdfefff).lerp(new THREE.Color(0x6d7fb8), night));
    const ang = ((h - 6) / 12) * Math.PI; // sunrise east, sunset west
    const day = h > 6 && h < 18.6;
    const dir = day ? new THREE.Vector3(Math.cos(ang) * 30, Math.max(Math.sin(ang), 0.15) * 34, -14) : new THREE.Vector3(-14, 26, -20);
    this.sun.position.copy(dir); this.sun.target.position.set(0, 0, 0);
    this.skyU.sunDir.value.copy(dir).normalize(); this.skyU.sunCol.value.set(day ? 0xfff2c8 : 0xc8d4ff);
    this.skyU.stars.value = night;
    if (this.scene.environment) this.scene.environmentIntensity = 0.12 + 0.3 * (1 - night);
    this.night = night;
    for (const l of this.nightLights) l.intensity = l.userData.full * night;
    for (const hd of this.lampHeads) hd.material.emissiveIntensity = 2.5 * night;
    for (const g of this.propGroups.values()) if (g.userData.lamp) g.userData.glow.material.emissiveIntensity = 0.2 + 2.2 * night;
  }

  // ---------- camera ----------
  updateCamera(dt) {
    const r = this.rig, k = Math.min(1, dt * 7);
    r.tx += (r.ttx - r.tx) * k; r.tz += (r.ttz - r.tz) * k; r.yaw += (r.tyaw - r.yaw) * k; r.dist += (r.tdist - r.dist) * k;
    const cp = Math.cos(r.pitch), sp = Math.sin(r.pitch);
    this.camera.position.set(r.tx + Math.sin(r.yaw) * cp * r.dist, sp * r.dist, r.tz + Math.cos(r.yaw) * cp * r.dist);
    this.camera.lookAt(r.tx, 0.6, r.tz);
    this.sky.position.copy(this.camera.position);
  }
  pan(dx, dz) {
    const r = this.rig, c = Math.cos(r.yaw), s = Math.sin(r.yaw), f = r.dist / 30;
    r.ttx = clamp(r.ttx + (dx * c + dz * s) * f, -24, 24);
    r.ttz = clamp(r.ttz + (-dx * s + dz * c) * f, -22, 22);
  }
  rotate(d) { this.rig.tyaw += d; }
  zoom(f) { this.rig.tdist = clamp(this.rig.tdist * f, 9, 55); }
  focus(x, z, dist) { this.rig.ttx = x; this.rig.ttz = z; if (dist) this.rig.tdist = dist; }

  // ---------- picking ----------
  pick(ndcX, ndcY) {
    const rc = this.raycaster ||= new THREE.Raycaster();
    rc.setFromCamera({ x: ndcX, y: ndcY }, this.camera);
    const hits = rc.intersectObjects(this.pickables, false);
    if (hits.length) return { obj: hits[0].object.userData.pick || hits[0].object, point: hits[0].point };
    const p = new THREE.Vector3();
    if (rc.ray.intersectPlane(new THREE.Plane(new THREE.Vector3(0, 1, 0), -0.12), p)) return { obj: null, point: p };
    return null;
  }
  toScreen(v, out = {}) {
    const p = (this._tmp ||= new THREE.Vector3()).copy(v).project(this.camera);
    out.x = (p.x * 0.5 + 0.5) * this.w; out.y = (-p.y * 0.5 + 0.5) * this.h; out.vis = p.z < 1 && Math.abs(p.x) < 1.2 && Math.abs(p.y) < 1.2;
    return out;
  }

  resize() {
    const w = this.canvas.clientWidth || innerWidth, h = this.canvas.clientHeight || innerHeight;
    this.w = w; this.h = h;
    this.renderer.setPixelRatio(Math.min(devicePixelRatio || 1, QUALITY[this.q].maxDpr) * this.dprScale);
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h; this.camera.updateProjectionMatrix();
    if (!this.sized) { this.sized = true; if (w / h < 0.8) { this.rig.dist = this.rig.tdist = 44; } }
  }
  setDprScale(s) { s = clamp(s, 0.6, 1); if (Math.abs(s - this.dprScale) > 0.04) { this.dprScale = s; this.resize(); } }

  update(dt) {
    this.clock += dt; this.uniforms.uTime.value = this.clock;
    this.updateCamera(dt);
    this.#updateWalls(dt);
    // object pop-in
    for (const g of this.propGroups.values()) {
      if (g.userData.pop !== undefined) {
        g.userData.pop = Math.min(1, g.userData.pop + dt * 3.2);
        const t = g.userData.pop, e = 1 + 2.7 * Math.pow(t - 1, 3) + 1.7 * Math.pow(t - 1, 2);
        g.scale.setScalar(Math.max(0.01, e));
        if (t >= 1) { g.scale.setScalar(1); delete g.userData.pop; }
      }
      if (g.userData.swayAll && !g.userData.pop) g.rotation.z = Math.sin(this.clock * 1.1 + g.position.x) * 0.025;
    }
    // fountain
    const fp = this.fountain.pts.geometry.attributes.position;
    this.fountain.seeds.forEach(([a, b, c], i) => {
      const t = (this.clock * 0.9 + c) % 1, ang = a * 6.283, sp = 0.35 + b * 0.45;
      fp.setXYZ(i, 14 + Math.cos(ang) * sp * t * 1.6, 0.5 + t * 2.4 - t * t * 2.6, 8 + Math.sin(ang) * sp * t * 1.6);
    });
    fp.needsUpdate = true;
    this.clouds.children.forEach((c, i) => { c.position.x += dt * (0.6 + i * 0.07); if (c.position.x > 70) c.position.x = -70; });
  }
  render() { this.renderer.render(this.scene, this.camera); }
}

function clamp(v, a, b) { return Math.max(a, Math.min(b, v)); }
function mulberry(a) { return () => { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }
