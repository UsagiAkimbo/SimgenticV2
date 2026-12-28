# Other agent platforms: work-order plan (Ada, version 3, for Mr. Pena's approval)

From the "Agentic Platform on-Boarding" meeting, Dec 28, 2026. Mr. Pena's answers so far: every platform's agents get the same firm limits ("Nobody gets anywhere"); the picker lists only finished connections and marks the rest Coming soon; onboarding gets one approval at the end; ChatGPT and Gemini are covered both ways. Platform facts come only from Ines's cited summary (docs/platforms.md).

**What changed from version 2:** Ines found that OpenAI, Google and Wati all say to keep API keys off the browser, and claude.ai pages can't reach other services. So keys no longer go in the browser (old A4): they live in a relay the person runs, and the page holds only the relay's address and token. Order A4 became the relay. Astra waits for Mr. Pena's answer.

## Ground rules for every order
1. One small step per order, with the files it touches and pass-or-fail checks.
2. Nothing one-way (send, pay, delete, deploy, publish) is done by any agent on any platform: it becomes a draft at the counter. The gate sits in Simgentic, not in each adapter.
3. 60 FPS on a phone: the picker and onboarding are page panels, so they add **0 draw calls**. Headless, the 3D scene is **125 draw objects at medium** (120 at low) before agents. Kai's check on a phone, with Settings → Show FPS on: the overlay's **draws** number is the same with the panel open as with it closed (B + 0), the **30 s average** is 60 or more, and **% res** stays at 100 while the panel opens, steps and closes. Panels stay under 120 elements (picker) and 150 (each onboarding step), with no blur and only transform transitions.
4. No guessing: anything not in official docs is "not found"; anything not run on real hardware or a real key is "not measured".
5. Original names and art: plain text names and simple letter glyphs, no vendor logos.
6. Tests never spend: a guard blocks every request that isn't to this computer.

## Group A: connection layer (Theo)

Every platform reaches Simgentic through one page-side adapter registered against the single CONTRACT in js/platforms.js; the relay's per-platform code is the transport behind that adapter, and all five are run through the same stand-in loop.

| Order | Files | Checks | Status |
|---|---|---|---|
| A0 Spend guard | tests/platforms.mjs | Any request to a real host fails the suite; report says 0 requests, $0.00 | Built |
| A1 One shared contract | js/platforms.js; test: tests/platforms.mjs | Adapters missing a field or method, or carrying send/pay/delete/deploy/publish, are rejected; exactly one CONTRACT | Built |
| A2 Approval gate | js/platforms.js, js/orders.js; test: tests/platforms.mjs | A connected agent proposing send, pay, delete and deploy gets 4 drafts waiting at the counter for Mr. Pena and 0 actions run; only his press approves one, and approving tells him the step is his to do (Simgentic never carries it out) | Built |
| A3 Claude unchanged | js/ai.js, js/orders.js; tests: tests/logic.mjs, tests/ui.mjs, tests/platforms.mjs | Claude agents never touch the relay; existing suites pass; the independent reviewer stays on Claude | Built |
| A4 Relay holds the keys | relay/relay.mjs; test: tests/platforms.mjs | Needs an origin and a token; refuses other pages and wrong tokens; lists readiness without keys; models never guessed | Built |
| A5 Scrub keys before saving | js/store.js, js/platforms.js; test: tests/platforms.mjs | A planted key in any collection is saved as [key removed]; clean text unchanged | Built |
| A6 Mask keys on screen | js/md.js; test: tests/platforms.mjs | A planted key never renders | Built |
| A7 Disconnect with your press | js/platforms.js, js/ui.js; test: tests/platforms.mjs | Disconnect needs the token only the confirm press hands out; screen FPS check | Built |
| A8 Facts table | docs/platforms.md | One section per platform, every claim cited or labeled | Built by Ines |
| A9a ChatGPT adapter | relay/relay.mjs (openai), js/platforms.js (page adapter); test: tests/platforms.mjs | Page adapter passes the A1 contract test; relay sends model, instructions and store:false to /responses with a bearer key and no tools; text back; a proposed send comes back as a draft | Built; live not measured |
| A9b Grok adapter | relay/relay.mjs (grok), js/platforms.js; test: tests/platforms.mjs | Page adapter passes the A1 contract test; relay sends model and instructions to /responses at api.grok.com with a bearer key and no tools; text back; a proposed send comes back as a draft; the A2 gate test runs with a Grok agent | Built; live not measured |
| A9c Gemini API adapter | relay/relay.mjs (gemini), js/platforms.js; test: tests/platforms.mjs | Page adapter passes the A1 contract test; relay posts to the OpenAI-compatible /chat/completions with a bearer key, the system message first and no tools; text back; a proposed deploy comes back as a draft | Built; live not measured |
| A9d Vertex adapter | relay/relay.mjs (vertex), js/platforms.js; test: tests/platforms.mjs | Page adapter passes the A1 contract test; relay posts to the project's /endpoints/openapi/chat/completions with a Google Cloud token and no tools; text back; a proposed deploy comes back as a draft | Built; live not measured |
| A9e Wati Astra adapter | relay/relay.mjs (astra), js/platforms.js; test: tests/platforms.mjs | Page adapter passes the A1 contract test; relay posts agent_id and user_query to /v1/chat with a bearer key; content_delta appended, filler skipped, final_content preferred; stays off until ASTRA_CONFIRMED and his answer | Built, off |

