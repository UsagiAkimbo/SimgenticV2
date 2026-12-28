// Runs the real game loop headless (main.js with a stand-in renderer) and checks
// the Commons behaviour over game time: meeting seats, pinning, break room chat,
// time together, office hours.
import { dom, fakeRenderer } from './env.mjs';
import fs from 'node:fs';
const WEB = '/home/user/sg/web/js/';
const html = fs.readFileSync('/home/user/sg/web/index.html', 'utf8');
document.body.innerHTML = html.split('<body>')[1].split('<script')[0];
globalThis.__fakeRenderer = fakeRenderer();
const src = fs.readFileSync(WEB + 'main.js', 'utf8').replace('new World(this.canvas, this.quality)', 'new World(this.canvas, this.quality, { renderer: globalThis.__fakeRenderer })');
fs.writeFileSync(WEB + 'main.livetest.js', src);
try { localStorage.setItem('simgentic.welcomed', '1'); } catch {}
let fails = 0, n = 0; const ok = (c, m) => { n++; if (!c) { fails++; console.log('FAIL', m); } };
try {
  const store = await import(WEB + 'store.js');
  const M = await import(WEB + 'manager.js');
  const C = await import(WEB + 'commons.js');
  const T = await import(WEB + 'team.js');
  const ai = await import(WEB + 'ai.js');
  ai._setBackend(ai._make.practiceBackend());
  await import(WEB + 'main.livetest.js');
  const g = window.__simgentic || globalThis.__simgentic;
  await new Promise(r => setTimeout(r, 200));
  ok(g && g.loaded, 'game booted');
  for (const [id, name, role, room] of [['ada', 'Ada', 'builder', 'A'], ['theo', 'Theo', 'builder', 'A'], ['rosa', 'Rosa', 'writer', 'B'], ['ines', 'Ines', 'researcher', 'B'], ['kai', 'Kai', 'analyst', 'B']]) M.hireAgent({ id, role, name, room });
  let t = performance.now() + 100; const realNow = performance.now.bind(performance);
  const run = (secs, speed = 1) => { g.setSpeed(speed); for (let i = 0; i < secs * 30; i++) { t += 33.4; globalThis.performance.now = () => t; g.loop(t); } };
  const plan = id => g.chars.get(id)?.plan;
  const pos = id => g.chars.get(id).c.pos;
  // 10 AM, everyone rested
  g.clockMode = 'game'; run(0.1); g.simMin = 10 * 60;
  for (const id of ['ada', 'theo', 'rosa', 'ines', 'kai']) { (g.needs ||= {})[id] = { energy: 90, memory: 90, practice: 60, teamwork: 80 }; }
  run(5);
  console.log('hour before meeting', g.hour().toFixed(2));
  // a meeting brings all five to their seats
  const mid = C.startMeeting({ title: 'Kickoff', attendees: ['ada', 'theo', 'rosa', 'ines', 'kai'], mode: 'managed', by: 'Claude' });
  run(40, 2);
  const seats = ['ada', 'theo', 'rosa', 'ines', 'kai'].map(id => plan(id)?.objectId);
  ok(new Set(seats).size === 5 && seats.every(s => /^mt-seat-/.test(s)), 'each attendee has its own seat: ' + seats);
  const sat = ['ada', 'theo', 'rosa', 'ines', 'kai'].filter(id => { const e = g.chars.get(id); return e.c.arrived && e.c.pose === 'sit'; });
  ok(sat.length === 5, `all five sat down (${sat.join(',')})`);
  // a line from Ada shows over her head and on the call screen
  await C.postToMeeting(mid, { who: 'ada', text: 'I can take the seats and the screen.' });
  run(0.2);
  const tag = g.chars.get('ada').tag;
  ok(tag.className.includes('say') && tag.textContent.includes('I can take the seats'), 'speech bubble over Ada');
  ok(g.world.commons.screen.key.includes('Kickoff') && g.world.commons.screen.key.includes('"speaker":"Ada"'), 'call screen shows the meeting and the speaker');
  await C.closeMeeting(mid, { minutes: { summary: 'ok', decisions: [], actions: [] }, by: 'Claude' });
  run(5);
  ok(!['ada', 'theo', 'rosa', 'ines', 'kai'].some(id => plan(id)?.kind === 'meeting'), 'closing the meeting frees everyone');
  // a question gets pinned on the board
  const q = T.raiseQuestion('rosa', 'Should replies be read aloud by default?');
  run(1);
  ok(plan('rosa')?.kind === 'pin', 'Rosa heads to the board to pin her question');
  run(40, 2);
  ok(g.pinned.has(q), 'the question got pinned');
  ok(g.world.commons.board.key.includes('read aloud'), 'the board shows the note');
  console.log('hour before breaks', g.hour().toFixed(2));
  // tired agents take breaks in the break room, together, and time adds up
  for (const id of ['ines', 'kai']) { g.needs[id].energy = 40; store.patch('agents', id, { needs: { ...g.needs[id] } }); g.chars.get(id).plan = null; }
  for (let k = 0; k < 40 && !(g.chars.get('ines').c.arrived && g.chars.get('kai').c.arrived && /^br-/.test(plan('kai')?.objectId || '')); k++) run(1, 1);
  const bi = plan('ines')?.objectId, bk = plan('kai')?.objectId;
  ok(/^br-/.test(bi) && /^br-/.test(bk) && bi !== bk, `Ines and Kai on a break in the break room (${bi}, ${bk})`);
  run(4, 1);
  const chat = g.chars.get('ines').chatting;
  ok(chat && chat.with.includes('Kai'), 'Ines is chatting with Kai');
  ok(g.chars.get('ines').tag.textContent.includes('Chatting with Kai'), 'label says who she is chatting with');
  C.flushTogether(true);
  const p = store.state.pairs[C.pairId('ines', 'kai')];
  ok(p && p.minutes > 3, `time together recorded (${p?.minutes} min)`);
  // office hours still hold: after 6 PM a job waiting for approval sends its agent home
  store.put('orders', 'oA', { agentId: 'theo', title: 'x', mode: 'managed', stage: 'approve', status: 'waiting', waiting: 'approve', events: [] });
  g.simMin = 18 * 60 + 30; run(1);
  ok(plan('theo')?.kind === 'home', 'after hours Theo goes home while the job waits for approval');
  ok(['ada', 'rosa', 'ines', 'kai'].every(id => plan(id)?.kind === 'home'), 'everyone else goes home after hours');
  g.simMin = 10 * 60; g.needs.theo.energy = 50; run(1);
  ok(/^br-/.test(plan('theo')?.objectId || ''), 'during hours, tired while waiting: break room');
  // the board stays a valid canvas draw; screen idles
  ok(g.world.commons.screen.key.includes('"title":""'), 'screen idle with no meeting');
} catch (e) { fails++; console.log('ERROR', e.stack); }
finally { fs.unlinkSync(WEB + 'main.livetest.js'); }
console.log(fails ? `${fails} of ${n} FAILED` : `live: all ${n} checks pass`);
process.exit(fails ? 1 : 0);
