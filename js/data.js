// Simgentic 0.1 — static game data: rooms, catalog, roles, stages, needs.
// Everything here is plain data so a manager AI (or a person) can read it.

export const VERSION = '0.5.0';

// ---- Lot layout (metres, y up). The office sits in the middle of a 44 x 44 lot.
export const BUILDING = { x0: -9, x1: 9, z0: -7, z1: 7 };
export const ROOMS = {
  A: { id: 'A', name: 'Room A', x0: -9, x1: 0, z0: -7, z1: 0, door: { x: -4.5, z: 0 } },
  B: { id: 'B', name: 'Room B', x0: 0, x1: 9, z0: -7, z1: 0, door: { x: 4.5, z: 0 } },
  lobby: { id: 'lobby', name: 'Lobby', x0: -9, x1: 9, z0: 0, z1: 7, door: { x: 0, z: 7 } },
};
export const AGENT_ROOMS = ['A', 'B'];
// Agent rooms are team rooms: up to three agents share one, each with its own
// desk; the ability objects in the room serve everyone in it.
export const ROOM_CAP = 3;
// Office hours (game clock). Outside them agents go home to rest, also while a
// job waits for approval; only work that is actively running keeps them late.
export const WORK_DAY = { start: 8, end: 18, breakBelow: 60 };

// Wall-side slots inside an agent room where objects go when no x/z is given.
// Coordinates are object centres; rot in quarter turns (0 faces +z, into the room).
export const ROOM_SLOTS = [
  { dx: 1.8, dz: 0.75, rot: 0, w: 2 },  // back wall left
  { dx: 4.5, dz: 0.75, rot: 0, w: 2 },  // back wall middle
  { dx: 7.2, dz: 0.75, rot: 0, w: 2 },  // back wall right
  { dx: 0.65, dz: 3.0, rot: 3, w: 2 },  // left wall (faces +x, into the room)
  { dx: 8.35, dz: 3.0, rot: 1, w: 2 },  // right wall (faces -x)
  { dx: 0.65, dz: 5.4, rot: 3, w: 1 },  // left wall, near the door wall
  { dx: 8.35, dz: 5.4, rot: 1, w: 1 },  // right wall, near the door wall
  { dx: 4.5, dz: 3.4, rot: 0, w: 2 },   // centre island
];

// ---- The school (0.2). North of the pond, against the east fence. One building,
// two rooms: a classroom (south, door to the outside) and an exam hall (north,
// door from the classroom). The office lobby gets a side door facing it.
export const SCHOOL = {
  name: 'Simgentic School',
  x0: 11.5, x1: 21, z0: -14, z1: -1,
  door: { x: 14, z: -1, w: 2.2 },
  rooms: {
    classroom: { id: 'classroom', name: 'Classroom', x0: 11.5, x1: 21, z0: -7.5, z1: -1, door: { x: 14, z: -1 } },
    exam: { id: 'exam', name: 'Exam hall', x0: 11.5, x1: 21, z0: -14, z1: -7.5, door: { x: 13.2, z: -7.5, w: 1.8 } },
  },
  sideDoor: { x: 9, z: 2.5, w: 1.8 },   // in the office lobby's east wall
};
// School furniture is fixed (never stored). rot = quarter turns, as for objects:
// 0 = the front (where an agent stands) faces +z, 1 = faces -x, 3 = faces +x.
// decor: left out at low quality. station: what step 2 (exams) will use it for.
// Positions are tuned so each standing spot falls on a free 0.5 m path cell.
export const SCHOOL_FIXTURES = [
  { id: 'sc-board', kind: 'chalkboard', x: 20.35, z: -4.25, rot: 1, room: 'classroom' },
  { id: 'sc-desk-1', kind: 'schooldesk', x: 15.475, z: -3.0, rot: 1, room: 'classroom', station: 'exam-answer' },
  { id: 'sc-desk-2', kind: 'schooldesk', x: 15.475, z: -5.5, rot: 1, room: 'classroom', station: 'exam-answer' },
  { id: 'sc-desk-3', kind: 'schooldesk', x: 17.975, z: -3.0, rot: 1, room: 'classroom', station: 'exam-answer' },
  { id: 'sc-desk-4', kind: 'schooldesk', x: 17.975, z: -5.5, rot: 1, room: 'classroom', station: 'exam-answer' },
  { id: 'sc-exam-1', kind: 'examtable', x: 17.0, z: -9.225, rot: 0, room: 'exam', station: 'exam-grade' },
  { id: 'sc-exam-2', kind: 'examtable', x: 17.0, z: -12.225, rot: 0, room: 'exam', station: 'exam-grade' },
  { id: 'sc-shelf', kind: 'shelf', x: 12.05, z: -4.4, rot: 3, room: 'classroom', station: 'study' },
  { id: 'sc-globe', kind: 'globe', x: 20.5, z: -1.75, rot: 1, room: 'classroom', decor: true },
  { id: 'sc-plant-1', kind: 'plant', x: 20.5, z: -6.9, rot: 0, room: 'classroom', decor: true },
  { id: 'sc-plant-2', kind: 'plant', x: 12.0, z: -1.5, rot: 0, room: 'classroom', decor: true },
  { id: 'sc-honor', kind: 'honorboard', x: 20.45, z: -11.25, rot: 1, room: 'exam', decor: true },
  { id: 'sc-diploma', kind: 'diploma', x: 12.1, z: -10.8, rot: 3, room: 'exam', decor: true },
  { id: 'sc-plant-3', kind: 'plant', x: 12.0, z: -13.5, rot: 0, room: 'exam', decor: true },
  { id: 'sc-plant-4', kind: 'plant', x: 20.5, z: -13.5, rot: 0, room: 'exam', decor: true },
];

