// Simgentic 0.4 — the platform picker and onboarding (Hire). Five short steps:
// platform → name and job → room → firm limits → summary. The person's press of
// "Approve and hire" on the summary is the one approval at the end. Managers and
// outside agents can't use this: they can only draft (platforms.draftAgent), and
// a draft waits at the counter. All DOM, no 3D: it adds no draw calls.

import { ROLES, ROOMS, AGENT_ROOMS, ROOM_CAP, CATALOG, FIRST_NAMES } from './data.js';
import { state } from './store.js';
import { PLATFORMS, FIRM_LIMITS, platformStatus, platformInfo, nameProblem, checkRelay, getRelay, onClaudeAi } from './platforms.js';
import { hireAgent, roomCount, freeRoom } from './manager.js';
import { h, ico, head, openPanel, closePanel, setMode, select, notify, tip } from './ui.js';
import { Sfx } from './audio.js';

const STEPS = ['Platform', 'Name and job', 'Room', 'Firm limits', 'Summary'];

/** The platform tiles. Ready ones can be picked; the rest say why not. */
export function platformTiles(picked, onPick) {
  return h('div', { class: 'plats', role: 'radiogroup', 'aria-label': 'Platform' }, PLATFORMS.map(p => {
    const s = platformStatus(p.id), ready = s.status === 'ready';
    return h('button', {
      class: 'plat' + (picked === p.id ? ' on' : '') + (ready ? '' : ' soon'), role: 'radio', 'aria-checked': String(picked === p.id), 'aria-disabled': String(!ready), 'data-platform': p.id,
      onclick: () => { if (!ready) { Sfx.play('error'); return; } onPick(p.id); },
    },
    h('span', { class: 'glyph', style: `background:${p.color}` }, p.glyph),
    h('span', { class: 'pt' }, h('b', {}, p.name), h('small', {}, p.by)),
    h('span', { class: 'pill' + (ready ? ' live' : ' local') }, ready ? 'Ready' : 'Coming soon'),
    h('small', { class: 'why' }, ready ? p.how : s.why));
  }));
}

