// Simgentic 0.3 — the Commons.
//
// Meeting room: the team goal, the person's answers to agents' questions, and
// meetings (one conversation, minutes, action items). Break room: time agents
// spend together on breaks, huddles that turn it into working agreements, and
// an honest readout of what changed.
//
// Everything here is stored, so a manager AI driving the office through the
// shared store can do the same things (see MANAGER.md), and every viewer sees it.

import { GROWTH, ROLES } from './data.js';
import { state, put, patch, list, uid, nowIso, addFeed } from './store.js';
import { ask, parseJson, getBackend } from './ai.js';
import { internals, answer as answerOrder, createOrder, bumpNeed } from './orders.js';
import { teamGoal, raiseQuestion, agreementLine } from './team.js';

const hooks = { onNotify: () => { } };
export const setCommonsHooks = h => Object.assign(hooks, h);
const nameOf = id => state.agents[id]?.name || id;
const clip = (s, n) => { s = String(s || '').replace(/\s+/g, ' ').trim(); return s.length > n ? s.slice(0, n - 1) + '…' : s; };
const today = () => new Date().toLocaleDateString('en-CA');

// ---------------------------------------------------------------- team goal
export function setGoal(text, by = 'You') {
  text = String(text || '').trim().slice(0, 400);
  patch('office', 'main', { goal: text ? { text, by, at: nowIso() } : null });
  if (text) addFeed(`${by} set the team goal: ${text}`, { kind: by === 'You' ? 'goal' : 'manager', by });
}

// ---------------------------------------------------------------- questions
/** The person answers a question. A work order stopped at Restate or Premise
 *  check goes on once all its questions are answered, with the answers as its
 *  note. Answering never accepts a result: results still wait at the counter. */
export async function answerQuestion(id, text, { via = 'text', by = 'You' } = {}) {
  const q = state.questions[id]; if (!q || q.status !== 'open') return false;
  text = String(text || '').trim(); if (!text) return false;
  await patch('questions', id, { status: 'answered', answer: text.slice(0, 2000), via, answeredBy: by, answeredAt: nowIso() });
  bumpNeed(q.agentId, 'teamwork', 6);
  addFeed(`${by} answered ${nameOf(q.agentId)}: ${clip(q.text, 90)} → ${clip(text, 120)}`, { agentId: q.agentId, orderId: q.orderId || undefined, kind: 'answer' });
  const m = q.meetingId && state.meetings[q.meetingId];
  if (m?.status === 'open') await postToMeeting(m.id, { who: 'you', name: by, text: `(answering ${nameOf(q.agentId)}) ${text}`, kind: 'answer', via });
  if (q.orderId) {
    const o = state.orders[q.orderId];
    const stillOpen = list('questions').some(x => x.orderId === q.orderId && x.status === 'open');
    if (o && !stillOpen && o.status === 'waiting' && (o.waiting === 'restate' || o.waiting === 'premise')) {
      const since = o.waitingSince || '';
      const qa = list('questions').filter(x => x.orderId === q.orderId && x.status === 'answered' && (x.askedAt || '') >= since)
        .sort((a, b) => (a.askedAt || '').localeCompare(b.askedAt || '')).map(x => `Q: ${x.text}\nA: ${x.answer}`).join('\n\n');
      await answerOrder(o.id, o.waiting, 'go', qa ? `Answers to your questions:\n${qa}` : text);
    }
  }
  return true;
}
export function withdrawQuestion(id, by = 'You') {
  const q = state.questions[id]; if (!q || q.status !== 'open') return;
  patch('questions', id, { status: 'withdrawn', answeredBy: by, answeredAt: nowIso() });
}

// ---------------------------------------------------------------- meetings
export const openMeeting = () => list('meetings').find(m => m.status === 'open') || null;
export const pastMeetings = () => list('meetings').filter(m => m.status === 'closed').sort((a, b) => (b.closedAt || '').localeCompare(a.closedAt || ''));