// ---- The Commons (0.3). West of the office, mirroring the school: a meeting
// room (south, front door) and a break room (north, door from the meeting room).
// The office lobby gets a west side door facing it.
export const COMMONS = {
  name: 'Commons',
  x0: -21, x1: -11.5, z0: -14, z1: -1,
  door: { x: -14, z: -1, w: 2.2 },
  rooms: {
    meeting: { id: 'meeting', name: 'Meeting room', x0: -21, x1: -11.5, z0: -7.5, z1: -1, door: { x: -14, z: -1 } },
    break: { id: 'break', name: 'Break room', x0: -21, x1: -11.5, z0: -14, z1: -7.5, door: { x: -13.2, z: -7.5, w: 1.8 } },
  },
  sideDoor: { x: -9, z: 2.5, w: 1.8 },   // in the office lobby's west wall
};
// Commons furniture (fixed, never stored). rot as for objects: 0 = the front
// faces +z, 1 = faces -x, 2 = faces -z, 3 = faces +x. A chair's front is the way
// its sitter faces. "spot" is a standing or sitting place with no furniture.
export const COMMONS_FIXTURES = [
  // meeting room
  { id: 'mt-table', kind: 'conftable', x: -16.5, z: -4.4, rot: 0, room: 'meeting' },
  { id: 'mt-seat-1', kind: 'mchair', x: -17.7, z: -5.45, rot: 0, room: 'meeting', seat: true },
  { id: 'mt-seat-2', kind: 'mchair', x: -16.5, z: -5.45, rot: 0, room: 'meeting', seat: true },
  { id: 'mt-seat-3', kind: 'mchair', x: -15.3, z: -5.45, rot: 0, room: 'meeting', seat: true },
  { id: 'mt-seat-4', kind: 'mchair', x: -17.7, z: -3.35, rot: 2, room: 'meeting', seat: true },
  { id: 'mt-seat-5', kind: 'mchair', x: -16.5, z: -3.35, rot: 2, room: 'meeting', seat: true },
  { id: 'mt-seat-6', kind: 'mchair', x: -15.3, z: -3.35, rot: 2, room: 'meeting', seat: true },
  { id: 'mt-screen', kind: 'callscreen', x: -20.55, z: -4.4, rot: 3, room: 'meeting' },
  { id: 'mt-board', kind: 'qboard', x: -17.2, z: -7.15, rot: 0, room: 'meeting' },
  { id: 'mt-plant-1', kind: 'plant', x: -20.5, z: -1.5, rot: 0, room: 'meeting', decor: true },
  { id: 'mt-plant-2', kind: 'plant', x: -12.0, z: -6.9, rot: 0, room: 'meeting', decor: true },
  { id: 'mt-credenza', kind: 'credenza', x: -12.05, z: -4.0, rot: 1, room: 'meeting', decor: true },
  // break room
  { id: 'br-fridge', kind: 'fridge', x: -20.45, z: -8.3, rot: 3, room: 'break' },
  { id: 'br-counter', kind: 'kitchenette', x: -20.45, z: -10.6, rot: 3, room: 'break' },
  { id: 'br-coffee', kind: 'spot', x: -19.6, z: -10.1, rot: 1, room: 'break', pose: 'drink' },
  { id: 'br-table-1', kind: 'cafetable', x: -17.4, z: -10.3, rot: 0, room: 'break' },
  { id: 'br-seat-1', kind: 'stool', x: -18.15, z: -10.3, rot: 3, room: 'break', seat: true },
  { id: 'br-seat-2', kind: 'stool', x: -16.65, z: -10.3, rot: 1, room: 'break', seat: true },
  { id: 'br-table-2', kind: 'cafetable', x: -14.4, z: -10.3, rot: 0, room: 'break' },
  { id: 'br-seat-3', kind: 'stool', x: -15.15, z: -10.3, rot: 3, room: 'break', seat: true },
  { id: 'br-seat-4', kind: 'stool', x: -13.65, z: -10.3, rot: 1, room: 'break', seat: true },
  { id: 'br-sofa', kind: 'sofa', x: -18.4, z: -13.4, rot: 0, room: 'break' },
  { id: 'br-sofa-1', kind: 'spot', x: -18.9, z: -13.3, rot: 0, room: 'break', pose: 'sit' },
  { id: 'br-sofa-2', kind: 'spot', x: -17.9, z: -13.3, rot: 0, room: 'break', pose: 'sit' },
  { id: 'br-puzzle', kind: 'puzzletable', x: -15.2, z: -13.2, rot: 0, room: 'break' },
  { id: 'br-puzzle-1', kind: 'spot', x: -15.2, z: -12.35, rot: 2, room: 'break', pose: 'think' },
  { id: 'br-cooler', kind: 'cooler', x: -12.05, z: -12.4, rot: 1, room: 'break' },
  { id: 'br-plant-1', kind: 'plant', x: -12.0, z: -8.1, rot: 0, room: 'break', decor: true },
  { id: 'br-plant-2', kind: 'plant', x: -13.4, z: -13.5, rot: 0, room: 'break', decor: true },
  { id: 'br-lamp', kind: 'lamp', x: -12.0, z: -13.5, rot: 0, room: 'break', decor: true },
];
export const MEETING_SEATS = ['mt-seat-1', 'mt-seat-2', 'mt-seat-3', 'mt-seat-4', 'mt-seat-5', 'mt-seat-6'];
// Break spots in the order they fill: tables first so pairs sit together.
export const BREAK_SPOTS = ['br-seat-1', 'br-seat-2', 'br-seat-3', 'br-seat-4', 'br-sofa-1', 'br-sofa-2', 'br-puzzle-1', 'br-cooler', 'br-coffee'];
// Growth (0.3): huddles a day, and minutes on a break together before a pair is ready to huddle.
export const GROWTH = { huddlesPerDay: 3, readyMinutes: 20, huddleCalls: 2 };

