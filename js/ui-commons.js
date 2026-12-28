// Simgentic 0.3 — panels for the Commons: the meeting room (team goal, questions,
// meetings, minutes) and the break room (time together, huddles, agreements).
// All text from the store or Claude goes in through h() as text, never as HTML.

import { icon } from './icons.js';
import { ROLES, GROWTH, MEETING_SEATS } from './data.js';
import { state, list, agentsList } from './store.js';
import { h, ui, tip, notify, openPanel, closePanel, openPie, head, faceOf, ico, fmtTime, ago, openOrder, spendCall } from './ui.js';
import { setGoal, answerQuestion, withdrawQuestion, openMeeting, pastMeetings, startMeeting, meetingTurn, closeMeeting, actionToOrder, readyPairs, pairsList, runHuddle, isHuddling, growth, setGrowthLimit, activeAgreements, removeAgreement, agreementLine, reworkReadout } from './commons.js';
import { teamGoal, openQuestions } from './team.js';
import { voice, canListen, whyNoMic, listen, stopListening, canSpeak, speakLines, stopSpeaking } from './voice.js';
import { backendKind } from './ai.js';
import { Sfx } from './audio.js';

const nameOf = id => state.agents[id]?.name || id;
const fmtDay = iso => { try { return new Date(iso).toLocaleDateString([], { month: 'short', day: 'numeric' }); } catch { return ''; } };
const drafts = {};   // what was typed, kept across redraws

/** A text box that remembers what was typed across redraws. */
function box(id, attrs = {}) {
  const t = h('textarea', { id, ...attrs });
  t.value = drafts[id] || '';
  t.addEventListener('input', () => { drafts[id] = t.value; });
  return t;
}

/** A mic button that speaks into a text box. Typing always works too. */
export function micButton(field) {
  const b = h('button', { class: 'mic', type: 'button', title: 'Speak instead of typing', 'aria-label': 'Speak', html: icon('mic', 20) });
  const set = on => b.classList.toggle('on', on);
  b.addEventListener('click', () => {
    if (voice.listening) { stopListening(); set(false); return; }
    if (!canListen()) { tip(whyNoMic(), 6500); return; }
    let base = field.value.trim();
    const started = listen({
      onPartial: t => { field.value = (base ? base + ' ' : '') + t; },
      onFinal: t => { base = (base ? base + ' ' : '') + t.trim(); field.value = base; drafts[field.id] = base; field.dataset.via = 'voice'; },
      onState: (st, why) => { set(st === 'listening'); if (st !== 'listening' && voice.refused) tip(whyNoMic(), 6500); },
    });
    if (started) { set(true); Sfx.play('click'); } else tip(whyNoMic(), 6500);
  });
  return b;
}

// ---------------------------------------------------------------- questions
export function questionCard(q, { compact = false } = {}) {
  const a = state.agents[q.agentId] || { name: 'Agent', color: '#64748b' };
  const o = q.orderId && state.orders[q.orderId];
  const field = box('ans-' + q.id, { placeholder: 'Your answer', maxlength: 2000 });
  const send = async () => {
    const t = field.value.trim(); if (!t) { tip('Type or say an answer first'); return; }
    const via = field.dataset.via || 'text';
    delete drafts[field.id];
    const ok = await answerQuestion(q.id, t, { via });
    if (ok) { Sfx.play('success'); tip(o ? `Answered. ${a.name}'s work order goes on once every question on it is answered.` : `Answered. ${a.name} will use it in later work.`, 4500); }
  };
  field.addEventListener('keydown', e => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); send(); } });
  return h('div', { class: 'card qcard' },
    h('div', { class: 'who' }, faceOf(a), h('div', { style: 'flex:1' }, h('b', {}, a.name), h('div', { class: 'muted' }, `${ROLES[a.role]?.name || ''} · asked ${ago(q.askedAt)}${o && !compact ? ' · on "' + o.title + '"' : ''}`))),
    h('p', { style: 'font-size:16px;margin:2px 0' }, q.text),
    q.why ? h('p', { class: 'muted' }, q.why) : null,
    h('div', { class: 'ans' }, field, micButton(field), h('button', { class: 'btn go', onclick: send }, ico('send', 18), 'Answer')),
    h('div', { class: 'row' }, o && !compact ? h('button', { class: 'btn', onclick: () => openOrder(o.id) }, 'Open the work order') : null,
      h('button', { class: 'btn', onclick: () => { withdrawQuestion(q.id); tip('Set aside. It no longer waits for you.'); } }, 'Set aside')));
}

