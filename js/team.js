// Simgentic 0.3 — what the whole team shares, as lines for an agent's instructions:
// the team goal, the person's answers to this agent's questions, and the working
// agreements it made with teammates in the break room. These lines are the real
// effect of the Commons: every later work order and chat reads them.

import { state, list, put, uid, nowIso, addFeed } from './store.js';

export const teamGoal = () => String(state.office.main?.goal?.text || '').trim();
export const agreementsFor = agentId => list('agreements').filter(a => a.status === 'active' && Array.isArray(a.agents) && a.agents.includes(agentId))
  .sort((a, b) => (a.createdAt || '').localeCompare(b.createdAt || ''));
export const answersFor = (agentId, n = 4) => list('questions').filter(q => q.agentId === agentId && q.status === 'answered' && q.answer)
  .sort((a, b) => (b.answeredAt || '').localeCompare(a.answeredAt || '')).slice(0, n);
const nameOf = id => state.agents[id]?.name || id;
const clip = (s, n) => { s = String(s || '').replace(/\s+/g, ' ').trim(); return s.length > n ? s.slice(0, n - 1) + '…' : s; };

/** One agreement as the agent it belongs to reads it. */
export function agreementLine(a, agentId) {
  const other = (a.agents || []).find(x => x !== agentId) || '';
  const mine = a.gives?.[agentId], theirs = a.gives?.[other];
  return [`With ${nameOf(other)}:`, mine ? `you give ${clip(mine, 220)}.` : '', theirs ? `${nameOf(other)} gives ${clip(theirs, 220)}.` : '', a.text ? clip(a.text, 260) : ''].filter(Boolean).join(' ');
}

export function teamLines(agent) {
  if (!agent) return '';
  const out = [];
  const g = teamGoal(); if (g) out.push(`Team goal (everyone works toward this): ${clip(g, 400)}`);
  const ans = answersFor(agent.id);
  if (ans.length) out.push(`The person answered your recent questions:\n- ${ans.map(q => `Q: ${clip(q.text, 200)} A: ${clip(q.answer, 300)}`).join('\n- ')}`);
  const ags = agreementsFor(agent.id);
  if (ags.length) out.push(`Working agreements with teammates (keep them in every handoff; they never loosen a check or skip an approval):\n- ${ags.map(a => agreementLine(a, agent.id)).join('\n- ')}`);
  return out.join('\n');
}

/** An agent asks the person something whose answer would change its work. */
export function raiseQuestion(agentId, text, { orderId = null, meetingId = null, why = '', by } = {}) {
  text = String(text || '').trim(); if (!text || !state.agents[agentId]) return null;
  const dup = list('questions').find(q => q.agentId === agentId && q.status === 'open' && q.text === text.slice(0, 600));
  if (dup) return dup.id;
  const id = uid('q');
  put('questions', id, { agentId, text: text.slice(0, 600), why: String(why || '').slice(0, 300), orderId, meetingId, status: 'open', by: by || state.agents[agentId].name, askedAt: nowIso() });
  addFeed(`${state.agents[agentId].name} has a question for you: ${text.slice(0, 140)}`, { agentId, orderId, kind: 'question' });
  return id;
}
export const openQuestions = agentId => list('questions').filter(q => q.status === 'open' && (!agentId || q.agentId === agentId)).sort((a, b) => (a.askedAt || '').localeCompare(b.askedAt || ''));
