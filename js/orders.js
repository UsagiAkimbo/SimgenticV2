// Simgentic 0.2 — the work order pipeline (Brief → Restate → Premise check →
// Build → Verify → Approve → Done). The objects in an agent's room decide which
// stages run and how deep they go. Orders run either "here" (this page asks
// Claude) or "managed" (an outside manager AI does the work and reports each
// stage into the shared store; the page only shows and asks for approvals).

import { CATALOG, ROLES, STAGES, TRUST } from './data.js';
import { state, put, patch, list, uid, nowIso, addFeed, knowledgeFor, docText } from './store.js';
import { ask, parseJson, getBackend } from './ai.js';
import { teamLines, raiseQuestion } from './team.js';
import { gateActions, platformInfo, platformStatus, FIRM_LIMITS } from './platforms.js';

export const RUN_ID = uid('tab');
const running = new Map();   // orderId -> AbortController
const hooks = { onStage: () => { }, onNotify: () => { } };
export const setHooks = h => Object.assign(hooks, h);

// ---- abilities from objects -----------------------------------------------
export function abilitiesOf(agent) {
  const out = { knowledge: false, research: false, premise: false, deep: false, review: false, kinds: new Set() };
  if (!agent) return out;
  for (const o of list('objects')) {
    if (o.room !== agent.room) continue;
    out.kinds.add(o.kind);
    const k = CATALOG[o.kind]?.key;
    if (k) out[k] = true;
  }
  return out;
}
export function stagesFor(agent) {
  const ab = abilitiesOf(agent);
  return STAGES.filter(s => s.id !== 'premise' || ab.premise).map(s => s.id);
}

// ---- creating and changing orders -------------------------------------------
export function createOrder(agentId, { title, request, checks = [], mode = 'here', by = 'You' }) {
  const id = uid('o');
  const o = {
    agentId, title: String(title || request || 'Work order').slice(0, 120), request: String(request || ''),
    checks: checks.filter(Boolean).map(String), mode, by, stage: 'brief', status: 'queued', progress: 0,
    reworks: 0, calls: 0, events: [{ t: nowIso(), stage: 'brief', note: `Work order from ${by}`, by }],
    createdAt: nowIso(),
  };
  put('orders', id, o);
  addFeed(`${by} gave ${state.agents[agentId]?.name || 'an agent'} a work order: ${o.title}`, { agentId, orderId: id, kind: 'order' });
  return id;
}

function ev(o, stage, note, by) {
  const events = [...(o.events || []), { t: nowIso(), stage, note: String(note).slice(0, 400), by }];
  return events.slice(-40);
}
async function step(id, fields, note, by = 'agent') {
  const o = state.orders[id]; if (!o) return null;
  const next = { ...o, ...fields };
  if (note) next.events = ev(o, fields.stage || o.stage, note, by === 'agent' ? (state.agents[o.agentId]?.name || 'Agent') : by);
  await put('orders', id, next);
  if (fields.stage && fields.stage !== o.stage) hooks.onStage(id, fields.stage);
  return next;
}

export function cancelOrder(id, by = 'You') {
  running.get(id)?.abort(); running.delete(id);
  return step(id, { status: 'cancelled', waiting: null }, `Cancelled by ${by}`, by);
}

