# The Commons: meeting room and break room (0.3 design)

Mr. Pena's words (Dec 28): in the meeting room the manager (Claude) and he communicate directly with the agents to better manage them, he can talk or type, and he answers the questions agents have. In the break room agents socialize and learn to work together better toward the project goal and for efficiency.

## Where
One new building, the **Commons**, west of the office, mirroring the school so the lot stays balanced: x -21 to -11.5, z -14 to -1. The office lobby gets a west side door at z 2.5 with a path to the Commons' front door.

- **Meeting room** (south half, front door): a conference table with six seats, a call screen showing who is dialed in and who is speaking, a question board where agents pin questions for him.
- **Break room** (north half, door from the meeting room): kitchenette with coffee, water cooler, two cafe tables with two stools each, a sofa for two, a puzzle table, plants.

## Steps (one work order each)
| # | Step | Agent | Checks |
|---|------|-------|--------|
| 1 | This plan | Ada | Every part of the request has a step and a check; break room effects are real and stated honestly; voice limits stated; frame budget stated |
| 2 | Meeting room and meetings | Theo | Agents sit in their own seat when a meeting opens; a manager can hold a whole meeting through the store; minutes go to Memory; action items become work orders only on his say; draws at or under the school's |
| 3 | Questions and talk by text or voice | Rosa | A question on a stopped order resumes it with his answer as the note; answering never approves a result; voice where the page allows it, typing always; read-aloud only when he turns it on |
| 4 | Break room and working agreements | Ines | Breaks happen there and Teamwork rises; a huddle's agreement is used by both agents' later work; a screen rejects agreements that loosen checks or skip approvals; readouts say only what they measure |
| 5 | Measure and ship | Kai | Draws stated; every seat reachable; office hours and early breaks still hold; manager guide updated |

## Meeting room
- **Team goal**: one line the whole team works toward (`office/main.goal`). He or a manager sets it in the meeting room. It goes into every agent's instructions.
- **Questions** (`questions/<id>`): an agent asks when an answer would change its work. They come from three places: the Restate stop of a work order run on his Claude (the restate reply now lists questions; the order waits until they are answered), a meeting, or a manager. Agents with an open question walk to the question board and pin it. He answers by typing or by voice. If the question belongs to a work order stopped at Restate or Premise check, his answer lets it go on with the answer as its note. Answering a question never accepts a result: results still wait at the front counter.
- **Meetings** (`meetings/<id>`): he or a manager opens one with a topic and attendees. Attendees walk in and take their own seat; an open meeting is active work, so it brings agents in even after hours (a resting agent stays home). Everyone posts to one conversation; each line shows as a speech bubble over the speaker. On his Claude, each message he sends is one call that lets up to three attendees reply; closing writes minutes (one more call). A manager writes its own and the agents' lines through the store.
- **Minutes**: summary, decisions and action items. They are filed as a note in every attendee's Memory. Each action item has a "Make it a work order" button; nothing becomes work on its own.

## Break room
- **Breaks**: during office hours an agent on a break (Energy under 60, or waiting for approval) goes to the break room, and an idle agent with low Teamwork drops in now and then. Two or more agents there sit together and chat. Teamwork rises while they chat. After hours they still go home.
- **Time together** (`pairs/<a~b>`): minutes two agents spent on a break at the same time. This is a readout of time, nothing more.
- **Huddle**: after 20 minutes together, a pair is ready to huddle. He presses Huddle (two calls on his Claude), or a manager runs one. The pair agrees what each needs from the other in a handoff, toward the team goal. An independent screen rejects any agreement that would loosen a check, skip a review or skip an approval. A daily limit (default 3 huddles a day) caps growth; he can change it.
- **Working agreements** (`agreements/<id>`): an agreement that passes goes into both agents' instructions for every later work order and chat. That is the real effect. He can remove one at any time.
- **Honest readout**: reworks per reviewed work order before the first agreement and since. With fewer than three orders since, it says there is too little to tell.

## Voice
- **Talking to the agents**: on claude.ai the page asks for the `dictation` capability. It works in a Chromium browser tab and in the updated desktop app's main window; the first press of the mic asks once. In the phone app it is not offered: use the keyboard's own mic key in the text box. A self-hosted copy uses the browser's speech recognition (Chrome, Edge, Safari; in Chrome the browser's speech service turns the audio into text).
- **Agents talking back**: off by default. Turned on, replies are read in Claude voices through the `tts` capability (one voice per agent from four), or the browser's own voices when self-hosted. Text always stays on screen.

## Frame budget
The Commons is built like the school: one merged wall mesh with the cutaway in its shader, furniture baked into one mesh per shading class, decor baked separately and left out at low quality, two small canvas screens (call screen, question board) redrawn only when something changes. Target: about 10 draws, the school's count; one extra night light at high quality only. Characters already draw as 6 meshes.

## What this does not do
- Agents do not chat with each other through Claude on breaks: chat in the break room is animation, and only huddles call Claude, on his press or a manager's.
- Huddles never run on their own and never spend his Claude calls without his press.
- An agreement changes instructions; it does not retrain any model.
