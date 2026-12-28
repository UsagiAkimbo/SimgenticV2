# Simgentic 0.2 build plan: the School

Prepared by Ada (builder) with Claude (manager), Dec 28, 2026. Each step is one work order. Claude builds; Ada tracks; Mr. Pena approves at the counter.

## Scope
**In 0.2:** a school building on the lot, K-12 exams in four subjects, report cards, diplomas that unlock trust rung 2, and a thin College ("Study this" turns a document into lessons and a quiz).
**Out (0.3 or later):** public data sources for College, degrees, the Vocational school (OctoPusAI finished in TensorFlow.js), model uploads, grad school fine-tuning, a second lot, the town.

## Hard limits (every step)
- 60 FPS on a mid-range phone at medium quality; new geometry is merged per material and has a low-quality fallback.
- Original names, icons and art; nothing from any commercial game's look.
- Every Claude call shows on the funds counter; an exam shows its call cost before it starts.
- No check is loosened and no approval skipped by anything school-related.

## Steps

### 1. School building on the lot
- **Files:** js/world.js (new #school() builder, blockers), js/data.js (SCHOOL rooms: classroom, exam hall), js/props.js (school desk, exam table, diploma frame, chalkboard).
- **Checks:** fits between the pond and the east fence with a path from the office; adds at most 25 draw calls per pass at medium; low quality drops its decor; agents path into it with no stuck spots.

### 2. Exam stage in the pipeline
- **Files:** js/orders.js (order type "exam": fixed question set, answer at the school desk, grade at the exam table with the independent reviewer), js/data.js (exam stages), js/agents3d.js (decide() routes exam orders to the school).
- **Checks:** an exam is a work order with fixed checks; the reviewer never sees the agent's working; grades are per question with a reason; failed exams can be retaken only after a study session.

### 3. Question banks and rubrics
- **Files:** new js/exams.js (4 subjects × 12 questions, each with a pass-or-fail rubric), docs/exams.md (human-readable copy).
- **Checks:** Reading, Math, Research and Safety each have 12 questions; every question has a rubric a reviewer can grade pass or fail; Safety covers approvals, passwords and scams; no question needs the open web unless the research terminal is present.

### 4. Report cards and diplomas
- **Files:** js/ui.js (Report card panel, School tab in agent details), js/store.js (collection "grades"), js/manager.js (commands "exam" and "grade" for managers), MANAGER.md.
- **Checks:** pass mark 80% per subject; a diploma needs all four; the diploma appears as a framed object in the agent's room and a badge on its portrait; Promote is suggested only with a diploma (Mr. Pena decides whether it is required).

### 5. Thin College: "Study this"
- **Files:** js/orders.js (order type "study": document → lessons, glossary, 10-question quiz), js/ui.js (Study button on each shelf document), js/data.js (knowledge kind "lesson").
- **Checks:** a lesson cites only the source document; the quiz is graded by the reviewer; the reviewer rejects any lesson that would loosen a check or skip an approval; Memory need rises when lessons pass.

### 6. Sound, labels and feel
- **Files:** js/audio.js (school bell, page turn, stamp), js/main.js (labels "Taking an exam", "Grading"), css/style.css.
- **Checks:** new sounds are procedural and quiet; labels follow the stage; no frame drop when a class of two agents is in session.

### 7. Measure and ship
- **Files:** js/main.js (FPS readout gains a 30-second average for phone tests), README.md and MANAGER.md (new collections and commands), then a republish of the page and the zip in /mnt/project-files/simgentic/.
- **Checks:** 60 FPS held at medium on a phone with both agents in the school; the zip runs from a static server with an API key; the manager guide documents the new collections and commands.

## Status (Dec 28)
Steps 1 to 6 are built; step 7 measured what can be measured without a phone (see README). Steps 2 to 7 were run as work orders by five agents: Ada (exam stage), Rosa (question banks; sound and labels), Theo (report cards and diplomas), Ines (thin College) and Kai (measure and ship).

## Order of work
1 → 2 → 3 run in sequence (the exam stage needs the building and the banks). 4 and 5 can run side by side after 3. 6 follows 4. 7 is last.

## Questions only Mr. Pena can answer
1. Is a diploma required before promotion to rung 2, or only recommended? **Answered Dec 28: recommended, not required.**
2. One school building with two rooms, or a small campus (needs a bigger lot)? **Answered: one building, two rooms.**
3. Which public data sources should College read first in 0.3?
