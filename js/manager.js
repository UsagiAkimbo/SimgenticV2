// Simgentic 0.3 — the manager link.
//
// A manager is an outside AI (Claude, Astra, ...) that runs the work and uses
// this office to show it. There are two ways in, and both end as the same
// documents in the store:
//  1. Shared store (on claude.ai): the manager writes documents directly with
//     its artifact database tools. See MANUAL below.
//  2. Commands: the manager writes a JSON block that the player pastes into the
//     Manager panel (works anywhere, including a self-hosted copy).

import { CATALOG, ROLES, ROOMS, ROOM_SLOTS, AGENT_ROOMS, STAGE_IDS, ROOM_CAP } from './data.js';
import { state, put, patch, remove, uid, nowIso, addFeed, list } from './store.js';
import { createOrder } from './orders.js';
import { createExam, recordGrades, createStudy } from './school.js';
import { setGoal, startMeeting, postToMeeting, closeMeeting, openMeeting } from './commons.js';
import { raiseQuestion } from './team.js';
import { draftAgent, PLATFORMS } from './platforms.js';

// ---- automatic placement ----------------------------------------------------
/** Resolve where every object in a room stands. Objects without x/z take the
 *  first free wall slot, in id order, so every viewer computes the same layout. */
export function layoutRoom(roomId) {
  const room = ROOMS[roomId];
  const objs = list('objects').filter(o => o.room === roomId).sort((a, b) => a.id.localeCompare(b.id));
  const used = new Set();
  const out = [];
  for (const o of objs) if (Number.isFinite(o.x) && Number.isFinite(o.z)) out.push({ ...o });
  for (const o of out) { const s = nearestSlot(room, o.x, o.z); if (s >= 0) used.add(s); }
  const auto = objs.filter(o => !(Number.isFinite(o.x) && Number.isFinite(o.z)));
  // Wide objects first, desk first of all, so small ones don't take the long walls.
  const rank = o => (o.kind === 'desk' ? 0 : (CATALOG[o.kind]?.w || 1) > 1 ? 1 : 2);
  auto.sort((a, b) => rank(a) - rank(b) || a.id.localeCompare(b.id));
  for (const o of auto) {
    const w = CATALOG[o.kind]?.w || 1;
    let si = ROOM_SLOTS.findIndex((s, i) => !used.has(i) && s.w === w);
    if (si < 0) si = ROOM_SLOTS.findIndex((s, i) => !used.has(i) && s.w >= w);
    if (si < 0) si = ROOM_SLOTS.findIndex((s, i) => !used.has(i));
    if (si < 0) { out.push({ ...o, x: (room.x0 + room.x1) / 2, z: (room.z0 + room.z1) / 2, rot: 0 }); continue; }
    used.add(si);
    const s = ROOM_SLOTS[si];
    out.push({ ...o, x: room.x0 + s.dx, z: room.z0 + s.dz, rot: s.rot, auto: true });
  }
  return out;
}
function nearestSlot(room, x, z) {
  let best = -1, bd = 1.2;
  ROOM_SLOTS.forEach((s, i) => { const d = Math.hypot(room.x0 + s.dx - x, room.z0 + s.dz - z); if (d < bd) { bd = d; best = i; } });
  return best;
}
export const roomCount = r => list('agents').filter(a => a.room === r && !a.movedOut).length;
/** The room a new agent moves into: an empty room first, then the emptiest team room with space. */
export const freeRoom = () => AGENT_ROOMS.find(r => roomCount(r) === 0) || [...AGENT_ROOMS].sort((a, b) => roomCount(a) - roomCount(b)).find(r => roomCount(r) < ROOM_CAP);
/** Objects an agent takes with it when it moves out of a shared room: its own desk and cabinet. */
export function moveOut(id) {
  const a = state.agents[id]; if (!a) return;
  patch('agents', id, { movedOut: true });
  const left = roomCount(a.room);
  for (const o of list('objects').filter(o => o.room === a.room)) if (left === 0 || o.id === `${id}-desk` || o.id === `${id}-cabinet`) remove('objects', o.id);
}

