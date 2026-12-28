// Headless UI checks (jsdom): the meeting room and break room panels, the mic
// button fallbacks, the question card on a stopped work order.
import { dom } from './env.mjs';
import fs from 'node:fs';
const html = fs.readFileSync('/home/user/sg/web/index.html', 'utf8');
document.body.innerHTML = html.split('<body>')[1].split('<script')[0];
const W = '/home/user/sg/web/js/';
const store = await import(W + 'store.js'); await store.connect();
const { state } = store;
const ai = await import(W + 'ai.js');
const UI = await import(W + 'ui.js');
const M = await import(W + 'manager.js');
const T = await import(W + 'team.js');
const C = await import(W + 'commons.js');
const V = await import(W + 'voice.js');
let fails = 0, n = 0; const ok = (c, m) => { n++; if (!c) { fails++; console.log('FAIL', m); } };
const game = { chars: new Map(), settings: { readAloud: false }, sendBreak() {}, focusCommons() {}, setPose() {}, setResting() {}, world: { wallMode: 'cut' }, speed: 1, quality: 'medium', clockMode: 'game', setSpeed() {} };
UI.ui.game = game;
ai._setBackend({ kind: 'claude', limits: async () => ({}), ask: async ({ prompt }) => ({ text: prompt.includes('[[meeting-turn]]') ? JSON.stringify({ replies: [{ agent: 'ada', text: 'On it.' }], questions: [] }) : JSON.stringify({ summary: 's', decisions: [], actions: [] }) }) });
await V.prepareVoice();
M.hireAgent({ id: 'ada', role: 'builder', name: 'Ada', room: 'A' });
M.hireAgent({ id: 'kai', role: 'analyst', name: 'Kai', room: 'B' });
const $ = s => document.querySelector(s), $$ = s => [...document.querySelectorAll(s)];
const click = el => el.dispatchEvent(new dom.window.MouseEvent('click', { bubbles: true }));
const btn = t => $$('#panel button').find(b => b.textContent.includes(t));

// meeting room with a question
const q = T.raiseQuestion('ada', 'Six seats or eight?');
UI.openMeetingRoom();
ok(!$('#panel').hidden && $('#panel h2').textContent === 'Meeting room', 'meeting room opens');
ok($$('.qcard').length === 1 && $('.qcard p').textContent.includes('Six seats'), 'question card shows');
ok($$('.mic').length >= 1, 'mic button present');
// no voice here: the mic explains and typing works
click($('.qcard .mic'));
ok(!$('#tip').hidden && /Typing|typing/.test($('#tip').textContent), 'mic without speech recognition explains the fallback');
const ta = $('.qcard textarea'); ta.value = 'Six'; ta.dispatchEvent(new dom.window.Event('input'));
click(btn('Answer')); await new Promise(r => setTimeout(r, 30));
ok(state.questions[q].status === 'answered' && state.questions[q].answer === 'Six', 'answer from the panel');
// goal
const gi = $('#goal-input'); gi.value = 'Ship it'; gi.dispatchEvent(new dom.window.Event('input')); click(btn('Save'));
ok(state.office.main.goal.text === 'Ship it', 'goal saved from the panel');
// start a meeting
UI.ui.onPanelChange = null; UI.openMeetingRoom();
const title = $('#mtg-title'); title.value = 'Kickoff'; title.dispatchEvent(new dom.window.Event('input'));
click(btn('Start the meeting'));
UI.ui.onPanelChange?.('meetings');
ok(C.openMeeting()?.title === 'Kickoff' && C.openMeeting().attendees.length === 2, 'meeting started with both agents');
ok($('#mtg-input') && btn('End and write minutes'), 'meeting view shows');
const mi = $('#mtg-input'); mi.value = 'Who takes the seats?'; mi.dispatchEvent(new dom.window.Event('input'));
click(btn('Send')); await new Promise(r => setTimeout(r, 50));
ok(C.openMeeting().messages.some(x => x.who === 'ada' && x.text === 'On it.'), 'a message gets a reply');
ok($$('#mtg-log .msg.them').length >= 1, 'reply shows in the log');
click(btn('End and write minutes')); await new Promise(r => setTimeout(r, 50));
ok(!C.openMeeting() && C.pastMeetings().length === 1, 'meeting closed with minutes');
// a work order stopped on questions shows them with answer boxes
store.put('orders', 'o1', { agentId: 'kai', title: 'Measure', request: 'x', mode: 'managed', stage: 'restate', status: 'waiting', waiting: 'restate', restate: { goal: 'g' }, events: [] });
T.raiseQuestion('kai', 'Phone or desktop?', { orderId: 'o1' });
UI.openOrder('o1');
ok($$('.qcard').length === 1 && $('#panel h3').textContent.includes('question'), 'order panel shows the question');
// break room
C.addTogether('ada', 'kai', 25); C.flushTogether(true);
UI.openBreakRoom();
ok($('#panel h2').textContent === 'Break room' && btn('Huddle') && !btn('Huddle').disabled, 'break room shows a ready pair');
ok($('#panel').textContent.includes('Time together is a readout of minutes'), 'honest readout wording');
console.log(fails ? `${fails} of ${n} FAILED` : `ui: all ${n} checks pass`);
process.exit(fails ? 1 : 0);
