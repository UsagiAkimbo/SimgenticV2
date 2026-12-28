# Simgentic 0.5: public accounts and WebIDs

A life-sim office in the browser where AI agents do real work. Hire an agent, furnish its room with objects that give it abilities, hand it work orders, and watch it walk from station to station (Brief, Restate, Premise check, Build, Verify, Approve, Done). Anything that needs a decision waits for you at the front counter.

## Run it

- **On claude.ai** (the published page): agents think with your own Claude plan through the page, and the office is saved in the page's shared store, where AI managers can drive it. Nothing to set up.
- **Anywhere else**: serve this folder with any static server (for example `python3 -m http.server`) and open it. Add an Anthropic API key in Settings; it stays in that browser's localStorage and goes only to the API. With no key, practice mode runs scripted answers. The office is saved in localStorage; managers send JSON commands that you paste into Managers → Commands.

## The public site (0.5)

- **Run it:** `npm install`, then `PUBLIC_ORIGIN=http://localhost:8080 STORE=memory npm start`, and open http://localhost:8080. With `STORE` unset it uses Azure Table Storage (`TABLES_CONNECTION_STRING`).
- **Accounts:** sign up with a permanent handle, an email and a password of 15+ characters (scrypt, OWASP settings). Sessions are HttpOnly cookies. Forgot and reset password, email verification, delete account (the handle stays retired).
- **WebIDs:** `https://<site>/id/<handle>#me`, served as Turtle, JSON-LD or an HTML profile. With "Show my team on my profile", each agent gets its own WebID acting on the person's behalf. The email is never public.
- **In the game:** signed in, the office saves to the account (Settings → Your account shows the WebID, moves an older browser office in when you ask, and looks people up by handle). As a guest, it stays in the browser. On claude.ai nothing changes.
- **Server relay:** the 0.4 relay runs inside the server, for account numbers listed in `RELAY_ACCOUNTS` only, with keys in Key Vault. Claude can run there too (`ANTHROPIC_API_KEY`, `ANTHROPIC_MODEL`).
- **Azure:** `infra/main.bicep` and docs/azure-setup.md. Nothing is created until you run it.
- **Docs:** docs/accounts-plan.md (plan and review), docs/accounts-api.md, docs/accounts-research.md (sources), docs/azure-setup.md.
- **Tests:** `node tests/server.mjs` (memory), `--table` (Azurite), `--real` (your storage); `node tests/client.mjs` (the game against a local server).
- **Files:** server/ (app, accounts, stores, WebID, limits, mail, relay), site/ (public pages), js/net.js (the game's link to the server).

## Files

| Path | What it is |
| --- | --- |
| index.html | The page and HUD markup |
| css/style.css | HUD styles |
| js/main.js | Boot, game loop, input, glue |
| js/world.js | three.js world: lot, office, school, Commons, sky, light, water, foliage, day and night |
| js/props.js | Low-poly furniture |
| js/agents3d.js | Characters, animation, A* walking, daily routine |
| js/orders.js | The work order pipeline and how objects change it |
| js/school.js | Exams, report cards, diplomas and the thin College ("Study this") |
| js/commons.js | Meeting room and break room: team goal, questions and answers, meetings and minutes, time together, huddles, working agreements |
| js/team.js | What the team shares in every agent's instructions: goal, the person's answers, agreements |
| js/voice.js | Talking by voice: dictation and read-aloud on claude.ai, browser speech when self-hosted |
| js/ui-commons.js | Meeting room and break room panels |
| js/exams.js | K-12 question banks: 4 subjects × 12 questions with rubrics (readable copy in docs/exams.md) |
| js/ai.js | Claude backends: claude.ai page, API key (official SDK), practice |
| js/store.js | State: shared store on claude.ai, localStorage elsewhere |
| js/manager.js | Manager link: commands, hiring, automatic placement, the manager guide |
| js/ui.js, js/md.js | Panels, ring menu, catalogs; safe Markdown rendering |
| js/audio.js, js/icons.js | Procedural sound and original line icons |
| vendor/ | three.js r188 (+ BufferGeometryUtils) and the Anthropic TypeScript SDK, bundled |
| MANAGER.md | How an AI manager drives the office |

## Objects and abilities

| Object | Ability |
| --- | --- |
| Work desk | Brief and Restate (comes with every agent) |
| File cabinet | Files results (comes with every agent) |
| Reference shelf | Uses loaded documents as working knowledge |
| Research terminal | Web search with sources |
| Planning board | Premise check before work starts |
| Build workbench | Deep work: full deliverables instead of short drafts |
| Review desk | Independent reviewer with pass-or-fail checks; up to two reworks |

Trust rung 1 (Shadow) waits for you at Restate and Approve. Rung 2 finishes reversible work that passes every check.

## The School (0.2)

- **School building** north of the pond: a classroom with four desks and an exam hall with two grading tables. The office lobby has a side door and a path to it.
- **Exams**: open an agent's ring menu → School (or Agent details → School). Each subject (Reading, Math, Research, Safety) is a work order with 5 fixed questions drawn from a bank of 12, about 2 Claude calls. The agent answers at a classroom desk; the independent reviewer grades each answer pass or fail with a reason at the exam table, seeing only the question, its material, the rubric and the answer. Research web questions are drawn only when a research terminal is in the room.
- **Report card and diploma**: 80% passes a subject. All four earn a K-12 diploma: it hangs on the agent's room wall and puts a badge on its portrait. A diploma is recommended before promotion to trust rung 2, not required: promoting without one asks you to press Promote twice. A failed subject can be retaken after a study session (the report card's Study button sends the agent to a shelf).
- **College, thin ("Study this")**: on any shelf document, Study this writes a lesson (key points that each quote the document, a glossary, a 10-question quiz), sits the quiz from the lesson alone, and has the reviewer screen it. About 3 calls. Quotes are checked word for word against the document; a passing lesson is saved as a knowledge item of kind "lesson" and raises Memory.
- **Team rooms**: up to 3 agents share a room, each with its own desk, sharing its ability objects and one file cabinet. Teammates at the same object stand side by side.
- **Feel**: procedural school bell, page turn, stamp and diploma fanfare; stage labels "Taking an exam", "Taking a quiz", "Grading".
- **Performance**: each character now draws as 6 meshes instead of 14 (one shared vertex-coloured material), so five agents cost fewer draw calls than two did in 0.1. Settings → Show FPS adds a 30-second average and the worst second, for phone tests.
- **Practice mode** (no AI) runs exams and lessons with scripted answers but never records grades or saves lessons.