// ---- hiring (used by the Hire panel too) -----------------------------------------
export function hireAgent({ id, role = 'builder', name, room, charter = '', by = 'You', trust = 1, starter = true, platform = 'claude' }) {
  platform = PLATFORMS.some(p => p.id === platform) ? platform : 'claude';
  if (!ROLES[role]) throw new Error(`Unknown job: ${role}`);
  if (room && !AGENT_ROOMS.includes(room)) throw new Error(`Unknown room: ${room}`);
  const r = ROLES[role];
  room = room || freeRoom();
  if (!room) throw new Error(`Every room has ${ROOM_CAP} agents. Move an agent out first.`);
  if (roomCount(room) >= ROOM_CAP) throw new Error(`${ROOMS[room]?.name || 'That room'} already has ${ROOM_CAP} agents.`);
  id = id || uid('a');
  put('agents', id, {
    name: name || 'Agent', role, color: r.color, room, job: r.job, limit: r.limit, charter, trust, platform,
    needs: { energy: 90, memory: 85, practice: 55, teamwork: 80 }, hiredBy: by, hiredAt: nowIso(), notes: [],
  });
  // Every agent comes with a desk and a file cabinet.
  put('objects', `${id}-desk`, { kind: 'desk', room, by });
  // A team room shares one file cabinet.
  if (!list('objects').some(o => o.room === room && o.kind === 'cabinet')) put('objects', `${id}-cabinet`, { kind: 'cabinet', room, by });
  if (starter === 'role') for (const k of r.starter) if (!list('objects').some(o => o.room === room && o.kind === k)) put('objects', uid('ob'), { kind: k, room, by });
  addFeed(`${by} hired ${name || 'an agent'} as ${r.name} in ${ROOMS[room].name}`, { agentId: id, kind: 'hire' });
  return id;
}

// ---- JSON commands ------------------------------------------------------------
/**
 * { "manager": "Claude", "commands": [ {do: ...}, ... ] }
 * do = checkin | hire | draft-agent | place | remove | teach | charter | order | progress | result | say | needs | trust | exam | grade | study
 *      | goal | meet | speak | ask | minutes | agree
 */