// ---- Catalog. "ability" is what the object really changes in the agent's work.
export const CATALOG = {
  desk:     { name: 'Work desk',         w: 2, d: 1, icon: 'brief',    ability: 'Reads briefs and restates the goal', station: ['brief', 'restate'], starter: true, group: 'Work' },
  cabinet:  { name: 'File cabinet',      w: 1, d: 1, icon: 'cabinet',  ability: 'Files finished work so you can reread and copy it', station: ['done'], starter: true, group: 'Work' },
  shelf:    { name: 'Reference shelf',   w: 2, d: 1, icon: 'shelf',    ability: 'Uses the documents you load as working knowledge', key: 'knowledge', group: 'Abilities' },
  terminal: { name: 'Research terminal', w: 1, d: 1, icon: 'terminal', ability: 'Searches the web and cites sources while building', key: 'research', group: 'Abilities' },
  board:    { name: 'Planning board',    w: 2, d: 1, icon: 'board',    ability: 'Adds a premise check that looks for flaws before work starts', key: 'premise', station: ['premise'], group: 'Abilities' },
  bench:    { name: 'Build workbench',   w: 2, d: 1, icon: 'bench',    ability: 'Deep work: full deliverables, plans and code, not short drafts', key: 'deep', station: ['build'], group: 'Abilities' },
  review:   { name: 'Review desk',       w: 2, d: 1, icon: 'review',   ability: 'An independent reviewer grades the work against pass-or-fail checks', key: 'review', station: ['verify'], group: 'Abilities' },
  coffee:   { name: 'Coffee machine',    w: 1, d: 1, icon: 'coffee',   ability: 'Restores Energy faster', group: 'Comfort', lobbyOk: true },
  sofa:     { name: 'Sofa',              w: 2, d: 1, icon: 'sofa',     ability: 'A place to rest; restores Energy', group: 'Comfort', lobbyOk: true },
  plant:    { name: 'Potted plant',      w: 1, d: 1, icon: 'plant',    ability: 'Scenery', group: 'Decor', lobbyOk: true },
  lamp:     { name: 'Floor lamp',        w: 1, d: 1, icon: 'lamp',     ability: 'Scenery; glows at night', group: 'Decor', lobbyOk: true },
  // Earned, not bought: the school places one in the agent's room for a K-12 diploma.
  diploma:  { name: 'Framed diploma',    w: 1, d: 1, icon: 'diploma',  ability: 'Proof this agent passed all four K-12 exams. Promotion to rung 2 is suggested once it has one.', group: 'Earned', earned: true },
};
export const ABILITY_KINDS = ['shelf', 'terminal', 'board', 'bench', 'review'];