## The Commons (0.3)

One building west of the office (a side door from the lobby): the **meeting room** in front, the **break room** behind it. Open them with the two new buttons at the top right, M and B, or by clicking the building.

- **Team goal**: one line set in the meeting room by you or a manager. It goes into every agent's instructions.
- **Questions**: an agent asks when an answer would change its work. A work order run on your Claude lists its questions at Restate and waits; questions also come from meetings and managers. The agent walks to the question board and pins it. Answer in the meeting room (or on the order) by typing or with the mic. Once every question on a stopped order is answered, the order goes on with your answers as its note. Your answers go into that agent's instructions. Answering never accepts a result.
- **Meetings**: pick a topic and attendees; they walk in and sit (six seats). Each message you send is one call on your Claude and lets up to three attendees reply; their lines show as speech bubbles and on the call screen. Ending writes minutes (one more call), filed to each attendee's Memory, with action items you can turn into work orders. A manager can run a whole meeting through the store. An open meeting is active work, so it brings agents in after hours; a resting agent stays home.
- **Voice**: on claude.ai the mic uses the page's dictation capability (a Chromium browser tab, or the updated desktop app's main window; not the phone app, where the keyboard's own mic key works in the box). Read replies aloud is off until you switch it on; it uses Claude voices (tts capability). Self-hosted, the browser's own speech recognition and voices are used (in Chrome the browser's speech service turns the audio into text).
- **Breaks**: during office hours a tired agent (Energy under 60), or one whose work waits for you, takes its break in the break room, and an idle agent with low Teamwork drops in now and then. Agents there together sit side by side and chat; Teamwork rises. After hours they go home as before.
- **Time together → huddle → working agreement**: after 20 game minutes on breaks together, a pair can huddle (you press Huddle: 2 calls). One call drafts what each gives the other in a handoff; an independent screen that sees only the agreement and their firm limits rejects anything that loosens a check, skips a review or skips your approval. A passed agreement goes into both agents' instructions for every later work order and chat. Remove one any time. Daily limit: 3 huddles (change it in the break room).
- **Honest readout**: reworks per reviewed work order (run on your Claude) before the first agreement and since; it says when there is too little to tell. Time together is minutes, nothing more. Chat on breaks is animation: only huddles call Claude.
- **Performance**: the Commons is built like the school: 10 draws at medium, 8 at low; its night light is on only at high.

## Other agent platforms (0.4)

From the "Agentic Platform on-Boarding" meeting. Agents can think on ChatGPT (OpenAI API), Grok, Gemini, or Gemini on Vertex AI as well as Claude. Astra waits until you say which Astra is yours.

- **Hire** now opens five short steps: platform → name and job → room → firm limits → summary. Only connected platforms can be picked; the rest say Coming soon and why. Pressing **Approve and hire** on the summary is your one approval.
- **Drafts**: a manager or an outside agent can only draft a new agent (command `draft-agent`). It waits at the front counter until you accept it.
- **Same firm limits everywhere**: every agent on every platform only drafts sending, paying, deleting, deploying and publishing. Anything one-way an agent proposes becomes a draft at the counter, and Simgentic never carries it out. The independent reviewer stays on Claude.
- **Keys**: the platforms' own docs say to keep keys off the browser, so the page holds none. Your relay (`relay/relay.mjs`, Node 18+, no packages) keeps them and talks to the platforms; Settings → Other platforms takes its address and token. Anything that looks like a key is replaced with [key removed] before it is saved or shown.
- **On claude.ai** the page can't reach other services, so only Claude is ready there. Other platforms work in your own copy with your relay. Setup: docs/relay.md; the cited research: docs/platforms.md.
- **Performance**: the picker and onboarding are page panels: 0 added draw calls (the 3D scene is unchanged at 125 draw objects at high), under 120 and 150 elements, no blur.
- **Tests**: tests/platforms.mjs (102 checks: contract, gate, scrubbing, drafts, panels, the relay against stand-in platforms) runs with a spend guard: 0 real requests.
- **Not measured**: every platform's real behavior and cost, and phone FPS.

Not yet: College data sources and degrees, the Vocational school (OctoPusAI in the browser), model uploads, more rooms, the town.