export function openOnboarding(role = 'builder') {
  const st = { step: 0, platform: 'claude', role, name: FIRST_NAMES[Math.floor(Math.random() * FIRST_NAMES.length)], charter: '', room: freeRoom(), starter: true };
  // A relay check is not a billable call; it only asks which platforms have a key.
  if (getRelay() && !onClaudeAi()) checkRelay().then(() => { if (st.step === 0 && document.querySelector('#panel .onboard') && !document.getElementById('panel').hidden) render(); });

  const rooms = () => AGENT_ROOMS.filter(r => roomCount(r) < ROOM_CAP);
  const render = () => {
    const body = h('div', { class: 'pb onboard' });
    body.append(h('ol', { class: 'obsteps' }, STEPS.map((n, i) => h('li', { class: i === st.step ? 'cur' : i < st.step ? 'done' : '' }, n))));
    let next = true;
    if (st.step === 0) {
      body.append(h('p', { class: 'muted' }, 'Which platform should this agent think on? Only connected platforms can be picked.'), platformTiles(st.platform, id => { st.platform = id; Sfx.play('click'); render(); }));
    } else if (st.step === 1) {
      const name = h('input', { type: 'text', id: 'ob-name', value: st.name, maxlength: 24 });
      const why = h('small', { class: 'bad', id: 'ob-name-why' }, nameProblem(st.name));
      name.addEventListener('input', () => { st.name = name.value; why.textContent = nameProblem(st.name); });
      const job = h('select', { id: 'ob-role' }, Object.entries(ROLES).map(([k, r]) => h('option', { value: k, selected: k === st.role }, `${r.name}: ${r.job}`)));
      job.addEventListener('change', () => { st.role = job.value; });
      const charter = h('textarea', { id: 'ob-charter', placeholder: 'Optional: what this agent is for, in your words.' }); charter.value = st.charter;
      charter.addEventListener('input', () => { st.charter = charter.value; });
      body.append(h('label', { class: 'f' }, 'Name', name, why), h('label', { class: 'f' }, 'Job', job), h('label', { class: 'f' }, 'Charter', charter));
    } else if (st.step === 2) {
      const rs = rooms();
      if (!rs.length) { body.append(h('p', {}, `Every room has ${ROOM_CAP} agents. Move an agent out from its details first.`)); next = false; }
      else {
        if (!rs.includes(st.room)) st.room = rs[0];
        body.append(h('div', { class: 'plats', role: 'radiogroup', 'aria-label': 'Room' }, rs.map(r => h('button', { class: 'plat' + (st.room === r ? ' on' : ''), role: 'radio', 'aria-checked': String(st.room === r), onclick: () => { st.room = r; render(); } },
          h('span', { class: 'glyph', style: 'background:#1f6f9c' }, r), h('span', { class: 'pt' }, h('b', {}, ROOMS[r].name), h('small', {}, `${roomCount(r)} of ${ROOM_CAP} desks taken`))))));
        const starter = h('input', { type: 'checkbox', id: 'ob-starter', checked: st.starter }); starter.addEventListener('change', () => { st.starter = starter.checked; });
        body.append(h('label', { class: 'row', style: 'font-weight:700' }, starter, `Add the ${ROLES[st.role].name}'s starter objects the room doesn't have yet (${ROLES[st.role].starter.map(k => CATALOG[k].name).join(', ')})`));
      }
    } else if (st.step === 3) {
      body.append(h('p', {}, `These are the same for every agent on every platform, Claude included. Nobody can loosen them here.`),
        h('ul', { class: 'limits', id: 'ob-limits' }, [`${ROLES[st.role].limit}.`, ...FIRM_LIMITS].map(x => h('li', {}, x))),
        h('p', { class: 'muted' }, 'The independent reviewer that grades work stays on Claude, so no agent grades its own platform\'s work.'));
    } else {
      const p = platformInfo(st.platform);
      body.append(h('dl', { class: 'kv', id: 'ob-summary' },
        h('dt', {}, 'Platform'), h('dd', {}, `${p.name} (${p.by})`),
        h('dt', {}, 'Name'), h('dd', {}, st.name.trim()),
        h('dt', {}, 'Job'), h('dd', {}, ROLES[st.role].name),
        h('dt', {}, 'Room'), h('dd', {}, ROOMS[st.room]?.name || ''),
        h('dt', {}, 'Firm limits'), h('dd', {}, 'Drafts only; anything one-way waits for you'),
        h('dt', {}, 'Cost'), h('dd', {}, st.platform === 'claude' ? 'Each work order uses Claude calls from your funds counter, shown before it starts.' : `${p.name} bills your own account for each call. Simgentic shows the tokens the platform reports; the price is not reported here.`)),
      h('p', { class: 'muted' }, 'Pressing Approve and hire is your one approval: the agent moves in and its platform connection goes live.'));
    }
    const foot = h('footer', { class: 'pf' },
      h('button', { class: 'btn', onclick: () => { if (st.step) { st.step--; render(); } else closePanel(); } }, st.step ? 'Back' : 'Cancel'),
      st.step < STEPS.length - 1
        ? h('button', { class: 'btn go', disabled: !next, onclick: () => {
          if (st.step === 0 && platformStatus(st.platform).status !== 'ready') { tip('Pick a platform that is ready.'); return; }
          if (st.step === 1 && nameProblem(st.name)) { tip(nameProblem(st.name)); return; }
          st.step++; Sfx.play('page'); render();
        } }, 'Next')
        : h('button', { class: 'btn go', id: 'ob-hire', onclick: () => {
          try {
            if (platformStatus(st.platform).status !== 'ready') throw new Error(`${platformInfo(st.platform).name} isn't connected any more.`);
            const why = nameProblem(st.name); if (why) throw new Error(why);
            const id = hireAgent({ role: st.role, name: st.name.trim(), room: st.room, charter: st.charter.trim(), platform: st.platform, starter: st.starter ? 'role' : true });
            closePanel(); setMode('live'); Sfx.play('hire'); select(id, true);
            notify({ title: `${st.name.trim()} moved in`, text: st.platform === 'claude' ? 'Click them to give a work order.' : `Thinks on ${platformInfo(st.platform).name}, with the same firm limits as everyone.`, kind: 'good', sound: null });
          } catch (e) { tip(e.message); }
        } }, ico('hire', 18), 'Approve and hire'));
    openPanel(head(`Hire a ${ROLES[st.role].name}`, `Step ${st.step + 1} of ${STEPS.length}: ${STEPS[st.step]}`), body, foot);
  };
  render();
}
