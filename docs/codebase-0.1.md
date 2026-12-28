# Simgentic codebase map (for builders, updated for 0.3)

Browser-native, no build step: plain ES modules plus two bundled vendors (three.js r188 with BufferGeometryUtils, Anthropic TypeScript SDK).

| File | Owns | Change it when |
| --- | --- | --- |
| index.html, css/style.css | HUD markup and styles | Adding a HUD element or panel style |
| js/main.js | Game class: boot, loop, input, store→world sync, routine, needs, placement, adaptive resolution | New world behaviour or input |
| js/world.js | Scene, lights (physical units), sky shader, ground, building walls (cutaway), foliage (instanced, wind shader), pond shader, day/night | New buildings (#annex builds the school and the Commons) |
| js/props.js | Furniture builders, merged per material | New objects |
| js/agents3d.js | Character mesh and poses, A* grid (0.5 m), Bursts particles, decide() routine | New poses or places agents go |
| js/data.js | Rooms, slots, CATALOG, ROLES, STAGES, NEEDS, MOODS, TRUST | New object kinds, roles, stages |
| js/orders.js | Work order pipeline and prompts; abilitiesOf(); runners registry for other order types | New abilities |
| js/school.js | Exam and study runners, recordGrades(), report cards, diplomas, retake rule | School rules |
| js/commons.js | Team goal, answerQuestion(), meetings (start, meetingTurn, closeMeeting, actionToOrder), time together (pairs), runHuddle(), agreements, reworkReadout() | Meeting or break room rules |
| js/team.js | teamLines() for every agent's instructions, raiseQuestion(), openQuestions() | What the team shares |
| js/voice.js | prepareVoice(), listen(), speakLines(): dictation/tts on claude.ai, browser speech elsewhere | Voice |
| js/ui-commons.js | Meeting room and break room panels, mic button, question card, Commons ring menu | Commons panels |
| js/exams.js | Question banks, PASS_MARK, PER_SITTING, drawQuestions() | New questions or subjects |
| js/ai.js | ask(): claude (page sample capability), api (SDK, player's key), practice | New model options |
| js/store.js | state, put/patch/remove, shared db on claude.ai, localStorage elsewhere | New collections |
| js/manager.js | applyCommands(), hireAgent(), layoutRoom(), MANUAL | New manager commands |
| js/ui.js, js/md.js | Panels, ring menu, catalogs, safe Markdown | New panels |
| js/audio.js, js/icons.js | Procedural Web Audio, original SVG icons | New sounds or icons |

Collections: office, managers, agents, objects, knowledge, orders, feed, grades, meetings, questions, agreements, pairs. Every document carries its id.

Performance: medium quality ~170 draw calls per pass with shadows; props merge per material; low quality turns shadows and grass off. Adaptive resolution drops to 60% when frames run over 18.5 ms.

Tests used in 0.1: headless Chrome with SwiftShader; a stand-in Messages API server for the key path; a fake sample capability for the claude.ai path; full order run in practice mode.

Tests in 0.3 (headless Node + jsdom, no GPU): test/world.mjs (draws per group, school unchanged by the refactor, 162 walks to every seat and spot), test/logic.mjs (42 checks), test/ui.mjs (14 panel checks), test/live.mjs (the real game loop over game time: 17 checks).