// Fixed lobby furniture (part of the lot, never stored).
export const FIXTURES = [
  { id: 'fx-counter', kind: 'counter', x: 0, z: 2.2, rot: 0 },
  { id: 'fx-coffee', kind: 'coffee', x: -7.6, z: 5.8, rot: 3 },
  { id: 'fx-sofa', kind: 'sofa', x: 6.8, z: 5.6, rot: 1 },
  { id: 'fx-plant1', kind: 'plant', x: -8.3, z: 0.8, rot: 0 },
  { id: 'fx-plant2', kind: 'plant', x: 8.3, z: 0.8, rot: 0 },
  { id: 'fx-plant3', kind: 'plant', x: -1.6, z: 6.3, rot: 0 },
  { id: 'fx-plant4', kind: 'plant', x: 1.6, z: 6.3, rot: 0 },
  { id: 'fx-lamp1', kind: 'lamp', x: 8.3, z: 4.0, rot: 0 },
];

// ---- Roles a player (or manager) can hire. Colors are each agent's signature.
export const ROLES = {
  builder:    { name: 'Builder',     color: '#3b82f6', job: 'Plans and builds software and systems', limit: 'Never deploys, deletes or spends without your approval', starter: ['shelf', 'board', 'bench'] },
  researcher: { name: 'Researcher',  color: '#10b981', job: 'Finds, reads and summarizes sources', limit: 'Cites sources; never presents a guess as a fact', starter: ['shelf', 'terminal'] },
  writer:     { name: 'Writer',      color: '#ec4899', job: 'Drafts posts, emails, docs and scripts', limit: 'Never sends anything; drafts wait for you', starter: ['shelf', 'board'] },
  analyst:    { name: 'Analyst',     color: '#f59e0b', job: 'Works through numbers, tables and decisions', limit: 'Shows its working; flags weak data', starter: ['shelf', 'review'] },
};