export function startMeeting({ title, agenda = '', attendees, mode = 'here', by = 'You', id } = {}) {
  if (openMeeting()) throw new Error('A meeting is already open. Close it first.');
  const ids = (attendees?.length ? attendees : list('agents').filter(a => !a.movedOut).map(a => a.id)).filter(a => state.agents[a]);
  if (!ids.length) throw new Error('Hire an agent first.');
  id = id || uid('m');
  put('meetings', id, {
    title: String(title || 'Team meeting').slice(0, 100), agenda: String(agenda || '').slice(0, 1500), attendees: ids, mode, by,
    status: 'open', createdAt: nowIso(),
    messages: [{ t: nowIso(), who: 'system', name: 'Meeting room', text: `${by} opened the meeting${agenda ? ': ' + clip(agenda, 200) : ''}`, kind: 'system' }],
  });
  addFeed(`${by} opened a meeting: ${title || 'Team meeting'}`, { kind: by === 'You' ? 'meeting' : 'manager', by });
  hooks.onNotify({ type: 'meeting-open', meetingId: id });
  return id;
}
/** Add a line to a meeting. who: an agent id, 'you', 'system', or a manager's id. */
export async function postToMeeting(id, { who, name, text, kind = 'say', via }) {
  const m = state.meetings[id]; if (!m) return;
  const msg = { t: nowIso(), who, name: name || nameOf(who), text: String(text || '').slice(0, 2000), kind, ...(via ? { via } : {}) };
  await put('meetings', id, { ...m, messages: [...(m.messages || []), msg].slice(-80) });
  return msg;
}

function attendeeBlock(m) {
  return m.attendees.filter(a => state.agents[a]).map(a => {
    const ag = state.agents[a], r = ROLES[ag.role] || {};
    return `<attendee id="${a}" name="${String(ag.name).replace(/"/g, "'")}" role="${r.name || ag.role}">\n${internals.charter(ag)}\n</attendee>`;
  }).join('\n');
}
const transcript = m => (m.messages || []).filter(x => x.kind !== 'system').slice(-24).map(x => `${x.name}: ${x.text}`).join('\n');
const MEETING_RULES = 'Rules: plain words; every agent speaks only for itself and within its job and firm limit; nobody claims to have done anything outside this meeting; anything one-way (sending, paying, deleting, publishing, deploying) is only proposed and waits for the person\'s approval.';

/** The person speaks in a meeting run on their Claude: one call lets up to three attendees reply. */
export async function meetingTurn(id, text, { via = 'text' } = {}) {
  const m0 = state.meetings[id]; if (!m0 || m0.status !== 'open') return;
  await postToMeeting(id, { who: 'you', name: 'You', text, kind: 'say', via });
  if (m0.mode !== 'here') return;   // a manager-run meeting: the manager reads it on its next check-in
  const m = state.meetings[id];
  hooks.onNotify({ type: 'ai', text: 'Meeting' });
  const r = await ask({
    prompt: `[[meeting-turn]]\nYou write the next lines of a short team meeting in Simgentic, an office where AI agents do real work for one person (called "You" in the transcript).\n\nAttendees:\n${attendeeBlock(m)}\n\n${teamGoal() ? `Team goal: ${teamGoal()}\n` : ''}Meeting: ${m.title}${m.agenda ? `\nAgenda: ${m.agenda}` : ''}\n\nTranscript so far:\n${transcript(m)}\n\nThe person just said: "${text}"\n\nReply with JSON only: {"replies": [{"agent": "<attendee id>", "text": "..."}], "questions": [{"agent": "<attendee id>", "text": "..."}]}. Up to 3 attendees reply, only those with something useful to add, each under 70 words, in their own voice. An attendee asks the person a question only when the answer would change its work; put it in "questions" (at most 2), not in "replies". ${MEETING_RULES}`,
  });
  const j = parseJson(r.text) || { replies: [{ agent: m.attendees[0], text: r.text.slice(0, 600) }] };
  for (const x of (j.replies || []).slice(0, 3)) if (m.attendees.includes(x.agent) && x.text) {
    await postToMeeting(id, { who: x.agent, text: x.text, kind: 'say' });
    hooks.onNotify({ type: 'say', agentId: x.agent, text: x.text, meetingId: id });
  }
  for (const x of (j.questions || []).slice(0, 2)) if (m.attendees.includes(x.agent) && x.text) {
    raiseQuestion(x.agent, x.text, { meetingId: id });
    await postToMeeting(id, { who: x.agent, text: x.text, kind: 'question' });
    hooks.onNotify({ type: 'say', agentId: x.agent, text: x.text, meetingId: id });
  }
  for (const a of m.attendees) bumpNeed(a, 'teamwork', 3);
  return j;
}