/** Player answers a stop. kind: 'restate' | 'premise' | 'approve' */
export async function answer(id, kind, decision, note = '') {
  const o = state.orders[id]; if (!o) return;
  bumpNeed(o.agentId, 'teamwork', 12);
  if (decision === 'cancel') return cancelOrder(id);
  if (kind === 'approve' && o.type === 'onboard') {
    if (decision === 'accept') {
      const d = o.draft || {};
      if (o.status !== 'waiting') return;
      const ps = platformStatus(d.platform || 'claude');
      if (ps.status !== 'ready') { await step(id, {}, `Not hired yet: ${platformInfo(d.platform).name} isn't connected here (${ps.why})`, 'You'); throw new Error(`${platformInfo(d.platform).name} isn't connected here: ${ps.why}`); }
      let aid;
      const { hireAgent } = await import('./manager.js');   // late: manager.js imports this file
      try { aid = hireAgent({ role: d.role, name: d.name, room: d.room || undefined, charter: d.charter || '', by: 'You', platform: d.platform, starter: 'role' }); }
      catch (e) { await step(id, { status: 'waiting' }, `Couldn't hire yet: ${e.message}`, 'You'); throw e; }
      await step(id, { status: 'done', waiting: null, stage: 'done', accepted: true, progress: 1, agentId: aid, doneAt: nowIso() }, 'Accepted by You: hired', 'You');
      return aid;
    }
    return step(id, { status: 'cancelled', waiting: null }, decision === 'back' ? `Sent back: ${note || 'not this one'}` : 'Declined by You', 'You');
  }
  if (kind === 'approve' && o.type === 'action') {
    if (decision === 'accept') return step(id, { status: 'done', waiting: null, stage: 'done', accepted: true, progress: 1, doneAt: nowIso() }, 'Approved by You. Nothing was carried out by Simgentic: the step is yours to do.', 'You');
    return step(id, { status: 'cancelled', waiting: null }, 'Declined by You: nothing was done', 'You');
  }
  if (kind === 'approve') {
    if (decision === 'accept') {
      await step(id, { status: 'working', waiting: null, stage: 'done', accepted: true }, 'Accepted by You', 'You');
      if (o.mode === 'here') return finish(id);
      addFeed(`You accepted "${o.title}"`, { agentId: o.agentId, orderId: id, kind: 'approval' });
      return;
    }
    // send back with a note
    await step(id, { status: o.mode === 'here' ? 'working' : 'waiting-manager', waiting: null, stage: 'build', feedback: note }, `Sent back: ${note || 'needs another pass'}`, 'You');
    addFeed(`You sent "${o.title}" back: ${note || 'needs another pass'}`, { agentId: o.agentId, orderId: id, kind: 'approval' });
    if (o.mode === 'here') return runOrder(id, { from: 'build' });
    return;
  }
  if (kind === 'restate' || kind === 'premise') {
    const extra = note ? { feedback: note } : {};
    await step(id, { status: o.mode === 'here' ? 'working' : 'waiting-manager', waiting: null, ...extra }, `You said go ahead${note ? ': ' + note : ''}`, 'You');
    if (o.mode === 'here') return runOrder(id, { from: kind === 'restate' ? 'premise' : 'build' });
  }
}

export function bumpNeed(agentId, need, delta) {
  const a = state.agents[agentId]; if (!a) return;
  const needs = { energy: 80, memory: 80, practice: 60, teamwork: 70, ...(a.needs || {}) };
  needs[need] = Math.max(0, Math.min(100, (needs[need] ?? 70) + delta));
  patch('agents', agentId, { needs });
}

// ---- prompts ---------------------------------------------------------------
function charter(agent) {
  const r = ROLES[agent.role] || {};
  return [
    `You are ${agent.name}, a ${r.name || agent.role} agent in Simgentic, a life-sim office where AI agents do real work for one person.`,
    `Your job: ${agent.job || r.job}.`,
    `Firm limit: ${agent.limit || r.limit}. Anything that can't be undone (sending, paying, deleting, deploying, publishing) only gets drafted and waits for the person's approval.`,
    `Firm limits on every platform:\n- ${FIRM_LIMITS.join('\n- ')}`,
    agent.platform && agent.platform !== 'claude' ? `You run on ${platformInfo(agent.platform).name} and work in Simgentic, so these limits apply to you exactly as to everyone else. You have no tools: to propose a one-way step, describe it as a draft.` : '',
    agent.charter ? `Your charter from your manager:\n${agent.charter}` : '',
    agent.notes?.length ? `Notes about how the person likes things done:\n- ${agent.notes.join('\n- ')}` : '',
    schoolLine(agent),
    teamLines(agent),
  ].filter(Boolean).join('\n');
}
// Subject badges add a line to the charter ("passed Safety on Dec 30").
function schoolLine(agent) {
  const g = state.grades?.[agent.id]; if (!g?.subjects) return '';
  const fmt = t => { try { return new Date(t).toLocaleDateString('en-US', { month: 'short', day: 'numeric' }); } catch { return ''; } };
  const passed = Object.entries(g.subjects).filter(([, v]) => v?.passed).map(([k, v]) => `passed ${k[0].toUpperCase() + k.slice(1)} on ${fmt(v.passedAt)}`);
  if (!passed.length) return '';
  return `School record: ${passed.join('; ')}${g.diploma ? '. You hold a K-12 diploma' : ''}.`;
}
async function knowledgeBlock(agent, budget = 90000) {
  const docs = knowledgeFor(agent.id).filter(k => k.kind !== 'result').sort((a, b) => (b.priority || 0) - (a.priority || 0));
  let out = '', used = 0;
  for (const d of docs) {
    const body = await docText(d);
    const take = body.slice(0, Math.max(0, budget - used));
    if (!take) break;
    out += `\n<document title="${String(d.title || 'Untitled').replace(/"/g, "'")}">\n${take}${take.length < body.length ? '\n[...cut for length]' : ''}\n</document>\n`;
    used += take.length;
  }
  return out ? `You have these documents on your reference shelf. Use them as your working knowledge:\n${out}` : '';
}

