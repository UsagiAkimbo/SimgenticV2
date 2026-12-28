// Simgentic 0.1 — procedural Web Audio. No audio files: every sound is synthesized.
// Graph: [sfx | (music + ambience) -> duck] -> master -> compressor -> destination.
// Every public method is wrapped so it never throws (e.g. in Node/jsdom with no AudioContext).

const AC = typeof globalThis !== 'undefined' && (globalThis.AudioContext || globalThis.webkitAudioContext);

let ctx = null, master, sfxBus, musicBus, ambBus, duck, noiseBuf, typeFilter, footFilter, timer = null;
let vol = 0.8, musicOn = false, ambOn = true, hour = 12, speed = 1, typingOn = false;
let ambDay = null, ambNight = null;                 // looping noise layers {src, gain}
let nextBeat = 0, step = 0, nextType = 0;           // scheduler state
const LOOKAHEAD = 0.25, TICK_MS = 50, BEAT = 60 / 80 / 2; // 8th note at 80 BPM

const safe = (fn) => (...a) => { try { return fn(...a); } catch (e) { /* audio must never break the game */ } };
const now = () => ctx.currentTime;
const mtof = (m) => 440 * Math.pow(2, (m - 69) / 12);
const rand = (a, b) => a + Math.random() * (b - a);
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

// ---------- low-level voices (all self-cleaning) ----------
function out(dest, pan) {
  if (!pan || !ctx.createStereoPanner) return { node: dest, extra: null };
  const p = ctx.createStereoPanner(); p.pan.value = clamp(pan, -1, 1); p.connect(dest);
  return { node: p, extra: p };
}
function env(g, t, a, peak, dur) {
  g.gain.setValueAtTime(0.0001, t);
  g.gain.linearRampToValueAtTime(peak, t + a);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
}
// tone({f, f2, type, t, dur, a, v, pan, dest, lp})
function tone(o) {
  const t = o.t ?? now(), dur = o.dur ?? 0.2;
  const osc = ctx.createOscillator(), g = ctx.createGain();
  osc.type = o.type || 'sine';
  osc.frequency.setValueAtTime(o.f, t);
  if (o.f2) osc.frequency.exponentialRampToValueAtTime(o.f2, t + dur * (o.glide ?? 0.8));
  if (o.detune) osc.detune.value = o.detune;
  env(g, t, o.a ?? 0.005, o.v ?? 0.2, dur);
  const { node, extra } = out(o.dest || sfxBus, o.pan);
  let lp = null;
  if (o.lp) { lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = o.lp; g.connect(lp); lp.connect(node); }
  else g.connect(node);
  osc.connect(g);
  osc.start(t); osc.stop(t + dur + 0.02);
  osc.onended = () => { osc.disconnect(); g.disconnect(); lp && lp.disconnect(); extra && extra.disconnect(); };
  return osc;
}
// soft bell: fundamental + quiet inharmonic partial
function bell(f, t, dur, v, pan) {
  tone({ f, t, dur, v, pan, a: 0.004 });
  tone({ f: f * 2.76, t, dur: dur * 0.4, v: v * 0.18, pan, a: 0.002 });
}
// filtered noise burst: noise({t, dur, v, type, f, f2, q, pan, dest, filter})
function noise(o) {
  const t = o.t ?? now(), dur = o.dur ?? 0.1;
  const src = ctx.createBufferSource(), g = ctx.createGain();
  src.buffer = noiseBuf;
  env(g, t, o.a ?? 0.004, o.v ?? 0.1, dur);
  // o.filter = a shared, permanently-connected filter (cheap path); otherwise an own filter if o.f is set
  const { node, extra } = out(o.filter || o.dest || sfxBus, o.pan);
  let flt = null;
  if (!o.filter && o.f) {
    flt = ctx.createBiquadFilter();
    flt.type = o.type || 'bandpass'; flt.Q.value = o.q ?? 1;
    flt.frequency.setValueAtTime(o.f, t);
    if (o.f2) flt.frequency.exponentialRampToValueAtTime(o.f2, t + dur);
    g.connect(flt); flt.connect(node);
  } else g.connect(node);
  src.connect(g);
  src.start(t, Math.random() * 1.5, dur + 0.02);
  src.onended = () => { src.disconnect(); g.disconnect(); flt && flt.disconnect(); extra && extra.disconnect(); };
}