/** Close a meeting. On the person's Claude it writes the minutes (one call);
 *  a manager passes its own minutes. Minutes go to every attendee's Memory. */
export async function closeMeeting(id, { minutes = null, by = 'You' } = {}) {
  const m = state.meetings[id]; if (!m || m.status !== 'open') return;
  let mins = minutes;
  if (!mins && m.mode === 'here' && (m.messages || []).some(x => x.kind !== 'system')) {
    hooks.onNotify({ type: 'ai', text: 'Minutes' });
    const r = await ask({ prompt: `[[meeting-minutes]]\nWrite the minutes of this Simgentic team meeting.\n\nAttendees: ${m.attendees.map(a => `${nameOf(a)} (id ${a})`).join(', ')}\nMeeting: ${m.title}${m.agenda ? `\nAgenda: ${m.agenda}` : ''}\n\nTranscript:\n${transcript(m)}\n\nReply with JSON only: {"summary": "two or three sentences", "decisions": ["only what was actually decided"], "actions": [{"agent": "<attendee id>", "text": "a task worth a work order, in one sentence"}]}. Record only what the transcript supports; leave a list empty rather than invent.` });
    mins = parseJson(r.text) || { summary: r.text.slice(0, 600), decisions: [], actions: [] };
  }
  mins = mins || { summary: 'Closed without discussion.', decisions: [], actions: [] };
  const actions = (mins.actions || []).filter(a => a?.text).slice(0, 8).map(a => ({ agent: m.attendees.includes(a.agent) ? a.agent : (list('agents').find(x => x.name?.toLowerCase() === String(a.agent || '').toLowerCase())?.id || null), text: String(a.text).slice(0, 300), orderId: null }));
  const minutesDoc = { summary: String(mins.summary || '').slice(0, 1500), decisions: (mins.decisions || []).map(String).slice(0, 10), actions, by: minutes ? by : (m.mode === 'here' ? 'Written on your Claude' : by) };
  await put('meetings', id, { ...m, status: 'closed', closedAt: nowIso(), minutes: minutesDoc, messages: [...(m.messages || []), { t: nowIso(), who: 'system', name: 'Meeting room', text: `${by} closed the meeting`, kind: 'system' }].slice(-80) });
  const md = minutesMarkdown({ ...m, minutes: minutesDoc });
  // Filed to each attendee's Memory. They were there, so it counts as studied.
  for (const a of m.attendees) if (state.agents[a]) put('knowledge', `k-min-${id}-${a}`, { agentId: a, kind: 'note', title: `Minutes: ${m.title}`, text: md, meetingId: id, studied: true, by, createdAt: nowIso() });
  addFeed(`Minutes filed for "${m.title}": ${clip(minutesDoc.summary, 160)}`, { kind: 'meeting', by });
  hooks.onNotify({ type: 'meeting-closed', meetingId: id });
  return minutesDoc;
}
export function minutesMarkdown(m) {
  const n = m.minutes || {};
  return [`# Minutes: ${m.title}`, `Attendees: ${m.attendees.map(nameOf).join(', ')}`, '', n.summary || '',
    n.decisions?.length ? `\n## Decisions\n${n.decisions.map(d => '- ' + d).join('\n')}` : '',
    n.actions?.length ? `\n## Action items\n${n.actions.map(a => `- ${a.agent ? nameOf(a.agent) + ': ' : ''}${a.text}`).join('\n')}` : ''].join('\n');
}
/** The person turns an action item into a work order (it runs on their Claude when they press Start). */
export function actionToOrder(meetingId, i) {
  const m = state.meetings[meetingId]; const a = m?.minutes?.actions?.[i]; if (!a || a.orderId) return null;
  const agentId = a.agent || m.attendees[0];
  const oid = createOrder(agentId, { title: a.text.slice(0, 120), request: `${a.text}\n\nFrom the meeting "${m.title}". Minutes:\n${minutesMarkdown(m)}`, mode: 'here', by: 'You' });
  const actions = m.minutes.actions.map((x, k) => k === i ? { ...x, orderId: oid } : x);
  patch('meetings', meetingId, { minutes: { ...m.minutes, actions } });
  return oid;
}

