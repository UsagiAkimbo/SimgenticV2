# Simgentic: product overview and game design document

Dec 27, 2026 · @Lucas Benito of the Pena family

## What Simgentic is

Simgentic is a life-sim office where every AI agent has a room, a job and a daily routine, and the work it does is real. You hire an agent, hand it a task, watch it work, and approve anything that can’t be undone.

The Sims is the visual metaphor: it shows what an agent is and what it is doing right now. Underneath is a working agent system with briefs, independent review, approvals, spending limits and memory.


**The problem.** Most AI tools are an empty chat box. New users don’t know what to ask, can’t see what the AI is doing, and can’t tell whether the result was checked. Simgentic answers each of those with something visible: a character with one job, a walk from station to station, and a reviewer who can send the work back.

**What it isn’t.** Simgentic does not replace Claude or ChatGPT. It gives people single-purpose agents, or teams of them, for their own AI projects and goals, much as Higgsfield does for AI visuals.

| At a glance |  |
| --- | --- |
| Genre | Life sim and management sim wrapped around a working AI agent platform |
| Platform | Web browser first, phone and desktop; desktop and phone apps later |
| Players | People new to AI agents, solo entrepreneurs, families and small teams |
| Session | A few minutes to assign or approve work; longer when building or watching |
| Engine | Unity 6 (WebGL) inside a Next.js site, with Claude models behind the agents |
| Live now | A free scripted demo at [simgentic.vercel.app/demo](https://simgentic.vercel.app/demo) |

### Who it is for

- **The newcomer** wants help with one thing, such as unwanted calls or a job posting, and has never set up an AI tool.
- **The solo owner** runs a business or creative project alone and needs an office’s worth of roles.
- **The household** shares one account, with separate rooms, agents and memory for each person.
- **The builder** already uses AI heavily and wants a team of agents on larger projects. This player is served by the desktop edition.

## Design pillars

Every feature has to serve at least one of these and break none of them.

1. **Real work first.** Simgentic is a facilitator, not a decorative layer. If an object or place does nothing useful, it is scenery and gets built last.
2. **The world explains the system.** Each AI concept has a physical form. A task is a walk between stations, a tool is an object, trust is a promotion and spending is the household’s money.
3. **You stay in charge.** Anything that can’t be taken back, such as sending a message, waits for your approval at every trust level.
4. **Checked, not just produced.** A separate reviewer grades the work against pass-or-fail checks and assumes it is flawed until shown otherwise.
5. **Start with one agent.** A new player hires one agent with one job. Teams, buildings and whole companies come later, for those who want them.
6. **Costs are never a surprise.** Spending is on screen at all times, with a monthly budget and a daily cap on what agents spend on themselves.
7. **Smooth on a phone.** The target is 60 frames per second, and performance wins when it conflicts with visual detail.

## Core loop

The player hands over work, makes the important decisions, and gets a more capable team back.


+ 1\. Hire an agent · One character, one job, one furnished room
+ 2\. Give a work order · Say what you need; it repeats the goal back to you
+ 3\. Watch it work · It walks station to station; a reviewer grades the result
+ 4\. You decide (highlighted) · Approve, correct or reject what can't be undone
+ 5\. Let it grow · It studies, practices and huddles within a daily limit
+ 6\. Expand · Promote it, add an object or hire a teammate
+ 1\. Hire an agent → 2. Give a work order
+ 2\. Give a work order → 3. Watch it work
+ 3\. Watch it work → 4. You decide
+ 4\. You decide → 5. Let it grow
+ 5\. Let it grow → 6. Expand
+ 6\. Expand → 2. Give a work order: next job
+ 6\. Expand → 1. Hire an agent: new hire

| Time scale | What the player does | What keeps them coming back |
| --- | --- | --- |
| A few minutes | Assign one task, confirm the goal, approve the result | Something useful is finished |
| A day | Check in, clear approvals, see what agents learned | Agents have a life between visits |
| Weeks | Promote agents, add rooms and objects, form teams | The office fits how they work |

The reward is finished work and an agent that needs less supervision. There are no points, streaks or paid boosts.

## The world

The website is one office building with a small town around it. The desktop edition adds a full city for larger projects.

### The office and town (website)

Every agent type already has a furnished room. Agents you haven’t hired stand by in dark grey and never use AI; hiring one lights it up in its own color.

Agents live by the real clock. They go home around 10 pm, return around 7 am, and head into town during the day when a need runs low. A new work order brings them straight back to their room.

| Place | What the agent does there | What it really does | Cost |
| --- | --- | --- | --- |
| Apartment | Sleeps | Restores Energy | Free |
| Library | Studies | Sorts finished work into notes and lessons (Memory) | Growth budget |
| Gym | Practices | Runs a graded drill on its weakest check (Practice) | Growth budget |
| Coffee Shop | Huddles with a teammate | Agrees what each needs from the other in a handoff (Teamwork) | Growth budget |
| Park | Relaxes and chats | Nothing; it is free time | Free |

Unhired agents walk the same town for atmosphere only. Hired agents also glance out of a window or up at the sky and report the real weather at the owner’s home.

### The city (desktop edition)

| District | What it represents |
| --- | --- |
| Agency tower | Each floor is a project, staffed as a firm with a lead, researcher, two specialists, a reviewer and an archivist |
| Commerce district | Everyday conversations, shown as townspeople in nine venues chosen by topic, such as a café, bookstore or arcade |
| Construction district | Claude Code work: channels are job sites, sessions are crews, scheduled routines are cranes, and buildings rise with activity |
| Rooms | The same single-agent rooms as the website |

An Agency is an industry-specific consulting firm. The templates cover 15 firm types and 36 roles, from a game studio to an HR consultancy. In its meeting room you give the whole team one goal; the lead splits it into assignments and writes the minutes afterwards.

The tower and Commerce district were built on an imported Claude data export. The product direction since then is standalone, with no importing of outside projects, so both need a new data source before release.

## Agents

An agent is a character with one job. Four are built, and each follows a written charter: its role, methods, tools and the checks its work must pass.

| Agent | Job | Special ability | Firm limit |
| --- | --- | --- | --- |
| Secretary | Screens calls, takes messages, puts family through | A real phone line, once a telephone is placed | Never shares private details or commits you to anything |
| Health Aide | Tracks medications, appointments and questions for the doctor | Medication names, drug labels and recalls | Never diagnoses or changes a dose; emergencies mean call 911 |
| HR Generalist | Policies, job descriptions, interviews, onboarding | Occupation data from O\*NET | Never asks about protected characteristics |
| Art Director | Flyers, characters, product shots and scenes | Makes images on the easel through Higgsfield | No real people, known characters or brand logos without rights |

All four can search and read the web, save documents to a file box and check the weather.

### Needs and mood

Needs are honest readouts, not decoration. Each one tracks something real about the agent.

| Need | Falls with | Restored at |
| --- | --- | --- |
| Energy | Hours awake and unsorted finished work | Apartment |
| Memory | Finished work not yet studied | Library |
| Practice | Time since the last drill, and a weak check | Gym |
| Teamwork | Time since the last huddle | Coffee Shop |

The lowest need sets the mood: Inspired, Fine, Tired, Rusty or Out of sync. Low needs don’t block work.

### Growth

Growth means the agent rewrites its own notes; no AI model is retrained. Three kinds of memory feed into every later job:

- **Notes** about you and how you like things done
- **Lessons** drawn from failed checks, your corrections and practice drills
- **Working agreements** with teammates

A reviewer screens each lesson and rejects any that would loosen a check or skip an approval. You can read, approve, reject or delete everything in the agent’s Memory tab.

Growth runs only while the game is open, and stays inside a daily limit you set from $0.25 to $10.

### Personality

In the city, townspeople have two traits each from a set of 16, such as Curious, Loner or Goofball. Traits change how much they roam, chat and how fast they walk. The four working agents don’t have traits yet.

## How work gets done

Every job is a work order that moves through seven stages. The agent walks to a different station for each one, so progress is visible from across the room.


+ Brief · At the desk, reads your request
+ Restate · Repeats the goal and its assumptions (highlighted)
+ Premise check · At the whiteboard, looks for flaws
+ Build · At the workbench, does the full job
+ Verify · At the review table, each check is graded
+ Approve · At the counter, holds one-way actions (highlighted)
+ Done · Files the result and logs the cost
+ Highlighted: the agent can stop here and wait for you
+ Brief → Restate
+ Restate → Premise check
+ Premise check → Build
+ Brief ⇢ Build: quick question: straight to Build
+ Build → Verify
+ Verify → Build: failed check: rework
+ Verify → Approve
+ Approve → Done
+ Premise check → Brief: serious flaw: back to you to revise

An agent gets up to two reworks after a failed review, or one on a quick question. If the work still fails, you choose whether to accept it, send it back or cancel.

**The reviewer is independent.** It sees the request, the checks and the finished work, but never the conversation that produced it. It uses a stronger Claude model than the builder.

**Checks are pass or fail.** For example, HR work must ask about no protected characteristic, and Secretary work must make no promise on your behalf.

### Trust ladder

You promote or demote each agent, using its record of jobs done and checks passed as evidence.

| Rung | Name | What the agent may do alone |
| --- | --- | --- |
| 1 | Shadow | Nothing is final until you accept it |
| 2 | Skill + check | Finish reversible work that passes every check (where new agents start) |
| 3 | Automated | Same as rung 2 today; scheduled jobs are planned |

One-way actions wait for approval on every rung. Sending is not connected yet: an approved message is marked ready, and you copy and send it yourself.

### Team goals (desktop edition)

An Agency’s lead turns one goal into assignments, run in rounds so later work builds on earlier results. You choose how much to supervise:

- **Hands-on:** confirm the plan and each agent’s understanding of it
- **Plan first:** confirm the plan, then agents work (the default)
- **Go:** work starts as soon as the plan is ready

## Objects and abilities

Objects are how agents get abilities. An object is only offered for placement when its ability actually works.

| Object | Agent | How you get it | What it does |
| --- | --- | --- | --- |
| Telephone | Secretary | Placed in Buy mode | Gives her a real phone line |
| Filing cabinet | Health Aide, HR Generalist | Comes with the agent | Drawers of reference tools you can also use yourself |
| Easel | Art Director | Comes with the agent | Makes images and keeps the gallery |

**How the phone line works.** Simgentic rents a local number through Twilio, and you forward missed calls to it. The Secretary answers, says she is an automated assistant and asks who is calling. Family rings through, real businesses leave a message, telemarketers are asked to stop calling, and suspected scams are ended and flagged.

**One object, several drawers.** Related tools share one piece of furniture so rooms stay uncluttered.

In an Agency office, ordinary furniture opens information instead:

- In tray and out tray: tasks waiting and work delivered
- Computer and notepad: skills and memory
- Whiteboard: the check on whether the request makes sense
- Meeting room: team goals
- File room: the project’s documents
- Break room: reserved for a later feature

## Interface and controls

The interface borrows The Sims 4’s layout so a player can guess what most of it does. Tapping or clicking an agent, room or object opens a ring of choices around it.

| Screen element | What it means here |
| --- | --- |
| Household funds | What is left of this month’s AI budget; tap it for the full breakdown |
| Pause, Play, Fast | How much agents do on their own between jobs |
| Build | Draw and furnish new rooms |
| Buy | Place objects that give agents abilities |
| Hire | Choose another agent |
| Agent panel | Needs, skills, career and relationships |
| Household portraits | Jump to any of your agents |
| Notifications | Finished work, new lessons and requests for approval |
| Name button | Help, switch player, sign out |

Tapping a hired agent offers:

- Talk
- Give a work order
- Promote
- Ask how it’s going
- Move out

The Secretary adds practice calls, messages and contacts.

Longer tasks open as panels over the world: work orders, chat, phone setup, usage and credits, and agent life. On a phone they slide up from the bottom; on a larger screen, dialogs sit in the centre. Escape closes any of them.

## Look, sound and performance

The look is a bright, low-poly toy town seen from above, with simple characters and rooms without ceilings so you can see everyone at work.

- **Characters** each have a signature color: amber Secretary, green Health Aide, blue HR, pink Art Director. Hired agents glow; unhired ones are dark grey.
- **Labels** over an agent’s head name the current stage, such as “Under review” or “Needs your approval”.
- **Animation** matches the stage: thinking at the desk, talking when it needs you, looking around during review.
- **Camera** is a high, angled view of the office and town.
- **Sound** is missing. No music, ambience or effects were found in the project’s scripts or scenes.

### Performance

| Item | Current state |
| --- | --- |
| Frame rate target | 60 frames per second |
| Measured frame rate | No recorded measurement found |
| Website download | 46 MB, down from 60 MB |
| Browser graphics profile | Unity’s Mobile quality level: 80% render scale, 1024-pixel shadow map |

Visual upgrades such as better lighting, water, foliage and post-processing come after a measured baseline on a phone. Each one stays only if the game holds 60.

## Technical design

Unity only draws the world and reports taps. Decisions, AI calls, money and memory all live on the server.


+ Your browser
  + Unity world · Characters, rooms, town and on-screen HUD · Unity 6, WebGL, C#
  + Web panels · Work orders, chat, phone, usage, hiring · React, TypeScript, Tailwind
+ Next.js server on Vercel
  + Agent pipeline · Seven stages, reviewer, tools and approval queue
  + Agent life · Needs, notes, lessons and the daily growth limit
  + Household and money · Members, rooms, objects, budget and usage ledger
+ Claude API · Agents, reviewer, web search
+ Postgres · Rooms, memory, work, spending
+ Twilio · The Secretary's phone line
+ Higgsfield · Art Director images
+ Public data · Weather, drug facts, job data
+ Unity world ↔ Web panels: bridge messages
+ Your browser ↔ Next.js server on Vercel: requests and live progress
+ Next.js server on Vercel → Claude API, Postgres, Twilio, Higgsfield, Public data

| Part | Choice |
| --- | --- |
| Game engine | Unity 6 (6000.4.4f1) with the Universal Render Pipeline 17.4 |
| Website | Next.js 15, React 19, TypeScript, Tailwind |
| Builder model | Claude Sonnet 5.5 |
| Reviewer model | Claude Opus 5.5, behind an interface that can take another provider |
| Storage | Postgres on the live site; local files during development |
| Agent definitions | Plain JSON templates for agents, charters, objects, roles and industries |

**One world, two builds.** The website build holds only the office and town. The desktop build adds the tower, Commerce and Construction districts.

**Safeguards in place.** Login attempts are limited, other sites can’t embed the page, incoming phone requests are checked for Twilio’s signature, and each household member can set a PIN.

**The demo is sealed.** Its agents follow a script inside the visitor’s browser. It makes no AI calls, touches no database and forgets everything on reload.

## Editions and business model

Simgentic is one product in three sizes: try it, use one agent, or run a whole company of them.

| Edition | For | What’s in it | Who pays for AI |
| --- | --- | --- | --- |
| Public demo | Anyone curious | Three scripted agents, five sample jobs, four practice callers | Nobody; no AI runs |
| Website | Individuals and households | Single agents doing real work in the office and town | The user, through a linked Claude account |
| Desktop and phone apps | Larger projects | Everything on the website plus Agencies and the city | Not decided |

Website agents will be able to join Agencies later, so starting small loses nothing. Each Agency’s data will stay on its owner’s own computer.

### Paying for AI

The plan is one-click linking to the user’s Claude organization, with no Simgentic markup decided. The [build and launch plan](https://claude.ai/artifact/Jn4XMeJCMu65bKFPmfSEfN) records these conditions as of December 13, 2026:

- The user needs a Claude organization that pays for API use. A Pro or Max subscription alone doesn’t qualify.
- Simgentic needs its own domain and must pass Anthropic’s app review.
- Until then, up to 10 test users can link, each capped at $50 a month.

Phone numbers and generated images are different: Simgentic pays Twilio and Higgsfield itself, so those need a price or an allowance.

## Current status and roadmap

The public demo is live, and the working version sits behind a password until visitors can link their own Claude accounts.

| Feature | Status | Note |
| --- | --- | --- |
| Office, town and daily routine | Live in demo | Demo time is fixed at office hours |
| Hiring, work orders and approvals | Live in demo | Scripted in the demo, real in the private version |
| Practice calls with the Secretary | Live in demo | Visitors play the caller |
| Real AI work, memory and growth | Built, private | Runs on the owner’s Claude key |
| Health Aide | Built, private | Left out of the demo |
| Secretary’s real phone line | Built, private | Needs Twilio keys on the server |
| Art Director’s image making | Built, private | Off until Higgsfield keys are set |
| Budgets and usage tracking | Built, private | Monthly budget from $1 to $1,000 |
| Agency tower and team meetings | Built, desktop only | Not on the website |
| Commerce and Construction districts | Built, desktop only | Not on the website |
| Linked Claude accounts | Planned | No code for this yet |
| Sending approved messages | Planned | Approved messages are copied by hand today |
| Sound and music | Planned | None yet |
| Desktop and phone apps | Planned | Agencies move here |

### Order of work

1. **Learn from the demo.** Watch what visitors try first and where they stop.
2. **Open the website to real users.** Get a domain, build account linking, pass review, then replace the shared password with individual sign-in.
3. **Finish the promises on screen.** Connect message sending and scheduled jobs, and add sound.
4. **Ship the desktop and phone apps** with Agencies.

Ideas raised but not decided:

- Richer leisure in town, as a safe outlet for agents
- Agents that raise successors with more skills
- A purpose for the break room

## Risks and open questions

The largest risk is onboarding: many curious visitors won’t have a Claude account that can pay for API use.

| Risk | Why it matters | Response |
| --- | --- | --- |
| Few visitors can link an account | They enjoy the demo, then hit a wall | Guide them through setup, and test the drop-off with the first 10 users |
| Closeness to The Sims | Its name, currency symbol and signature visuals belong to Electronic Arts | Rename and redraw borrowed elements, and get legal advice before charging money |
| Health information | The launch plan says linked billing can’t cover HIPAA use | Keep the Health Aide out of public release until this is resolved |
| Phone and image costs | They land on Simgentic, not the user | Set a price or allowance before opening them up |
| Slow or heavy on phones | The download is 46 MB and the frame rate is unmeasured | Measure on real phones before adding visuals |
| The world feels like extra steps | Some people would rather just ask | Consider voice as a direct way in, and keep every task reachable in a few taps |

### Inconsistencies to fix

- **Play speed.** The HUD message says nothing runs on its own at Play, but agents do study and practice at that speed.
- **Trust levels.** The Agency templates list five levels, while the working ladder has three.

### Open questions

- [ ] What does Simgentic itself charge for, and how much?
- [ ] What domain will it launch on?
- [ ] Which agent comes fifth?
- [ ] What replaces imported Claude data in the tower and Commerce district?
- [ ] Should voice be a main way to give work orders?