// ---------- one-shot sound library ----------
const C5 = 523.25, E5 = 659.25, G5 = 783.99, C6 = 1046.5;
const SOUNDS = {
  click:   (t, p, v) => { tone({ f: 900, f2: 620, type: 'triangle', t, dur: 0.06, v: 0.22 * v, pan: p }); },
  hover:   (t, p, v) => { tone({ f: 1500, t, dur: 0.025, v: 0.045 * v, pan: p }); },
  open:    (t, p, v) => { noise({ t, dur: 0.2, f: 400, f2: 2400, q: 1.2, v: 0.12 * v, pan: p, a: 0.06 });
                          tone({ f: 320, f2: 640, t, dur: 0.16, v: 0.06 * v, pan: p, a: 0.04 }); },
  close:   (t, p, v) => { noise({ t, dur: 0.18, f: 2200, f2: 380, q: 1.2, v: 0.11 * v, pan: p, a: 0.03 });
                          tone({ f: 600, f2: 300, t, dur: 0.15, v: 0.05 * v, pan: p, a: 0.02 }); },
  pie:     (t, p, v) => { tone({ f: 480, f2: 960, t, dur: 0.09, v: 0.22 * v, pan: p, glide: 0.5 }); },
  place:   (t, p, v) => { tone({ f: 150, f2: 70, t, dur: 0.18, v: 0.45 * v, pan: p });
                          noise({ t, dur: 0.05, type: 'lowpass', f: 700, v: 0.18 * v, pan: p });
                          [1760, 2350, 3130].forEach((f, i) => tone({ f, t: t + 0.07 + i * 0.045, dur: 0.18, v: 0.05 * v, pan: p })); },
  pickup:  (t, p, v) => { tone({ f: 300, f2: 720, t, dur: 0.11, v: 0.2 * v, pan: p }); },
  error:   (t, p, v) => { tone({ f: 233, type: 'triangle', t, dur: 0.13, v: 0.2 * v, pan: p, lp: 900 });
                          tone({ f: 185, type: 'triangle', t: t + 0.15, dur: 0.18, v: 0.2 * v, pan: p, lp: 900 }); },
  notify:  (t, p, v) => { bell(880, t, 0.45, 0.16 * v, p); bell(1318.5, t + 0.12, 0.6, 0.16 * v, p); },
  stage:   (t, p, v) => { [C5, E5, G5].forEach((f, i) => bell(f, t + i * 0.075, 0.4, 0.14 * v, p)); },
  success: (t, p, v) => { [C5, E5, G5, C6].forEach((f, i) => bell(f, t + i * 0.025, 1.4, 0.1 * v, p));
                          tone({ f: 130.8, t, dur: 1.0, v: 0.08 * v, pan: p, a: 0.02 }); },
  fail:    (t, p, v) => { [659.25, 523.25, 440].forEach((f, i) =>
                            tone({ f, type: 'triangle', t: t + i * 0.16, dur: 0.3, v: 0.13 * v, pan: p, lp: 1400 })); },
  hire:    (t, p, v) => { [C5, E5, G5].forEach((f, i) => bell(f, t + i * 0.09, 0.25, 0.13 * v, p)); bell(C6, t + 0.27, 0.7, 0.15 * v, p); },
  coin:    (t, p, v) => { tone({ f: 987.8, type: 'triangle', t, dur: 0.08, v: 0.12 * v, pan: p });
                          bell(1318.5, t + 0.07, 0.4, 0.13 * v, p); },
  camera:  (t, p, v) => { noise({ t, dur: 0.12, f: 1100, f2: 2600, q: 2, v: 0.05 * v, pan: p, a: 0.03 }); },
  ai:      (t, p, v) => { for (let i = 0; i < 6; i++) tone({ f: rand(1800, 4200), t: t + i * 0.055 + rand(0, 0.02), dur: 0.25, v: 0.035 * v, pan: clamp((p || 0) + rand(-0.4, 0.4), -1, 1), a: 0.01 });
                          noise({ t, dur: 0.4, f: 6000, q: 3, v: 0.025 * v, pan: p, a: 0.15 }); },
  // ---- 0.2 school sounds ----
  // gentle descending three-tone chime (G5-E5-C5), 6 voices, ~1.15 s
  schoolbell: (t, p, v) => { [G5, E5, C5].forEach((f, i) => bell(f, t + i * 0.22, 0.7, 0.13 * v, p)); },
  // soft paper page turn: rising band-passed swish + tiny settle, 2 voices, ~0.3 s
  page:    (t, p, v) => { noise({ t, dur: 0.22, f: 1400, f2: 4200, q: 0.8, v: 0.07 * v, pan: p, a: 0.08 });
                          noise({ t: t + 0.2, dur: 0.06, type: 'highpass', f: 3000, v: 0.035 * v, pan: p, a: 0.005 }); },
  // rubber stamp: low thump + muffled body + short paper slap, 3 voices, ~0.2 s
  stamp:   (t, p, v) => { tone({ f: 120, f2: 55, t, dur: 0.16, v: 0.3 * v, pan: p, glide: 0.6 });
                          noise({ t, dur: 0.05, type: 'lowpass', f: 800, v: 0.14 * v, pan: p });
                          noise({ t: t + 0.008, dur: 0.035, f: 2600, q: 0.9, v: 0.08 * v, pan: p, a: 0.002 }); },
  // short warm fanfare: soft triangle pickup G4-C5-E5 into a held C-E-G chord over a low C, 7 voices, ~1.15 s
  diploma: (t, p, v) => { [392, C5, E5].forEach((f, i) => tone({ f, type: 'triangle', t: t + i * 0.12, dur: 0.16, v: 0.1 * v, pan: p, a: 0.01, lp: 1800 }));
                          [C5, E5, G5].forEach((f) => tone({ f, type: 'triangle', t: t + 0.38, dur: 0.75, v: 0.075 * v, pan: p, a: 0.03, lp: 2000 }));
                          tone({ f: 130.8, t: t + 0.38, dur: 0.75, v: 0.07 * v, pan: p, a: 0.04, lp: 400 }); },
  // ---- 0.3 Commons sounds ----
  // meeting chime: two soft rising bells (C5 then G5) over a low hum, 3 voices, ~0.9 s
  meeting: (t, p, v) => { bell(C5, t, 0.5, 0.12 * v, p); bell(G5, t + 0.16, 0.7, 0.12 * v, p);
                          tone({ f: 196, t, dur: 0.6, v: 0.05 * v, pan: p, a: 0.05, lp: 600 }); },
  // pin: a tiny tack tap into cork, 2 voices, ~0.08 s
  pin:     (t, p, v) => { tone({ f: 1800, f2: 1100, t, dur: 0.03, v: 0.08 * v, pan: p });
                          noise({ t, dur: 0.04, type: 'lowpass', f: 900, v: 0.07 * v, pan: p }); },
};