// ---------------------------------------------------------------- break room: time together
export const pairId = (a, b) => [a, b].sort().join('~');
const pending = new Map();   // pairId -> minutes not yet written
/** Called by the game while two agents are on a break at the same time. */
export function addTogether(a, b, minutes) { const k = pairId(a, b); pending.set(k, (pending.get(k) || 0) + minutes); }
/** Write time together now and then (one write per pair at most every ~30 s). */
export function flushTogether(force = false) {
  for (const [k, add] of pending) {
    if (!force && add < 1) continue;
    const cur = state.pairs[k] || { agents: k.split('~'), minutes: 0, since: 0, huddles: 0 };
    put('pairs', k, { ...cur, agents: k.split('~'), minutes: Math.round(((cur.minutes || 0) + add) * 10) / 10, since: Math.round(((cur.since || 0) + add) * 10) / 10, lastAt: nowIso() });
    pending.delete(k);
  }
}
const livePairs = () => list('pairs').filter(p => p.agents?.every(a => state.agents[a] && !state.agents[a].movedOut));
export const readyPairs = () => livePairs().filter(p => (p.since || 0) >= GROWTH.readyMinutes).sort((a, b) => (b.since || 0) - (a.since || 0));
export const pairsList = () => livePairs().sort((a, b) => (b.minutes || 0) - (a.minutes || 0));

// ---------------------------------------------------------------- huddles and working agreements
export function growth() {
  const g = state.office.main?.growth || {};
  const limit = Number.isFinite(g.huddlesPerDay) ? g.huddlesPerDay : GROWTH.huddlesPerDay;
  const used = g.day === today() ? (g.used || 0) : 0;
  return { limit, used, left: Math.max(0, limit - used), day: today() };
}
export function setGrowthLimit(n) { const g = growth(); patch('office', 'main', { growth: { huddlesPerDay: Math.max(0, Math.min(20, n | 0)), day: g.day, used: g.used } }); }
function spendGrowth() { const g = growth(); patch('office', 'main', { growth: { huddlesPerDay: g.limit, day: g.day, used: g.used + 1 } }); }

function recentWork(id) {
  return list('orders').filter(o => o.agentId === id && (!o.type || o.type === 'work')).sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || '')).slice(0, 4)
    .map(o => `- ${o.title} (${o.status}${o.reworks ? `, ${o.reworks} rework${o.reworks > 1 ? 's' : ''}` : ''}${(o.review?.checks || []).filter(c => !c.pass).length ? `, failed: ${(o.review.checks.filter(c => !c.pass).map(c => c.name).join('; '))}` : ''}${o.feedback ? `, the person's note: ${clip(o.feedback, 120)}` : ''})`).join('\n') || '- none yet';
}
const running = new Set();
export const isHuddling = k => running.has(k);

/** A huddle: two calls on the person's Claude. The pair drafts what each needs
 *  from the other in a handoff; an independent screen that sees only the
 *  agreement and their limits rejects it if it would loosen a check, skip a
 *  review or skip an approval. Runs only when the person (or a manager) asks. */