// ---------------------------------------------------------------- meeting room
export function openMeetingRoom() {
  const render = () => {
    const body = h('div', { class: 'pb' });
    const m = openMeeting();
    // Team goal
    const goal = teamGoal(), gby = state.office.main?.goal;
    const gField = h('input', { type: 'text', id: 'goal-input', maxlength: 400, placeholder: 'One line the whole team works toward' });
    gField.value = drafts['goal-input'] ?? goal; gField.addEventListener('input', () => { drafts['goal-input'] = gField.value; });
    body.append(h('h3', {}, 'Team goal'),
      h('div', { class: 'card' }, goal ? h('p', { style: 'font-size:16px;margin:0 0 6px' }, goal) : h('p', { class: 'muted' }, 'No team goal yet. It goes into every agent’s instructions.'),
        gby?.by ? h('div', { class: 'muted' }, `Set by ${gby.by}, ${ago(gby.at)}`) : null,
        h('div', { class: 'row', style: 'margin-top:6px;flex-wrap:nowrap' }, gField, h('button', { class: 'btn', onclick: () => { setGoal(gField.value, 'You'); delete drafts['goal-input']; Sfx.play('place'); tip('Team goal saved. Every agent works toward it now.'); } }, 'Save'))));
    // Questions
    const qs = openQuestions();
    body.append(h('h3', {}, `Questions for you (${qs.length})`));
    if (!qs.length) body.append(h('p', { class: 'muted' }, 'No open questions. Agents pin them on the board when an answer would change their work.'));
    for (const q of qs) body.append(questionCard(q));
    const answered = list('questions').filter(q => q.status === 'answered').sort((a, b) => (b.answeredAt || '').localeCompare(a.answeredAt || '')).slice(0, 4);
    if (answered.length) body.append(h('details', {}, h('summary', { class: 'muted' }, 'Recently answered'), ...answered.map(q => h('div', { class: 'card' }, h('b', {}, `${nameOf(q.agentId)}: `), q.text, h('div', { class: 'muted', style: 'margin-top:4px' }, `You${q.via === 'voice' ? ' (by voice)' : ''}: ${q.answer}`)))));
    // Meeting
    body.append(h('h3', {}, m ? `Meeting: ${m.title}` : 'Hold a meeting'));
    if (m) body.append(...meetingView(m));
    else body.append(...newMeetingForm());
    // Past meetings
    const past = pastMeetings().slice(0, 5);
    if (past.length) {
      body.append(h('h3', {}, 'Minutes'));
      for (const pm of past) {
        const n = pm.minutes || {};
        body.append(h('details', { class: 'card' }, h('summary', {}, h('b', {}, pm.title), h('span', { class: 'muted' }, ` · ${fmtDay(pm.closedAt)} · ${pm.attendees.map(nameOf).join(', ')}`)),
          n.summary ? h('p', {}, n.summary) : null,
          n.decisions?.length ? h('div', {}, h('b', {}, 'Decisions'), h('ul', {}, n.decisions.map(d => h('li', {}, d)))) : null,
          n.actions?.length ? h('div', {}, h('b', {}, 'Action items'), ...n.actions.map((a, i) => h('div', { class: 'row', style: 'justify-content:space-between' }, h('span', {}, `${a.agent ? nameOf(a.agent) + ': ' : ''}${a.text}`),
            a.orderId ? h('button', { class: 'btn', onclick: () => openOrder(a.orderId) }, 'Open its work order') : h('button', { class: 'btn', onclick: () => { const id = actionToOrder(pm.id, i); if (id) { Sfx.play('place'); openOrder(id); } } }, ico('order', 16), 'Make it a work order')))) : null,
          h('details', {}, h('summary', { class: 'muted' }, 'The conversation'), h('div', { class: 'chat', style: 'min-height:0' }, (pm.messages || []).filter(x => x.kind !== 'system').map(x => h('div', { class: 'msg ' + (x.who === 'you' ? 'me' : 'them') + (x.kind === 'question' ? ' q' : '') }, h('span', { class: 'by' }, `${x.who === 'you' ? 'You' : x.name || nameOf(x.who)}${x.kind === 'question' ? ' · question for you' : ''}`), x.text)))),
          h('p', { class: 'muted' }, `Filed to each attendee’s Memory${n.by ? ' · ' + n.by : ''}.`)));
      }
    }
    const foot = h('footer', { class: 'pf' }, h('button', { class: 'btn pri', onclick: closePanel }, 'Close'));
    openPanel(head('Meeting room', 'Talk with your agents, answer their questions, set the team goal', h('span', { class: 'face', style: 'background:#2f5d50', html: icon('meeting', 24) })), body, foot);
    const log = document.getElementById('mtg-log'); if (log) log.scrollTop = 1e6;
  };
  const redraw = () => {
    const ae = document.activeElement, id = ae?.id, pos = ae?.selectionStart;
    const keep = document.querySelector('.pb')?.scrollTop;
    render();
    const pb = document.querySelector('.pb'); if (pb && keep) pb.scrollTop = keep;
    if (id) { const el = document.getElementById(id); if (el) { el.focus({ preventScroll: true }); try { el.setSelectionRange(pos, pos); } catch { } } }
  };
  render();
  ui.onPanelChange = coll => { if (['meetings', 'questions', 'office', 'agents', '*'].includes(coll) && !voice.listening) redraw(); };
  ui.game?.focusCommons?.('meeting');
}