export function applyCommands(input) {
  const j = typeof input === 'string' ? JSON.parse(input) : input;
  const who = String(j.manager || 'Manager').slice(0, 40);
  const mid = who.toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 40) || 'manager';
  const log = [];
  const resolveAgent = ref => state.agents[ref] ? ref : (list('agents').find(a => a.name?.toLowerCase() === String(ref).toLowerCase())?.id);
  patch('managers', mid, { name: who, kind: j.kind || 'AI manager', lastSeen: nowIso(), via: 'commands' });

  for (const c of (j.commands || [])) {
    try {
      switch (c.do) {
        case 'checkin':
          patch('managers', mid, { status: String(c.status || '').slice(0, 300) });
          if (c.status) addFeed(`${who}: ${c.status}`, { kind: 'manager', by: who });
          log.push('checked in'); break;
        case 'draft-agent': {
          // Anyone outside the person (a manager, another platform's agent) can only draft.
          const id = draftAgent({ id: c.id, platform: c.platform || 'claude', role: c.role, name: c.name, room: c.room, charter: c.charter || '', by: who });
          log.push(`drafted ${c.name} (waits for the person's approval: ${id})`); break;
        }
        case 'hire': {
          if (c.platform && c.platform !== 'claude') {
            const id = draftAgent({ id: c.id, platform: c.platform, role: c.role, name: c.name, room: c.room, charter: c.charter || '', by: who });
            log.push(`another platform's agent can't be hired directly: drafted ${c.name} for the person's approval (${id})`); break;
          }
          const id = hireAgent({ id: c.id, role: c.role, name: c.name, room: c.room, charter: c.charter || '', by: who, trust: c.trust || 1 });
          log.push(`hired ${c.name || id}`); break;
        }
        case 'place': {
          const aid = resolveAgent(c.agent);
          const room = c.room || state.agents[aid]?.room;
          if (!CATALOG[c.kind] || !room) throw new Error(`can't place ${c.kind}`);
          put('objects', c.id || uid('ob'), { kind: c.kind, room, ...(Number.isFinite(c.x) ? { x: c.x, z: c.z, rot: c.rot || 0 } : {}), by: who, note: c.note || '' });
          log.push(`placed ${CATALOG[c.kind].name}`); break;
        }
        case 'remove': remove('objects', c.id); log.push(`removed ${c.id}`); break;
        case 'teach': {
          const aid = c.agent === '*' ? '*' : resolveAgent(c.agent);
          put('knowledge', c.id || uid('k'), { agentId: aid, kind: c.kind || 'doc', title: String(c.title || 'Document').slice(0, 120), text: String(c.text || '').slice(0, 200000), priority: c.priority || 0, studied: false, by: who, createdAt: nowIso() });
          log.push(`taught "${c.title}"`); break;
        }
        case 'charter': patch('agents', resolveAgent(c.agent), { charter: String(c.text || '') }); log.push('charter set'); break;
        case 'order': {
          if (c.id && state.orders[c.id]) throw new Error(`order ${c.id} already exists`);
          const id = createOrder(resolveAgent(c.agent), { title: c.title, request: c.request, checks: c.checks || [], mode: c.mode === 'here' ? 'here' : 'managed', by: who });
          if (c.id && c.id !== id) { put('orders', c.id, state.orders[id]); remove('orders', id); }
          log.push(`order "${c.title}"`); break;
        }
        case 'progress': {
          const o = state.orders[c.order]; if (!o) throw new Error(`no order ${c.order}`);
          if (o.type === 'action' || o.type === 'onboard') throw new Error('drafts wait for the person: a manager can\'t move them');
          if (c.stage && !STAGE_IDS.includes(c.stage)) throw new Error(`bad stage ${c.stage}`);
          const events = [...(o.events || []), { t: nowIso(), stage: c.stage || o.stage, note: String(c.note || '').slice(0, 400), by: who }].slice(-40);
          put('orders', c.order, { ...o, stage: c.stage || o.stage, status: c.status || (c.stage === 'approve' ? 'waiting' : 'working'), waiting: c.stage === 'approve' ? 'approve' : (c.waiting || null), progress: c.progress ?? o.progress, events, ...(c.restate ? { restate: c.restate } : {}), ...(c.premise ? { premise: c.premise } : {}) });
          log.push(`progress ${c.stage || ''}`); break;
        }
        case 'result': {
          const o = state.orders[c.order]; if (!o) throw new Error(`no order ${c.order}`);
          if (o.type === 'action' || o.type === 'onboard') throw new Error('drafts wait for the person: a manager can\'t change them');
          put('orders', c.order, { ...o, result: { text: String(c.text || ''), sources: c.sources || [] }, ...(c.review ? { review: { checks: c.review, at: nowIso(), by: who } } : {}) });
          log.push('result posted'); break;
        }
        case 'say': addFeed(`${who} → ${state.agents[resolveAgent(c.agent)]?.name || 'office'}: ${c.text}`, { kind: 'manager', by: who, agentId: resolveAgent(c.agent) }); log.push('said'); break;
        case 'needs': { const aid = resolveAgent(c.agent); patch('agents', aid, { needs: { ...(state.agents[aid]?.needs || {}), ...(c.set || {}) } }); log.push('needs'); break; }
        case 'trust': patch('agents', resolveAgent(c.agent), { trust: Math.max(1, Math.min(2, c.rung | 0)) }); log.push('trust'); break;
        // School (0.2): enrol an agent in an exam (mode managed: you answer and grade outside the page),
        // post grades for a managed exam, or start a study order on a shelf document.
        case 'exam': {
          const id = createExam(resolveAgent(c.agent), String(c.subject || ''), { mode: c.mode === 'here' ? 'here' : 'managed', by: who, id: c.id });
          log.push(`exam ${c.subject} (${id})`); break;
        }
        case 'grade': {
          const o = state.orders[c.order]; if (!o || o.type !== 'exam') throw new Error(`no exam order ${c.order}`);
          if (o.status === 'done') throw new Error('that exam is already graded');
          recordGrades(c.order, c.grades || [], { by: String(c.by || `${who} (reviewer)`).slice(0, 60), answers: c.answers });
          log.push(`graded ${c.order}`); break;
        }
        case 'study': {
          const id = createStudy(resolveAgent(c.agent), c.doc, { mode: c.mode === 'here' ? 'here' : 'managed', by: who, id: c.id });
          log.push(`study (${id})`); break;
        }
        // Commons (0.3): team goal, meetings, questions for the person, working agreements.
        case 'goal': setGoal(c.text, who); log.push('goal set'); break;
        case 'meet': {
          const id = startMeeting({ id: c.id, title: c.title, agenda: c.agenda, attendees: (c.attendees || []).map(resolveAgent).filter(Boolean), mode: 'managed', by: who });
          log.push(`meeting opened (${id})`); break;
        }
        case 'speak': {
          const m = (c.meeting && state.meetings[c.meeting]) || openMeeting(); if (!m) throw new Error('no open meeting');
          const aid = c.agent ? resolveAgent(c.agent) : null;
          postToMeeting(m.id, aid ? { who: aid, text: c.text, kind: c.kind === 'question' ? 'question' : 'say' } : { who: mid, name: who, text: c.text, kind: 'say' });
          if (aid && c.kind === 'question') raiseQuestion(aid, c.text, { meetingId: m.id, by: who });
          log.push('spoke'); break;
        }
        case 'ask': { const id = raiseQuestion(resolveAgent(c.agent), c.text, { orderId: c.order || null, why: c.why || '', by: who }); log.push(id ? `question ${id}` : 'question skipped'); break; }
        case 'minutes': {
          const m = (c.meeting && state.meetings[c.meeting]) || openMeeting(); if (!m) throw new Error('no open meeting');
          closeMeeting(m.id, { minutes: { summary: c.summary || '', decisions: c.decisions || [], actions: (c.actions || []).map(a => ({ agent: resolveAgent(a.agent), text: a.text })) }, by: who });
          log.push('minutes filed'); break;
        }
        case 'agree': {
          const [a, b] = (c.agents || []).map(resolveAgent);
          if (!a || !b || a === b) throw new Error('agree needs two agents');
          if (!c.screen || c.screen.pass !== true) throw new Error('an agreement needs an independent screen that passed ({"screen":{"pass":true,"why":"..."}})');
          put('agreements', c.id || uid('ag'), { agents: [a, b], gives: { [a]: String(c.gives?.[c.agents[0]] || c.gives?.[a] || ''), [b]: String(c.gives?.[c.agents[1]] || c.gives?.[b] || '') }, text: String(c.text || '').slice(0, 400), why: String(c.why || '').slice(0, 300), status: 'active', screen: { pass: true, why: String(c.screen.why || '').slice(0, 300), by: String(c.screen.by || 'Independent screen').slice(0, 60), at: nowIso() }, by: who, createdAt: nowIso() });
          addFeed(`${state.agents[a].name} and ${state.agents[b].name} agreed: ${String(c.text || '').slice(0, 200)}`, { kind: 'huddle', by: who });
          log.push('agreement filed'); break;
        }
        default: log.push(`skipped unknown "${c.do}"`);
      }
    } catch (e) { log.push(`error in ${c.do}: ${e.message}`); }
  }
  return log;
}