// ---- the runner (mode "here") ------------------------------------------------
export function isRunningHere(id) { return running.has(id); }

// Other kinds of order (exam, study) register their own runner (see school.js).
export const runners = {};
export async function runOrder(id, opts = {}) {
  const o0 = state.orders[id];
  if (o0?.type && runners[o0.type]) return runners[o0.type](id, opts);
  const { from } = opts;
  let o = state.orders[id];
  if (!o || o.mode !== 'here' || running.has(id)) return;
  const agent = state.agents[o.agentId];
  if (!agent) return;
  const ctl = new AbortController(); running.set(id, ctl);
  const ab = abilitiesOf(agent);
  const rung = agent.trust || 1;
  const kind = (await getBackend()).kind;
  // The agent thinks on its own platform; the independent reviewer stays on Claude.
  const call = async (opts, label, { reviewer = false } = {}) => {
    const plat = reviewer ? null : (agent.platform || null);
    hooks.onNotify({ type: 'ai', agentId: agent.id, text: label, platform: plat });
    const r = await ask({ ...opts, platform: plat, signal: ctl.signal });
    o = state.orders[id];
    await patch('orders', id, { calls: (o.calls || 0) + 1, backend: plat && plat !== 'claude' ? plat : kind });
    if (r.proposedActions?.length) gateActions(agent.id, r.proposedActions, { orderId: id });
    return r;
  };
  const sys = charter(agent);
  const order = () => state.orders[id];
  const order0 = order();
  const reqBlock = `Work order: ${order0.title}\n\nRequest:\n${order0.request}${order0.feedback ? `\n\nThe person's latest note: ${order0.feedback}` : ''}`;
  const pick = s => !from || STAGES.findIndex(x => x.id === s) >= STAGES.findIndex(x => x.id === from);

  try {
    await step(id, { status: 'working', runner: RUN_ID, waiting: null });

    if (pick('brief')) {
      await step(id, { stage: 'brief', progress: 0.05 }, 'Reading the brief at the desk');
      await sleep(1800, ctl.signal);
    }

    if (pick('restate')) {
      await step(id, { stage: 'restate', progress: 0.15 }, 'Restating the goal and its assumptions');
      const r = await call({
        system: sys,
        prompt: `${reqBlock}\n\nRestate the goal before any work starts. Reply with JSON only, shaped {"restate": true, "goal": "one or two sentences", "assumptions": ["..."], "checks": ["3 to 5 pass-or-fail checks the finished work must meet"], "questions": ["at most 3 questions for the person, only ones whose answer would change the work; an empty list if none"]}.`,
      }, 'Restating the goal');
      const j = parseJson(r.text) || { goal: r.text.slice(0, 400), assumptions: [], checks: [] };
      const checks = [...new Set([...(order().checks || []), ...(j.checks || [])])].slice(0, 7);
      await step(id, { restate: { goal: j.goal, assumptions: j.assumptions || [] }, checks, progress: 0.22 }, `Goal: ${j.goal}`);
      // Questions stop the order at any trust level: the agent pins them on the
      // meeting room's board and the order goes on once they are all answered.
      const qs = (Array.isArray(j.questions) ? j.questions : []).map(q => String(typeof q === 'string' ? q : q?.text || '').trim()).filter(Boolean).slice(0, 3);
      if (qs.length) {
        for (const q of qs) raiseQuestion(agent.id, q, { orderId: id });
        await step(id, { status: 'waiting', waiting: 'restate', waitingSince: nowIso(), questions: qs.length }, `Asked you ${qs.length} question${qs.length > 1 ? 's' : ''}: they are on the board in the meeting room`);
        notifyWait(id, qs.length > 1 ? `${qs.length} questions for you` : 'A question for you');
        return;
      }
      if (rung < 2) {
        await step(id, { status: 'waiting', waiting: 'restate' }, 'Waiting for you to confirm the goal');
        notifyWait(id, 'Confirm the goal');
        return;
      }
    }

    if (pick('premise') && ab.premise) {
      await step(id, { stage: 'premise', progress: 0.3, status: 'working', waiting: null }, 'Looking for flaws at the planning board');
      const r = await call({
        system: sys,
        prompt: `${reqBlock}\n\nGoal as restated: ${order().restate?.goal || ''}\n\n${await knowledgeBlock(agent, 40000)}\n\nPremise check: before building, look for anything that would make this request flawed, impossible, unsafe or likely to waste effort (missing facts, wrong assumptions, conflicts with the documents). Reply with JSON only: {"verdict": "ok" or "revise", "issues": ["..."]}. Use "revise" only for a serious flaw the person must fix first.`,
      }, 'Premise check');
      const j = parseJson(r.text) || { verdict: 'ok', issues: [] };
      await step(id, { premise: j, progress: 0.38 }, j.verdict === 'revise' ? `Serious flaw: ${(j.issues || []).join('; ')}` : `No serious flaw${j.issues?.length ? ' (notes: ' + j.issues.join('; ') + ')' : ''}`);
      if (j.verdict === 'revise') {
        await step(id, { status: 'waiting', waiting: 'premise' }, 'Waiting for you: go ahead anyway, add a note, or cancel');
        notifyWait(id, 'Premise check found a flaw');
        return;
      }
    }

    // Build ↔ Verify loop (up to two reworks)
    // 0.4: another platform's work is graded only by a real Claude. In practice
    // mode there is no real reviewer, so that work counts as unreviewed and waits.
    const noRealReviewer = agent.platform && agent.platform !== 'claude' && kind === 'practice';
    let passed = false, unreviewed = !ab.review || noRealReviewer;
    for (;;) {
      o = order();
      await step(id, { stage: 'build', progress: 0.45 + 0.05 * (o.reworks || 0), status: 'working', waiting: null }, o.reworks ? `Rework ${o.reworks}: fixing failed checks` : (ab.deep ? 'Building at the workbench' : 'Drafting at the desk (no workbench: short draft)'));
      const failed = (o.review?.checks || []).filter(c => !c.pass);
      const r = await call({
        system: sys,
        tier: ab.deep ? 'complex' : 'default',
        research: ab.research,
        prompt: [
          reqBlock,
          o.restate?.goal ? `Goal: ${o.restate.goal}` : '',
          o.restate?.assumptions?.length ? `Assumptions: ${o.restate.assumptions.join('; ')}` : '',
          o.premise?.issues?.length ? `Premise notes: ${o.premise.issues.join('; ')}` : '',
          `Checks the work must pass:\n- ${(o.checks || []).join('\n- ')}`,
          ab.knowledge ? await knowledgeBlock(agent) : '',
          failed.length ? `Your last version failed these checks; fix them:\n- ${failed.map(c => `${c.name}: ${c.why}`).join('\n- ')}\n\nPrevious version:\n${(o.result?.text || '').slice(0, 20000)}` : '',
          ab.deep ? 'Do the full job: a complete, usable deliverable in Markdown (with code blocks where code is needed).' : 'You have no workbench, so give a short draft (at most 300 words) and say what a full version would add.',
          ab.research ? 'You may search the web; cite sources inline as links.' : 'You cannot browse; say where a fact would need checking.',
          'Draft anything that would be sent, paid, deleted or deployed; never claim it was done.',
        ].filter(Boolean).join('\n\n'),
        onText: t => { hooks.onNotify({ type: 'stream', agentId: agent.id, orderId: id, text: t }); },
      }, 'Building');
      await step(id, { result: { text: r.text, sources: r.sources || [], truncated: !!r.truncated }, progress: 0.7 }, `Built a ${Math.round(r.text.length / 6)}-word version`);

      if (!ab.review || noRealReviewer) { unreviewed = true; if (noRealReviewer) await step(id, {}, 'No Claude reviewer is connected, so this waits for you unreviewed'); break; }
      await step(id, { stage: 'verify', progress: 0.78 }, 'An independent reviewer is grading the work');
      const rv = await call({
        tier: 'complex',
        prompt: `You are an independent reviewer. You never saw how this work was made. Assume it is flawed until each check is shown to pass. Grade it against each check, pass or fail, with a one-sentence reason.\n\nRequest:\n${order().request}\n\nChecks:\n- ${(order().checks || []).join('\n- ')}\n\nWork to grade:\n<work>\n${(order().result?.text || '').slice(0, 60000)}\n</work>\n\nReply with JSON only: {"checks": [{"name": "...", "pass": true or false, "why": "..."}]}`,
      }, 'Independent review', { reviewer: true });
      const j = parseJson(rv.text) || { checks: [] };
      const allPass = j.checks.length > 0 && j.checks.every(c => c.pass);
      await step(id, { review: { checks: j.checks, at: nowIso() }, progress: 0.86 }, allPass ? `Passed all ${j.checks.length} checks` : `Failed ${j.checks.filter(c => !c.pass).length} of ${j.checks.length} checks`);
      if (allPass) { passed = true; hooks.onNotify({ type: 'pass', agentId: agent.id }); break; }
      hooks.onNotify({ type: 'fail', agentId: agent.id });
      if ((order().reworks || 0) >= 2) break;
      await patch('orders', id, { reworks: (order().reworks || 0) + 1 });
    }

    if (passed) bumpNeed(agent.id, 'practice', 30);
    const mustWait = rung < 2 || !passed || unreviewed;
    await step(id, { stage: 'approve', progress: 0.92 }, mustWait ? (passed ? 'At the counter: waiting for your approval' : unreviewed ? 'At the counter: unreviewed work waits for you' : 'Still failing after two reworks: your call') : 'Passed every check; reversible work can finish on its own at this trust level');
    if (mustWait) {
      await step(id, { status: 'waiting', waiting: 'approve' });
      notifyWait(id, 'Needs your approval');
      return;
    }
    await finish(id);
  } catch (e) {
    if (ctl.signal.aborted) return;
    const msg = e?.code === 'not_granted' ? 'Claude access was not allowed for this page' : e?.code === 'rate_limited' ? 'Claude is busy (rate limited); try again in a minute' : (e?.message || String(e));
    await step(id, { status: 'failed', error: msg }, `Stopped: ${msg}`);
    hooks.onNotify({ type: 'error', agentId: agent.id, text: msg });
  } finally {
    running.delete(id);
  }
}