function newMeetingForm() {
  const ags = agentsList();
  if (!ags.length) return [h('p', { class: 'muted' }, 'Hire an agent first.')];
  const title = h('input', { type: 'text', id: 'mtg-title', maxlength: 100, placeholder: 'Topic, for example: Plan this week' });
  title.value = drafts['mtg-title'] || ''; title.addEventListener('input', () => { drafts['mtg-title'] = title.value; });
  const agenda = box('mtg-agenda', { placeholder: 'Optional: what you want out of it', style: 'min-height:60px' });
  const picks = ags.map(a => { const c = h('input', { type: 'checkbox', checked: !a.resting, 'data-id': a.id }); return h('label', { class: 'row', style: 'font-weight:700;gap:6px' }, c, faceOf(a), a.name, a.resting ? h('span', { class: 'muted' }, '(resting at home)') : null); });
  const kind = backendKind();
  return [
    h('div', { class: 'card' },
      h('label', { class: 'f' }, 'Topic', title), h('label', { class: 'f' }, 'Agenda', agenda),
      h('div', { class: 'f' }, h('b', {}, 'Who comes'), h('div', { class: 'faces', style: 'flex-direction:column;align-items:flex-start' }, picks)),
      h('p', { class: 'muted' }, `Attendees walk to the meeting room and take a seat (six seats). ${kind === 'claude' ? 'Each message you send is one call on your Claude, and closing writes the minutes in one more.' : kind === 'api' ? 'Each message you send is one call with your API key, and the minutes one more.' : 'No AI is connected, so replies are scripted practice lines.'} A meeting is active work, so it brings agents in after hours too; a resting agent stays home.`),
      h('div', { class: 'row' }, h('button', { class: 'btn go', onclick: () => {
        const ids = picks.map(l => l.querySelector('input')).filter(c => c.checked).map(c => c.dataset.id).slice(0, MEETING_SEATS.length);
        if (!ids.length) { tip('Pick at least one agent'); return; }
        try { startMeeting({ title: title.value.trim() || 'Team meeting', agenda: agenda.value.trim(), attendees: ids, mode: 'here', by: 'You' }); delete drafts['mtg-title']; delete drafts['mtg-agenda']; }
        catch (e) { tip(e.message); }
      } }, ico('meeting', 18), 'Start the meeting'))),
  ];
}