// ---- Work order stages (from the design doc) and the station each uses.
export const STAGES = [
  { id: 'brief',   name: 'Brief',         label: 'Reading the brief',   icon: 'brief',   station: 'desk' },
  { id: 'restate', name: 'Restate',       label: 'Restating the goal',  icon: 'restate', station: 'desk', stop: true },
  { id: 'premise', name: 'Premise check', label: 'Checking for flaws',  icon: 'premise', station: 'board' },
  { id: 'build',   name: 'Build',         label: 'Building',            icon: 'bench',   station: 'bench' },
  { id: 'verify',  name: 'Verify',        label: 'Under review',        icon: 'verify',  station: 'review' },
  { id: 'approve', name: 'Approve',       label: 'Needs your approval', icon: 'approve', station: 'counter', stop: true },
  { id: 'done',    name: 'Done',          label: 'Filed',               icon: 'done',    station: 'cabinet' },
  // School (0.2): exams and study sessions use these instead of the work stages.
  { id: 'exam',    name: 'Exam',          label: 'Taking an exam',      icon: 'exam',    station: 'school-desk' },
  { id: 'study',   name: 'Study',         label: 'Writing lessons',     icon: 'study',   station: 'shelf' },
  { id: 'quiz',    name: 'Quiz',          label: 'Taking a quiz',       icon: 'exam',    station: 'school-desk' },
  { id: 'grade',   name: 'Grading',       label: 'Grading',             icon: 'verify',  station: 'exam-table' },
];
// Which stages each kind of order goes through, in order.
export const ORDER_FLOWS = {
  work: ['brief', 'restate', 'premise', 'build', 'verify', 'approve', 'done'],
  exam: ['brief', 'exam', 'grade', 'done'],
  study: ['brief', 'study', 'quiz', 'grade', 'done'],
};
export const flowOf = o => ORDER_FLOWS[o?.type] || ORDER_FLOWS.work;
export const STAGE_IDS = STAGES.map(s => s.id);
export const stageOf = id => STAGES.find(s => s.id === id) || STAGES[0];

export const NEEDS = [
  { id: 'energy',   name: 'Energy',   icon: 'energy',   about: 'Falls with hours awake. Restored on a break (break room, coffee, sofa) and fully at home.' },
  { id: 'memory',   name: 'Memory',   icon: 'memory',   about: 'Falls when documents and results pile up unstudied. Restored by studying at the reference shelf.' },
  { id: 'practice', name: 'Practice', icon: 'practice', about: 'Falls with time since the last passed review. Restored when work passes its checks.' },
  { id: 'teamwork', name: 'Teamwork', icon: 'teamwork', about: 'Falls with time since its manager or you last checked in. Rises in meetings and while chatting with teammates in the break room.' },
];
export const MOODS = [
  { min: 70, name: 'Inspired', color: '#22c55e' },
  { min: 45, name: 'Fine', color: '#84cc16' },
  { min: 25, name: 'Tired', color: '#f59e0b' },
  { min: 0, name: 'Out of sync', color: '#ef4444' },
];
export function moodOf(needs) {
  const vals = NEEDS.map(n => needs?.[n.id] ?? 70);
  const low = Math.min(...vals);
  const lowNeed = NEEDS[vals.indexOf(low)];
  let m = MOODS.find(m => low >= m.min) || MOODS[MOODS.length - 1];
  if (m.name === 'Tired' && lowNeed.id === 'practice') m = { ...m, name: 'Rusty' };
  return { ...m, low, lowNeed };
}

export const TRUST = [
  { rung: 1, name: 'Shadow', about: 'Nothing is final until you accept it' },
  { rung: 2, name: 'Skill + check', about: 'Finishes reversible work that passes every check' },
];

export const FIRST_NAMES = ['Ada', 'Niko', 'Rosa', 'Theo', 'Ines', 'Kai', 'Mara', 'Omar', 'Lena', 'Juno', 'Ravi', 'Zoe', 'Pia', 'Tomas', 'Wren', 'Esme'];

// Collections a manager writes to (see the Manager panel and MANAGER.md).
export const COLLECTIONS = ['office', 'managers', 'agents', 'objects', 'knowledge', 'orders', 'feed', 'grades', 'meetings', 'questions', 'agreements', 'pairs'];

// ---- School rules (0.2). A diploma is recommended before promotion to trust
// rung 2, not required (Mr. Pena's call, Dec 28).
export const SCHOOL_RULES = { passMark: 0.8, diplomaRequiredForPromotion: false, examCalls: 2, studyCalls: 3 };