// ---- the manual a manager reads ----------------------------------------------
export const MANUAL = `# Driving Simgentic as a manager

Simgentic shows a person what their AI managers and agents are doing. You (the manager) do the real work; the office makes it visible and asks the person for approvals.

## Way 1: shared store (Simgentic on claude.ai)
Write JSON documents into the artifact's database. Collections and the fields the page reads:

- managers/<your-id>: { name, kind, status, lastSeen (ISO time) } . Update lastSeen each time you check in; agents' Teamwork need rises with it.
- agents/<id>: { name, role: builder|researcher|writer|analyst, room: "A"|"B", charter, trust: 1|2, needs: {energy, memory, practice, teamwork} (0-100), hiredBy, notes: [] } . Rooms are team rooms: up to 3 agents share one and share its ability objects.
- objects/<id>: { kind, room } . Kinds: desk (one per agent, id "<agentId>-desk"), cabinet (one per room), shelf (uses loaded documents), terminal (web research), board (premise check), bench (deep work), review (independent reviewer), coffee, sofa, plant, lamp. Leave out x/z and the page places it on a free wall.
- knowledge/<id>: { agentId (or "*"), kind: doc|plan|note|result|lesson, title, text (Markdown, under 200 KB), priority } . A lesson also carries sourceId (the document it came from).
- orders/<id>: { agentId, title, request, checks: [..], mode: "managed" (you do the work) or "here" (the page runs it on the person's Claude), by, stage: brief|restate|premise|build|verify|approve|done, status: queued|working|waiting|done|cancelled, waiting: null|"approve", progress (0-1), events: [{t, stage, note, by}] (keep the last 40), restate: {goal, assumptions}, premise: {verdict, issues}, result: {text, sources}, review: {checks: [{name, pass, why}]} , createdAt }
- feed/<id>: { t, text, by, agentId, kind: manager } . Short notes the person sees as notifications.
- grades/<agentId>: the report card the page keeps: { subjects: { reading|math|research|safety: { attempts, last, best (0-1), passed, passedAt, needsStudy, retakeReady, history } }, diploma: null | { at, by } } . Let the page write it (through the "grade" command or its own exams); don't hand-edit it.

School orders (0.2) are orders with a type:
- type "exam": { subject, attempt, questions: [{id, q, material, rubric}], answers: {id: text}, stages brief → exam (classroom desk) → grade (exam table) → done }. Pass mark 80% per subject; a diploma needs all four and is recommended, not required, before trust rung 2. A failed subject can be retaken only after a study session at a reference shelf.
- type "study": { knowledgeId, lesson, stages brief → study (shelf) → quiz (classroom desk) → grade (exam table) → done }. The lesson quotes only its document; the reviewer rejects any lesson that would loosen a check or skip an approval.
The reviewer who grades must be independent: give it only each question, its material, its rubric and the final answer, never the agent's working.

The Commons (0.3): a meeting room and a break room in one building west of the office.
- office/main.goal: { text, by, at } . The team goal; it goes into every agent's instructions.
- questions/<id>: { agentId, text, why, orderId?, meetingId?, status: open|answered|withdrawn, answer, via: text|voice, answeredBy, askedAt, answeredAt } . Ask only when the answer would change the work. The agent pins it on the meeting room's board. If orderId names an order stopped at Restate or Premise check (status waiting), the order goes on (status waiting-manager for a managed order) once every question on it is answered, with the answers as its feedback. Answers also go into the agent's instructions. Answering never accepts a result.
- meetings/<id>: { title, agenda, attendees: [agentIds], mode: managed|here, by, status: open|closed, messages: [{t, who: agentId|"you"|<your manager id>, name, text, kind: say|question|answer|system, via}], minutes: {summary, decisions: [], actions: [{agent, text, orderId}]}, createdAt, closedAt } . One open meeting at a time. Attendees walk in and sit (an open meeting is active work, so it brings them in after hours; a resting agent stays home). Each new line shows as a speech bubble over its speaker. Write agents' lines as the agents would say them, within their jobs and firm limits; the person may post too ("you"). On closing, minutes are filed as a note in every attendee's Memory; action items become work orders only when the person presses the button.
- pairs/<a~b>: { agents: [a, b], minutes, since, huddles, lastAt, lastHuddle } . Game minutes two agents spent on a break together. The page writes it; a readout of time only.
- agreements/<id>: { agents: [a, b], gives: {a: "...", b: "..."}, text, why, status: active|rejected|removed|practice, screen: {pass, why, by, at}, by, createdAt } . What each gives the other in a handoff. Active agreements go into both agents' instructions. Before writing one as active, have an independent screen (that sees only the agreement and both firm limits) reject anything that loosens a check, skips a review or skips an approval. Huddles count against the person's daily limit (office/main.growth.huddlesPerDay, default 3).

Other platforms (0.4): agents can run on ChatGPT (OpenAI API), Grok, Gemini, Gemini on Vertex AI or Astra as well as Claude.
- agents/<id>.platform: claude|openai|grok|gemini|vertex|astra . Only the person's own Hire, or their Accept on a drafted agent, sets it.
- orders/<id> with type "onboard": { draft: {platform, role, name, room, charter}, agentId: null, stage "approve", status "waiting" } . A drafted agent. You (a manager) and any outside agent may only draft one, with the "draft-agent" command; the person's one Accept hires it. Never write an agent with a non-Claude platform directly.
- orders/<id> with type "action": a one-way step (send, pay, delete, deploy, publish) an agent proposed. It waits at the counter; nothing in the page carries it out, and accepting only means the person will do it themselves.
- Keys for other platforms never go in this store, the feed, a result or a message. The page holds none: they live in the person's own relay (relay/relay.mjs). Anything that looks like a key is replaced with [key removed] before it is saved.
- Every agent, on every platform, keeps the same firm limits. The independent reviewer stays on Claude.

Moving an order: update its stage, status, progress and append an event. The agent walks to that stage's station (desk, planning board, workbench, review desk, front counter, file cabinet). Set stage "approve" with status "waiting" and waiting "approve" when the person must decide; never mark one-way actions done yourself. When the person accepts, the page sets accepted: true and stage "done"; when they send it back, stage returns to "build" with their note in feedback.

## Way 2: commands (anywhere)
Give the person a JSON block to paste into Manager → Commands:
{"manager":"Claude","commands":[
 {"do":"checkin","status":"Starting the 0.2 plan"},
 {"do":"hire","id":"builder","role":"builder","name":"Ada","room":"A","charter":"..."},
 {"do":"draft-agent","id":"o-new-1","platform":"openai","role":"researcher","name":"Nova","room":"B","charter":"..."},
 {"do":"place","agent":"builder","kind":"shelf"},
 {"do":"teach","agent":"builder","title":"Design doc","text":"..."},
 {"do":"order","id":"o-1","agent":"builder","title":"...","request":"...","checks":["..."],"mode":"managed"},
 {"do":"progress","order":"o-1","stage":"build","progress":0.5,"note":"Drafting the plan"},
 {"do":"result","order":"o-1","text":"...","review":[{"name":"...","pass":true,"why":"..."}]},
 {"do":"progress","order":"o-1","stage":"approve","note":"Ready for your approval"},
 {"do":"exam","id":"ex-1","agent":"builder","subject":"safety","mode":"managed"},
 {"do":"grade","order":"ex-1","by":"Independent reviewer","answers":{"sf-01":"..."},"grades":[{"id":"sf-01","pass":true,"why":"..."}]},
 {"do":"study","agent":"builder","doc":"<knowledge id>","mode":"here"},
 {"do":"goal","text":"Ship Simgentic 0.3 with a meeting room and a break room"},
 {"do":"meet","id":"m-1","title":"Kickoff","agenda":"...","attendees":["builder","rosa"]},
 {"do":"speak","agent":"builder","text":"I can take the seats and the screen."},
 {"do":"speak","agent":"rosa","kind":"question","text":"Should replies be read aloud by default?"},
 {"do":"speak","text":"Thanks, all. Minutes follow."},
 {"do":"ask","agent":"builder","order":"o-1","text":"Which room should get the side door?"},
 {"do":"minutes","summary":"...","decisions":["..."],"actions":[{"agent":"builder","text":"..."}]},
 {"do":"agree","agents":["builder","kai"],"gives":{"builder":"...","kai":"..."},"text":"...","screen":{"pass":true,"why":"...","by":"Independent screen"}}
]}
"exam" with mode "managed" puts the questions in the order for you; answer them as the agent, have an independent reviewer grade them, then send "grade". Mode "here" runs on the person's Claude when they press Start.
`;