function meetingView(m) {
  const managed = m.mode !== 'here';
  const log = h('div', { class: 'chat', id: 'mtg-log', style: 'max-height:340px;overflow:auto;padding:4px' });
  for (const x of (m.messages || []).slice(-60)) {
    if (x.kind === 'system') { log.append(h('div', { class: 'msg sys' }, `${fmtTime(x.t)} · ${x.text}`)); continue; }
    const me = x.who === 'you';
    log.append(h('div', { class: 'msg ' + (me ? 'me' : 'them') + (x.kind === 'question' ? ' q' : '') },
      h('span', { class: 'by' }, `${me ? 'You' : x.name || nameOf(x.who)}${x.kind === 'question' ? ' · question for you' : ''}${x.via === 'voice' ? ' · by voice' : ''}`), x.text));
  }
  const field = box('mtg-input', { placeholder: managed ? `Write to the meeting. ${m.by || 'Your manager'} reads it on its next check-in.` : 'Say something to the team', maxlength: 2000, style: 'min-height:48px' });
  const busy = ui.mtgBusy === m.id;
  const send = async () => {
    const t = field.value.trim(); if (!t || ui.mtgBusy) return;
    const via = field.dataset.via || 'text'; delete drafts['mtg-input']; field.value = ''; delete field.dataset.via;
    ui.mtgBusy = m.id;
    try { if (!managed) spendCall(); await meetingTurn(m.id, t, { via }); }
    catch (e) { notify({ title: 'The team couldn’t answer', text: e?.message || String(e), kind: 'bad' }); }
    finally { ui.mtgBusy = null; ui.onPanelChange?.('meetings'); }
  };
  field.addEventListener('keydown', e => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); send(); } });
  const read = h('input', { type: 'checkbox', checked: !!ui.game?.settings.readAloud, disabled: !canSpeak() });
  read.addEventListener('change', () => { ui.game.settings.readAloud = read.checked; try { localStorage.setItem('simgentic.settings', JSON.stringify(ui.game.settings)); } catch { } if (!read.checked) stopSpeaking(); else tip(voice.output === 'tts' ? 'Replies will be read aloud in Claude voices.' : 'Replies will be read aloud by your browser.'); });
  const lastAgents = (m.messages || []).filter(x => state.agents[x.who]).slice(-3).map(x => ({ id: x.who, name: x.name || nameOf(x.who), text: x.text }));
  return [
    h('div', { class: 'row' }, h('div', { class: 'faces' }, m.attendees.filter(a => state.agents[a]).map(a => faceOf(state.agents[a]))), h('span', { class: 'muted' }, managed ? `Run by ${m.by || 'your manager'}` : 'Runs on your Claude')),
    log,
    h('div', { class: 'row', style: 'flex-wrap:nowrap;align-items:flex-end' }, field, micButton(field), h('button', { class: 'btn go', disabled: busy, onclick: send }, ico('send', 18), busy ? 'Waiting…' : 'Send')),
    h('div', { class: 'row', style: 'justify-content:space-between' },
      h('label', { class: 'row', style: 'font-weight:700;gap:6px', title: canSpeak() ? '' : 'Read-aloud is not offered here' }, read, ico('speaker', 18), 'Read replies aloud'),
      lastAgents.length && canSpeak() ? h('button', { class: 'btn', onclick: () => speakLines(lastAgents) }, ico('speaker', 16), 'Play the last replies') : null,
      h('button', { class: 'btn warn', disabled: busy, onclick: async () => {
        try { ui.mtgBusy = m.id; if (!managed) spendCall(); await closeMeeting(m.id, managed ? { minutes: { summary: `Closed by you. ${m.by || 'The manager'} can add the minutes.`, decisions: [], actions: [] }, by: 'You' } : { by: 'You' }); Sfx.play('stamp'); }
        catch (e) { notify({ title: 'Couldn’t write the minutes', text: e?.message || String(e), kind: 'bad' }); }
        finally { ui.mtgBusy = null; ui.onPanelChange?.('meetings'); }
      } }, managed ? 'End the meeting' : 'End and write minutes')),
    h('p', { class: 'muted' }, voice.input === 'none' ? whyNoMic() : 'Press the mic to speak; your words appear in the box, and you can edit them before sending.'),
  ];
}