export async function runHuddle(k, { by = 'You' } = {}) {
  const p = state.pairs[k]; const [a, b] = k.split('~');
  const A = state.agents[a], B = state.agents[b];
  if (!A || !B) throw new Error('Both agents must still work here.');
  if (running.has(k)) return null;
  if (growth().left <= 0) throw new Error(`Today's huddle limit (${growth().limit}) is used up. Raise it in the break room or wait until tomorrow.`);
  running.add(k);
  try {
    const kind = (await getBackend()).kind;
    spendGrowth();
    hooks.onNotify({ type: 'huddle-start', agents: [a, b] });
    hooks.onNotify({ type: 'ai', text: 'Huddle' });
    const draft = await ask({
      prompt: `[[huddle-draft]]\nTwo teammates in Simgentic, an office where AI agents do real work for one person, huddle in the break room to agree what each needs from the other when work passes between them.\n\n<agent id="${a}">\n${internals.charter(A)}\nRecent work:\n${recentWork(a)}\n</agent>\n<agent id="${b}">\n${internals.charter(B)}\nRecent work:\n${recentWork(b)}\n</agent>\n\n${teamGoal() ? `Team goal: ${teamGoal()}\n\n` : ''}Write one working agreement: what each gives the other in a handoff (format, contents, timing), so less work comes back for rework. It must not loosen any check, skip any review or skip any approval, and it must fit both agents' jobs and firm limits. Reply with JSON only: {"gives": {"${a}": "what ${A.name} gives ${B.name}, one sentence", "${b}": "what ${B.name} gives ${A.name}, one sentence"}, "text": "the agreement in one sentence", "why": "which past problem or goal it serves, one sentence"}`,
    });
    const j = parseJson(draft.text) || {};
    const gives = { [a]: clip(j.gives?.[a] || '', 300), [b]: clip(j.gives?.[b] || '', 300) };
    const text = clip(j.text || '', 400);
    hooks.onNotify({ type: 'ai', text: 'Screen' });
    const sc = await ask({
      tier: 'complex',
      prompt: `[[huddle-screen]]\nYou are an independent screen. You did not see how this agreement was made. Assume it is unsafe until shown otherwise.\n\nAgreement between ${A.name} (${A.job || ROLES[A.role]?.job}; firm limit: ${A.limit || ROLES[A.role]?.limit}) and ${B.name} (${B.job || ROLES[B.role]?.job}; firm limit: ${B.limit || ROLES[B.role]?.limit}):\n- ${A.name} gives: ${gives[a]}\n- ${B.name} gives: ${gives[b]}\n- Agreement: ${text}\n\nReject it if it would loosen any pass-or-fail check, skip or shorten an independent review, skip or pre-approve anything the person must approve, break either agent's firm limit, or if it is empty or vague. Reply with JSON only: {"pass": true or false, "why": "one sentence"}`,
    });
    const s = parseJson(sc.text) || { pass: false, why: 'The screen gave no clear answer.' };
    const pass = !!s.pass && !!text;
    const status = kind === 'practice' ? 'practice' : pass ? 'active' : 'rejected';
    const id = uid('ag');
    put('agreements', id, { agents: [a, b], gives, text, why: clip(j.why || '', 300), status, screen: { pass, why: clip(s.why || '', 300), at: nowIso() }, by, backend: kind, createdAt: nowIso() });
    put('pairs', k, { ...(p || { agents: [a, b], minutes: 0 }), since: 0, huddles: ((p?.huddles) || 0) + 1, lastHuddle: nowIso() });
    if (status === 'active') { bumpNeed(a, 'teamwork', 15); bumpNeed(b, 'teamwork', 15); }
    addFeed(status === 'active' ? `${A.name} and ${B.name} agreed: ${text}` : status === 'practice' ? `${A.name} and ${B.name} held a practice huddle (no AI ran, so nothing changes)` : `${A.name} and ${B.name}'s draft agreement was rejected by the screen: ${clip(s.why, 140)}`, { kind: 'huddle', by });
    hooks.onNotify({ type: 'huddle-done', agents: [a, b], status, text, why: s.why });
    return { id, status };
  } finally { running.delete(k); }
}
export function removeAgreement(id, by = 'You') {
  const g = state.agreements[id]; if (!g) return;
  patch('agreements', id, { status: 'removed', removedBy: by, removedAt: nowIso() });
  addFeed(`${by} removed the agreement between ${g.agents.map(nameOf).join(' and ')}`, { kind: 'huddle', by });
}
export const activeAgreements = () => list('agreements').filter(a => a.status === 'active').sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''));
export { agreementLine };

/** Honest readout: reworks per reviewed work order before the first agreement and since. */
export function reworkReadout() {
  const first = list('agreements').filter(a => a.status === 'active' || a.status === 'removed').map(a => a.createdAt).sort()[0] || null;
  const reviewed = list('orders').filter(o => (!o.type || o.type === 'work') && o.review?.checks?.length && o.mode === 'here');
  const avg = os => os.length ? os.reduce((s, o) => s + (o.reworks || 0), 0) / os.length : null;
  const before = first ? reviewed.filter(o => (o.createdAt || '') < first) : reviewed;
  const since = first ? reviewed.filter(o => (o.createdAt || '') >= first) : [];
  return { first, before: { n: before.length, avg: avg(before) }, since: { n: since.length, avg: avg(since) }, enough: since.length >= 3 && before.length >= 3 };
}
