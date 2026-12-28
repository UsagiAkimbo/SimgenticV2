// Headless checks for the Commons logic: questions, meetings, minutes, huddles,
// agreements in instructions, manager commands and the routine's decisions.
import './env.mjs';
const W = '/home/user/sg/web/js/';
const store = await import(W + 'store.js');
const { state, connect, put, list } = store;
const ai = await import(W + 'ai.js');
const orders = await import(W + 'orders.js');
const C = await import(W + 'commons.js');
const T = await import(W + 'team.js');
const M = await import(W + 'manager.js');
const { decide } = await import(W + 'agents3d.js');
const D = await import(W + 'data.js');
let fails = 0, n = 0; const ok = (c, m) => { n++; if (!c) { fails++; console.log('FAIL', m); } };
await connect();
// a fake Claude: answers by marker
let screenPass = true, prompts = [];
const fake = { kind: 'claude', limits: async () => ({}), ask: async ({ prompt }) => {
  prompts.push(prompt);
  if (prompt.includes('[[meeting-turn]]')) return { text: JSON.stringify({ replies: [{ agent: 'ada', text: 'I can take the seats.' }, { agent: 'zzz', text: 'not an attendee' }], questions: [{ agent: 'kai', text: 'Should read-aloud be on by default?' }] }) };
  if (prompt.includes('[[meeting-minutes]]')) return { text: JSON.stringify({ summary: 'We split the work.', decisions: ['Ada builds seats'], actions: [{ agent: 'ada', text: 'Build the seats' }, { agent: 'Kai', text: 'Measure draws' }] }) };
  if (prompt.includes('[[huddle-draft]]')) return { text: JSON.stringify({ gives: { ada: 'a file list with each plan', kai: 'draw counts in a table' }, text: 'Plans list files; measurements come back as a table.', why: 'Fewer reworks' }) };
  if (prompt.includes('[[huddle-screen]]')) return { text: JSON.stringify({ pass: screenPass, why: screenPass ? 'Loosens nothing' : 'Skips a review' }) };
  return { text: '{}' };
} };
ai._setBackend(fake);
M.hireAgent({ id: 'ada', role: 'builder', name: 'Ada', room: 'A' });
M.hireAgent({ id: 'kai', role: 'analyst', name: 'Kai', room: 'B' });
M.hireAgent({ id: 'rosa', role: 'writer', name: 'Rosa', room: 'B' });

// --- questions resume a stopped order, never accept a result
put('orders', 'o1', { agentId: 'ada', title: 'Seats', request: 'x', mode: 'managed', stage: 'restate', status: 'waiting', waiting: 'restate', waitingSince: '2026-01-01T00:00:00Z', events: [] });
const q1 = T.raiseQuestion('ada', 'Six seats or eight?', { orderId: 'o1' });
const q2 = T.raiseQuestion('ada', 'Wood or white?', { orderId: 'o1' });
ok(T.raiseQuestion('ada', 'Six seats or eight?', { orderId: 'o1' }) === q1, 'duplicate question reuses the open one');
await C.answerQuestion(q1, 'Six', { via: 'voice' });
ok(state.orders.o1.status === 'waiting', 'order waits while a question is still open');
await C.answerQuestion(q2, 'Wood');
ok(state.orders.o1.status === 'waiting-manager' && /Six/.test(state.orders.o1.feedback) && /Wood/.test(state.orders.o1.feedback), 'order goes on with both answers as its note');
ok(state.questions[q1].via === 'voice' && state.questions[q1].status === 'answered', 'answer recorded with how it came');
put('orders', 'o2', { agentId: 'ada', title: 'Done thing', mode: 'managed', stage: 'approve', status: 'waiting', waiting: 'approve', events: [] });
const q3 = T.raiseQuestion('ada', 'Like it?', { orderId: 'o2' });
await C.answerQuestion(q3, 'Yes, accept it');
ok(state.orders.o2.status === 'waiting' && state.orders.o2.stage === 'approve' && !state.orders.o2.accepted, 'answering never accepts a result');
ok(await C.answerQuestion(q3, 'again') === false, 'an answered question cannot be answered twice');