## Group B: platform picker (Rosa)
| Order | Files | Checks | Status |
|---|---|---|---|
| B1 Picker | js/ui-onboard.js, css/style.css | Coming soon tiles can't be picked and say why; ready ones can; at most 120 elements; screen FPS check (below) | Built |
| B2 Glyphs | js/ui-onboard.js | Letter glyphs on plain colors, no logos; screen FPS check | Built |
| B3 Entry from Hire | js/ui.js; test: tests/platforms.mjs | Hire opens the picker; nothing changes until the last step; screen FPS check | Built |
| B4 Measure (Kai) | README.md | Pass if, on his phone at medium, draws with the picker open = draws with it closed, 30 s average ≥ 60 and % res stays 100; fail otherwise | Waits for Kai's two questions |

## Group C: onboarding (Rosa and Ada)
| Order | Files | Checks | Status |
|---|---|---|---|
| C1 Drafts | js/platforms.js; test: tests/platforms.mjs | A drafted agent is only an order at the counter; no agent exists | Built |
| C2 Step list | js/ui-onboard.js | Exactly five steps in order: platform, name and job, room, firm limits, summary; none approves or spends; screen FPS check | Built |
| C3 Panels | js/ui-onboard.js, css/style.css | Back and Next through every step change nothing; each step at most 150 elements; screen FPS check | Built |
| C4 Original names | js/platforms.js; test: tests/platforms.mjs | Brand names rejected with a reason; Astra and ordinary names allowed | Built |
| C5 Firm limits step | js/ui-onboard.js; test: tests/platforms.mjs | Read-only; lists every one-way step; screen FPS check | Built |
| C6 Limits in every charter | js/orders.js; test: tests/platforms.mjs | Every agent, every platform, gets the same limit lines | Built |
| C7 Charters can't remove them | js/orders.js; test: tests/platforms.mjs | The limit lines are added outside the charter, so no charter edit removes them | Built |
| C8 Summary | js/ui-onboard.js; test: tests/platforms.mjs | Shows platform, name, job, room, limits and how cost is billed; screen FPS check | Built |
| C9 One approval at the end | js/ui-onboard.js, js/orders.js; test: tests/platforms.mjs | His Approve and hire press hires; a manager's or outside agent's draft waits for his Accept; a Coming soon platform can't be accepted; screen FPS check | Built |
| C10 draft-agent command | js/manager.js; test: tests/platforms.mjs | Managers can only draft; a manager "hire" on another platform becomes a draft | Built |
| C11 Measure (Kai) | README.md | One row per step; pass if each step keeps draws at B + 0, 30 s average ≥ 60 and % res at 100; anything not run on his phone reads "not measured" | Waits for Kai's two questions |

## Screen FPS check (every order that changes a screen: A7, B1, B2, B3, C2, C3, C5, C8, C9)
Expected: draws = the closed-panel number on the overlay (125 at medium headless, plus the agents on screen). Pass: same draws with the screen open, 30 s average ≥ 60, % res stays 100. Headless today: 0 3D imports in the new code, DOM 61 / 28 / 30 / 24 / 35 elements across the five steps. On a phone: not measured.

## Later (each needs Mr. Pena's go)
- **ChatGPT path A:** a public MCP server with OAuth so something inside ChatGPT can use the office. Needs a deployed server.
- **Astra:** once he says which Astra is his (question on the board).
- **Live check of each platform:** with his own relay and keys, one short call each.

## Questions only Mr. Pena can answer
1. Which Astra is yours? (Ines's question on the board.)
2. Kai's: which phone counts for the 60 FPS check, and is measuring with stand-in connections acceptable?
3. Logos: plain names and letter glyphs for now (assumed), unless you have permission to use a vendor's logo.