async function finish(id) {
  const o = state.orders[id]; if (!o) return;
  await step(id, { stage: 'done', progress: 1, status: 'done', waiting: null, doneAt: nowIso() }, 'Filed in the cabinet');
  if (o.result?.text) {
    put('knowledge', uid('k'), { agentId: o.agentId, kind: 'result', title: `Result: ${o.title}`, text: o.result.text.slice(0, 120000), orderId: id, studied: false, createdAt: nowIso() });
    bumpNeed(o.agentId, 'memory', -12);
  }
  addFeed(`${state.agents[o.agentId]?.name || 'Agent'} finished "${o.title}"`, { agentId: o.agentId, orderId: id, kind: 'done' });
  hooks.onNotify({ type: 'done', agentId: o.agentId, orderId: id });
}

// Shared with school.js (exams and study sessions).
export const internals = { step, charter, knowledgeBlock, hooks, running, sleep: (ms, sig) => sleep(ms, sig) };

function notifyWait(id, text) {
  const o = state.orders[id];
  hooks.onNotify({ type: 'wait', agentId: o?.agentId, orderId: id, text });
}

/** Ask an agent how it's going (one short call). */
export async function statusUpdate(agent) {
  const open = list('orders').filter(o => o.agentId === agent.id && !['done', 'cancelled'].includes(o.status));
  const r = await ask({
    system: charter(agent),
    prompt: `Give the person a two-sentence status update in your own voice. Open work orders: ${open.map(o => `${o.title} (stage ${o.stage}, ${o.status})`).join('; ') || 'none'}. Objects in your room: ${[...abilitiesOf(agent).kinds].map(k => CATALOG[k]?.name || k).join(', ') || 'none'}.`,
    platform: agent.platform || null,
  });
  if (r.proposedActions?.length) gateActions(agent.id, r.proposedActions);
  return r.text;
}

/** Talk: a short chat turn with the agent. */
export async function talk(agent, history) {
  const ab = abilitiesOf(agent);
  const r = await ask({
    system: charter(agent) + (ab.knowledge ? '\n\n' + await knowledgeBlock(agent, 40000) : '') + '\n\nThis is a casual chat in the office. Keep replies short (under 120 words) unless asked for more.',
    messages: history.slice(-12),
    research: ab.research,
    platform: agent.platform || null,
  });
  if (r.proposedActions?.length) gateActions(agent.id, r.proposedActions);
  return r;
}

export const trustName = rung => (TRUST.find(t => t.rung === rung) || TRUST[0]).name;

function sleep(ms, signal) {
  return new Promise((res, rej) => {
    const t = setTimeout(res, ms);
    signal?.addEventListener('abort', () => { clearTimeout(t); rej(new Error('aborted')); }, { once: true });
  });
}