// --- team goal + answers in instructions
C.setGoal('Ship the Commons', 'You');
let ch = orders.internals.charter(state.agents.ada);
ok(ch.includes('Team goal') && ch.includes('Ship the Commons'), 'goal in instructions');
ok(ch.includes('Six seats or eight?') && ch.includes('A: Six'), 'answers in instructions');

// --- here-mode restate questions stop the order
const oid = orders.createOrder('rosa', { title: 'Write labels', request: 'labels', mode: 'here' });
ai._setBackend({ kind: 'claude', limits: async () => ({}), ask: async ({ prompt }) => ({ text: prompt.includes('Restate the goal') ? JSON.stringify({ goal: 'Labels', assumptions: [], checks: ['short'], questions: ['English only?'] }) : '{}' }) });
await orders.runOrder(oid);
ok(state.orders[oid].status === 'waiting' && state.orders[oid].waiting === 'restate' && T.openQuestions('rosa').length === 1, 'restate questions stop the order and are raised');
ai._setBackend(fake);

// --- meetings
const mid = C.startMeeting({ title: 'Kickoff', attendees: ['ada', 'kai'], mode: 'here' });
let threw = false; try { C.startMeeting({ title: 'Two' }); } catch { threw = true; }
ok(threw, 'only one open meeting');
await C.meetingTurn(mid, 'Who takes what?', { via: 'voice' });
const msgs = state.meetings[mid].messages;
ok(msgs.some(x => x.who === 'you' && x.via === 'voice') && msgs.some(x => x.who === 'ada' && /seats/.test(x.text)), 'meeting lines from you and Ada');
ok(!msgs.some(x => x.who === 'zzz'), 'non-attendees cannot speak');
ok(T.openQuestions('kai').some(q => q.meetingId === mid), 'a meeting question reaches the board');
const mins = await C.closeMeeting(mid);
ok(state.meetings[mid].status === 'closed' && mins.actions.length === 2 && mins.actions[1].agent === 'kai', 'minutes with action items (names resolved)');
ok(state.knowledge[`k-min-${mid}-ada`]?.studied === true && state.knowledge[`k-min-${mid}-kai`] && !state.knowledge[`k-min-${mid}-rosa`], 'minutes filed to attendees only');
const before = list('orders').length;
const ao = C.actionToOrder(mid, 0);
ok(ao && list('orders').length === before + 1 && state.orders[ao].mode === 'here' && state.orders[ao].status === 'queued', 'action item becomes a queued work order only on press');
ok(C.actionToOrder(mid, 0) === null, 'an action item makes one order');

// --- break room: time together, huddles, agreements
C.addTogether('kai', 'ada', 12); C.addTogether('ada', 'kai', 9.5); C.flushTogether(true);
const pk = C.pairId('ada', 'kai');
ok(state.pairs[pk].minutes === 21.5 && C.readyPairs().some(p => p.id === pk), 'time together adds up and the pair is ready');
const r1 = await C.runHuddle(pk);
ok(r1.status === 'active' && state.pairs[pk].since === 0 && state.pairs[pk].huddles === 1, 'huddle writes an active agreement and resets the counter');
ch = orders.internals.charter(state.agents.kai);
ok(ch.includes('Working agreements') && ch.includes('draw counts in a table') && ch.includes('With Ada'), 'agreement goes into Kai\'s instructions');
ok(orders.internals.charter(state.agents.rosa).indexOf('Working agreements') < 0, 'not into Rosa\'s');
const screenP = prompts.filter(p => p.includes('[[huddle-screen]]')).at(-1);
ok(!screenP.includes('Recent work') && !screenP.includes('<agent id'), 'the screen sees only the agreement and limits');
screenPass = false; state.pairs[pk].since = 30;
const r2 = await C.runHuddle(pk);
ok(r2.status === 'rejected' && T.agreementsFor('kai').length === 1, 'a failed screen rejects the agreement');
C.setGrowthLimit(2); state.pairs[pk].since = 30; threw = false;
try { await C.runHuddle(pk); } catch (e) { threw = /limit/.test(e.message); }
ok(threw, 'daily limit stops a third huddle');
C.removeAgreement(r1.id);
ok(!orders.internals.charter(state.agents.kai).includes('Working agreements'), 'a removed agreement leaves the instructions');
ai._setBackend(ai._make.practiceBackend()); C.setGrowthLimit(5); state.pairs[pk].since = 30;
const r3 = await C.runHuddle(pk);
ok(r3.status === 'practice' && T.agreementsFor('kai').length === 0, 'practice huddles change nothing');
ai._setBackend(fake);