// ---------- music: generative lo-fi, I-vi-IV-V in C, swung 8ths ----------
const CHORDS = [[60, 64, 67, 71], [57, 60, 64, 67], [53, 57, 60, 64], [55, 59, 62, 65]]; // Cmaj7 Am7 Fmaj7 G7
const PENTA = [72, 74, 76, 79, 81, 84];
function musicChord(notes, t, len) {
  const g = ctx.createGain(), lp = ctx.createBiquadFilter();
  lp.type = 'lowpass'; lp.frequency.value = 1100; lp.Q.value = 0.3;
  g.gain.setValueAtTime(0.0001, t);
  g.gain.linearRampToValueAtTime(0.22, t + 0.06);
  g.gain.exponentialRampToValueAtTime(0.09, t + 0.8);
  g.gain.exponentialRampToValueAtTime(0.0001, t + len);
  g.connect(lp); lp.connect(musicBus);
  let live = 0;
  const done = () => { if (--live === 0) { g.disconnect(); lp.disconnect(); } };
  notes.forEach((m) => [-6, 6].forEach((d) => {
    const o = ctx.createOscillator(); o.type = d < 0 ? 'triangle' : 'sine';
    o.frequency.value = mtof(m); o.detune.value = d;
    o.connect(g); o.start(t); o.stop(t + len + 0.05); live++;
    o.onended = () => { o.disconnect(); done(); };
  }));
  tone({ f: mtof(notes[0] - 12), t, dur: len * 0.9, v: 0.2, dest: musicBus, a: 0.03, lp: 400 }); // bass
}
function musicStep(s, t) {
  const bar = Math.floor(s / 8) % CHORDS.length, pos = s % 8;
  const swungT = t + (pos % 2 ? BEAT * 0.33 : 0);
  if (pos === 0) musicChord(CHORDS[bar], t, BEAT * 8);
  if (pos === 4 && Math.random() < 0.5) musicChord(CHORDS[bar].slice(1), swungT, BEAT * 3.5);
  if (Math.random() < (pos % 2 ? 0.22 : 0.35)) {
    const m = PENTA[Math.floor(Math.random() * PENTA.length)];
    tone({ f: mtof(m), t: swungT, dur: rand(0.3, 0.7), v: rand(0.06, 0.1), dest: musicBus, a: 0.01, lp: 2500 });
  }
}