// ---------------------------------------------------------------- break room
export function openBreakRoom() {
  const render = () => {
    const body = h('div', { class: 'pb' });
    const g = growth(), kind = backendKind();
    // who is on a break now
    const now = [...(ui.game?.chars || new Map())].filter(([, e]) => e.plan?.breakRoom).map(([id]) => id).filter(id => state.agents[id]);
    body.append(h('p', {}, 'Agents take their breaks here during office hours and chat with whoever else is on a break. Time together lets two agents huddle and agree what each needs from the other when work passes between them. Agreements go into both agents’ instructions for every later work order.'));
    body.append(h('h3', {}, 'On a break now'), now.length ? h('div', { class: 'faces' }, now.map(id => h('span', { class: 'row', style: 'gap:4px' }, faceOf(state.agents[id]), state.agents[id].name))) : h('p', { class: 'muted' }, 'Nobody right now. Breaks start when Energy drops under 60, while work waits for you, or now and then when Teamwork is low.'));
    // pairs
    const ready = new Set(readyPairs().map(p => p.id));
    const pairs = pairsList();
    body.append(h('h3', {}, 'Time together'));
    if (!pairs.length) body.append(h('p', { class: 'muted' }, `No time together yet. A pair is ready to huddle after ${GROWTH.readyMinutes} game minutes on a break at the same time.`));
    for (const p of pairs.slice(0, 10)) {
      const [a, b] = p.agents, can = ready.has(p.id) && g.left > 0 && !isHuddling(p.id);
      body.append(h('div', { class: 'card row', style: 'justify-content:space-between' },
        h('div', { class: 'row', style: 'gap:6px' }, faceOf(state.agents[a]), faceOf(state.agents[b]), h('div', {}, h('b', {}, `${nameOf(a)} and ${nameOf(b)}`), h('div', { class: 'muted' }, `${Math.round(p.minutes || 0)} min together${p.huddles ? ` · ${p.huddles} huddle${p.huddles > 1 ? 's' : ''}` : ''} · ${ready.has(p.id) ? 'ready to huddle' : `${Math.max(0, Math.ceil(GROWTH.readyMinutes - (p.since || 0)))} min to the next huddle`}`))),
        h('button', { class: 'btn' + (can ? ' go' : ''), disabled: !can, title: g.left <= 0 ? 'Today’s huddle limit is used up' : '', onclick: async e => {
          e.currentTarget.disabled = true; e.currentTarget.textContent = 'Huddling…';
          try { spendCall(); spendCall(); await runHuddle(p.id, { by: 'You' }); } catch (err) { notify({ title: 'Huddle stopped', text: err?.message || String(err), kind: 'bad' }); }
          ui.onPanelChange?.('agreements');
        } }, ico('handshake', 16), isHuddling(p.id) ? 'Huddling…' : `Huddle (${GROWTH.huddleCalls} calls)`)));
    }
    body.append(h('p', { class: 'muted' }, `Time together is a readout of minutes, nothing more. A huddle is ${GROWTH.huddleCalls} calls on ${kind === 'claude' ? 'your Claude' : kind === 'api' ? 'your API key' : 'nothing (practice mode: no agreement takes effect)'}: one to draft the agreement and one independent screen that rejects anything loosening a check, skipping a review or skipping your approval. Huddles only run when you press the button or a manager runs one.`));
    // agreements
    const act = activeAgreements();
    body.append(h('h3', {}, `Working agreements (${act.length})`));
    if (!act.length) body.append(h('p', { class: 'muted' }, 'None yet.'));
    for (const ag of act) {
      const [a, b] = ag.agents;
      body.append(h('div', { class: 'card agree' },
        h('div', { class: 'row', style: 'justify-content:space-between' }, h('b', {}, `${nameOf(a)} and ${nameOf(b)}`), h('span', { class: 'muted' }, `${fmtDay(ag.createdAt)} · by ${ag.by || 'a huddle'}`)),
        ag.text ? h('p', { style: 'margin:4px 0' }, ag.text) : null,
        h('ul', {}, ag.agents.map(id => ag.gives?.[id] ? h('li', {}, `${nameOf(id)} gives: ${ag.gives[id]}`) : null)),
        ag.screen?.why ? h('div', { class: 'muted' }, `Screen: ${ag.screen.why}`) : null,
        h('div', { class: 'row' }, h('button', { class: 'btn', onclick: () => { removeAgreement(ag.id); Sfx.play('pickup'); } }, ico('remove', 16), 'Remove'))));
    }
    const other = list('agreements').filter(x => x.status === 'rejected' || x.status === 'practice').sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || '')).slice(0, 3);
    if (other.length) body.append(h('details', {}, h('summary', { class: 'muted' }, 'Rejected or practice drafts'), ...other.map(x => h('div', { class: 'card' }, h('b', {}, `${x.agents.map(nameOf).join(' and ')} · ${x.status}`), h('p', {}, x.text || ''), x.screen?.why ? h('div', { class: 'muted' }, `Screen: ${x.screen.why}`) : null))));
    // readout
    const r = reworkReadout(), f = v => v == null ? '–' : v.toFixed(2);
    body.append(h('h3', {}, 'What changed'),
      h('div', { class: 'grid2' }, h('div', { class: 'card' }, h('b', { style: 'font-size:22px' }, f(r.before.avg)), h('div', { class: 'muted' }, `reworks per reviewed work order before the first agreement (${r.before.n} orders)`)),
        h('div', { class: 'card' }, h('b', { style: 'font-size:22px' }, f(r.since.avg)), h('div', { class: 'muted' }, `since (${r.since.n} orders)`))),
      h('p', { class: 'muted' }, r.first ? (r.enough ? 'Counts work orders run on your Claude with a review desk. Fewer reworks since can have other causes too.' : 'Too few reviewed work orders since the first agreement to tell (three or more on each side are needed).') : 'No agreement yet, so there is nothing to compare.'));
    // daily limit
    const lim = h('input', { type: 'number', id: 'growth-limit', min: 0, max: 20, value: String(g.limit), style: 'width:80px' });
    body.append(h('h3', {}, 'Daily growth limit'), h('div', { class: 'row' }, h('span', {}, `Huddles today: ${g.used} of`), lim, h('button', { class: 'btn', onclick: () => { setGrowthLimit(parseInt(lim.value, 10) || 0); Sfx.play('click'); tip('Limit saved'); } }, 'Save')));
    openPanel(head('Break room', 'Where agents rest, chat and agree how to hand work over', h('span', { class: 'face', style: 'background:#b45d7a', html: icon('breakroom', 24) })), body,
      h('footer', { class: 'pf' }, h('button', { class: 'btn pri', onclick: closePanel }, 'Close')));
  };
  render();
  ui.onPanelChange = coll => { if (['pairs', 'agreements', 'office', 'agents', 'orders', '*'].includes(coll) && !document.activeElement?.closest?.('#growth-limit')) { const k = document.querySelector('.pb')?.scrollTop; render(); const pb = document.querySelector('.pb'); if (pb && k) pb.scrollTop = k; } };
  ui.game?.focusCommons?.('break');
}

// ---------------------------------------------------------------- ring menu on the Commons
export function commonsPie(room, x, y, point) {
  const sel = ui.selected && state.agents[ui.selected];
  const opts = [];
  if (room === 'meeting') {
    const m = openMeeting(), n = openQuestions().length;
    opts.push({ label: 'Open the meeting room', icon: 'meeting', run: () => openMeetingRoom() });
    if (n) opts.push({ label: `Questions for you (${n})`, icon: 'question', run: () => openMeetingRoom() });
    opts.push({ label: m ? 'Join the meeting' : 'Hold a meeting', icon: 'talk', run: () => openMeetingRoom() });
  } else {
    opts.push({ label: 'Open the break room', icon: 'breakroom', run: () => openBreakRoom() });
    if (sel) opts.push({ label: `Send ${sel.name} on a break`, icon: 'coffee', run: () => { ui.game.sendBreak(sel.id); tip(`${sel.name} is heading to the break room`); } });
  }
  if (sel && point) opts.push({ label: `${sel.name}: go here`, icon: 'move', run: () => ui.game.walkHere?.(sel.id, point) });
  openPie(x, y, room === 'meeting' ? 'Meeting room' : 'Break room', opts);
}