// --- manager commands
const log = M.applyCommands({ manager: 'Claude', commands: [
  { do: 'goal', text: 'Ship 0.3' },
  { do: 'meet', id: 'm-k', title: 'Kickoff', attendees: ['Ada', 'kai'] },
  { do: 'speak', agent: 'ada', text: 'Seats are mine.' },
  { do: 'speak', agent: 'kai', kind: 'question', text: 'Default huddle limit three?' },
  { do: 'speak', text: 'Thanks.' },
  { do: 'ask', agent: 'rosa', text: 'Voices on by default?' },
  { do: 'agree', agents: ['ada', 'rosa'], gives: { ada: 'x', rosa: 'y' }, text: 'no screen' },
  { do: 'agree', agents: ['ada', 'rosa'], gives: { ada: 'labels list', rosa: 'wording back' }, text: 'Handoff', screen: { pass: true, why: 'ok' } },
  { do: 'minutes', summary: 'Done', decisions: ['d'], actions: [{ agent: 'Kai', text: 'Measure' }] },
] });
ok(state.office.main.goal.text === 'Ship 0.3', 'goal command');
ok(state.meetings['m-k'].mode === 'managed' && state.meetings['m-k'].messages.some(x => x.who === 'claude' && x.text === 'Thanks.'), 'manager meeting lines');
ok(T.openQuestions('kai').some(q => q.text.includes('huddle limit')) && T.openQuestions('rosa').some(q => q.text.includes('Voices')), 'question commands');
ok(log.some(l => l.startsWith('error in agree')) && T.agreementsFor('rosa').length === 1, 'agreements need a passed screen');
ok(state.meetings['m-k'].status === 'closed' && state.meetings['m-k'].minutes.actions[0].agent === 'kai', 'minutes command');

// --- the routine
const base = { orders: [], objects: [], hour: 23, world: null };
const ada = { ...state.agents.ada, needs: { energy: 80 } };
ok(decide(ada, { ...base, meetingSeat: 'mt-seat-2', meetingId: 'm' }).objectId === 'mt-seat-2', 'a meeting brings an agent in after hours');
ok(decide({ ...ada, resting: true }, { ...base, meetingSeat: 'mt-seat-2' }).kind === 'home', 'a resting agent stays home');
ok(decide(ada, base).kind === 'home', 'after hours, home');
const day = { ...base, hour: 10 };
ok(decide({ ...ada, needs: { energy: 50 } }, { ...day, breakSpot: () => 'br-seat-1' }).objectId === 'br-seat-1', 'a tired agent takes its break in the break room');
const waitO = [{ id: 'w', agentId: 'ada', status: 'waiting', waiting: 'restate', stage: 'restate', mode: 'here' }];
ok(decide(ada, { ...day, orders: waitO, asking: true }).objectId === 'mt-board', 'an order stopped on questions waits at the board');
ok(decide(ada, { ...base, orders: waitO, asking: true }).kind === 'home', 'waiting on questions after hours: home');
ok(decide(ada, { ...day, toPin: 'q9' }).kind === 'pin', 'a new question gets pinned');
ok(decide(ada, { ...day, social: true, breakSpot: () => 'br-sofa-1' }).kind === 'social', 'drop-in to the break room');
ok(decide(ada, { ...base, social: true, breakSpot: () => 'br-sofa-1' }).kind === 'home', 'no drop-in after hours');
const appr = [{ id: 'w', agentId: 'ada', status: 'waiting', waiting: 'approve', stage: 'approve', mode: 'managed' }];
ok(decide({ ...ada, needs: { energy: 50 } }, { ...day, orders: appr, breakSpot: () => 'br-seat-3' }).objectId === 'br-seat-3', 'waiting for approval and tired: break room');

// readout
const rr = C.reworkReadout();
ok(rr.first && typeof rr.enough === 'boolean', 'readout runs');
console.log(fails ? `${fails} of ${n} FAILED` : `logic: all ${n} checks pass`);
process.exit(fails ? 1 : 0);