// ---------- ambience ----------
function dayness(h) { // 1 by day, 0 by night, smooth at dawn (5-7) and dusk (18-20)
  h = ((h % 24) + 24) % 24;
  if (h >= 7 && h <= 18) return 1;
  if (h <= 5 || h >= 20) return 0;
  return h < 12 ? (h - 5) / 2 : (20 - h) / 2;
}
function ambLayer(type, f, q) {
  const src = ctx.createBufferSource(), flt = ctx.createBiquadFilter(), g = ctx.createGain();
  src.buffer = noiseBuf; src.loop = true;
  flt.type = type; flt.frequency.value = f; flt.Q.value = q;
  g.gain.value = 0;
  src.connect(flt); flt.connect(g); g.connect(ambBus); src.start();
  return { src, g };
}
function applyAmbience(ramp = 2) {
  if (!ctx) return;
  if (ambOn && !ambDay) { ambDay = ambLayer('bandpass', 900, 0.4); ambNight = ambLayer('lowpass', 280, 0.7); }
  const d = dayness(hour), t = now();
  if (ambDay) { ambDay.g.gain.setTargetAtTime(0.05 * d, t, ramp / 3); ambNight.g.gain.setTargetAtTime(0.08 * (1 - d), t, ramp / 3); }
  ambBus.gain.setTargetAtTime(ambOn ? 1 : 0, t, 0.3);
}
function bird(t) {
  const n = 2 + Math.floor(Math.random() * 3), base = rand(2400, 3600), pan = rand(-0.8, 0.8);
  for (let i = 0; i < n; i++) {
    const tt = t + i * rand(0.09, 0.14), car = ctx.createOscillator(), mod = ctx.createOscillator();
    const mg = ctx.createGain(), g = ctx.createGain(), { node, extra } = out(ambBus, pan);
    car.frequency.setValueAtTime(base, tt); car.frequency.exponentialRampToValueAtTime(base * rand(1.2, 1.5), tt + 0.07);
    mod.frequency.value = rand(30, 60); mg.gain.value = base * 0.06;
    mod.connect(mg); mg.connect(car.frequency); car.connect(g); g.connect(node);
    env(g, tt, 0.01, 0.025, 0.09);
    car.start(tt); mod.start(tt); car.stop(tt + 0.1); mod.stop(tt + 0.1);
    car.onended = () => { car.disconnect(); mod.disconnect(); mg.disconnect(); g.disconnect(); extra && extra.disconnect(); };
  }
}
function cricket(t) {
  const o = ctx.createOscillator(), g = ctx.createGain(), { node, extra } = out(ambBus, rand(-0.9, 0.9));
  o.frequency.value = rand(4300, 4800); o.connect(g); g.connect(node);
  g.gain.setValueAtTime(0, t);
  const pulses = 3 + Math.floor(Math.random() * 2);
  for (let i = 0; i < pulses; i++) { // one oscillator, gated into short pulses
    const pt = t + i * 0.045;
    g.gain.setValueAtTime(0, pt); g.gain.linearRampToValueAtTime(0.012, pt + 0.008); g.gain.linearRampToValueAtTime(0, pt + 0.03);
  }
  o.start(t); o.stop(t + pulses * 0.045 + 0.05);
  o.onended = () => { o.disconnect(); g.disconnect(); extra && extra.disconnect(); };
}

