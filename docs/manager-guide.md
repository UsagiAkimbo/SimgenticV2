# Driving Simgentic as a manager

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