// ---------- single lookahead scheduler (AudioContext clock) ----------
function tick() {
  if (!ctx || ctx.state !== 'running') return;
  const t = now(), horizon = t + LOOKAHEAD;
  if (musicOn) {
    if (nextBeat < t - 0.1) nextBeat = t + 0.05; // tab was throttled: resync instead of bursting
    while (nextBeat < horizon) { musicStep(step++, nextBeat); nextBeat += BEAT; }
  }
  if (typingOn) {
    if (nextType < t - 0.1) nextType = t + 0.05;
    while (nextType < horizon) {
      noise({ t: nextType, dur: rand(0.012, 0.022), v: rand(0.025, 0.05), filter: typeFilter });
      nextType += Math.random() < 0.08 ? rand(0.35, 0.8) : rand(0.06, 0.17); // occasional thinking pause
    }
  }
  if (ambOn && speed > 0) {
    const d = dayness(hour), dt = TICK_MS / 1000;
    if (Math.random() < 0.3 * dt * d) bird(t + rand(0.05, 0.2));
    if (Math.random() < 1.2 * dt * (1 - d)) cricket(t + rand(0.05, 0.2));
  }
}

function build() {
  ctx = new AC();
  const comp = ctx.createDynamicsCompressor();
  comp.threshold.value = -18; comp.ratio.value = 3; comp.attack.value = 0.005; comp.release.value = 0.2;
  comp.connect(ctx.destination);
  master = ctx.createGain(); master.gain.value = vol; master.connect(comp);
  sfxBus = ctx.createGain(); sfxBus.connect(master);
  duck = ctx.createGain(); duck.gain.value = speed === 0 ? 0.3 : 1; duck.connect(master);
  musicBus = ctx.createGain(); musicBus.gain.value = 0; musicBus.connect(duck);   // ~-24 dB when on
  ambBus = ctx.createGain(); ambBus.gain.value = 0; ambBus.connect(duck);
  noiseBuf = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);           // one shared 2 s noise buffer
  const d = noiseBuf.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  // shared filters: noise bursts route src->gain->filter, filter stays connected
  typeFilter = ctx.createBiquadFilter(); typeFilter.type = 'highpass'; typeFilter.frequency.value = 2200; typeFilter.connect(sfxBus);
  footFilter = ctx.createBiquadFilter(); footFilter.type = 'lowpass'; footFilter.frequency.value = 900; footFilter.connect(sfxBus);
  timer = setInterval(safe(tick), TICK_MS);
}

export const Sfx = {
  init: safe(() => {
    if (!AC) return;
    if (!ctx) { build(); applyAmbience(0.1); Sfx.setMusic(musicOn); }
    if (ctx.state === 'suspended' && ctx.resume) ctx.resume().catch(() => {});
  }),
  play: safe((name, opts = {}) => {
    if (!ctx || ctx.state === 'closed' || !SOUNDS[name]) return; // suspended is ok: plays on resume
    SOUNDS[name](now() + 0.005, opts.pan || 0, clamp(opts.vol ?? 1, 0, 1));
  }),
  setVolume: safe((v) => { vol = clamp(+v || 0, 0, 1); if (ctx) master.gain.setTargetAtTime(vol, now(), 0.05); }),
  setMusic: safe((on) => {
    musicOn = !!on;
    if (!ctx) return;
    if (musicOn) { nextBeat = now() + 0.1; step = 0; }
    musicBus.gain.setTargetAtTime(musicOn ? 0.063 : 0, now(), 0.4);
  }),
  setAmbient: safe((on) => { ambOn = !!on; applyAmbience(); }),
  setTimeOfDay: safe((h) => { hour = +h || 0; applyAmbience(); }),
  setSpeed: safe((s) => {
    speed = clamp(Math.round(+s || 0), 0, 3);
    if (ctx) duck.gain.setTargetAtTime(speed === 0 ? 0.3 : 1, now(), 0.15);
  }),
  footstep: safe((pan = 0) => {
    if (!ctx || ctx.state !== 'running') return;
    noise({ t: now(), dur: 0.035, v: rand(0.03, 0.045), filter: footFilter, pan }); // 3-4 nodes, self-cleaning
  }),
  typing: safe((on) => { typingOn = !!on; if (ctx && typingOn) nextType = now() + 0.05; }),
  get ready() { try { return !!ctx && ctx.state === 'running'; } catch (e) { return false; } },
};

export default Sfx;
