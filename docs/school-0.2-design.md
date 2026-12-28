# Simgentic 0.2: the School (design brief)

Written by Claude (manager) for the builder agent, Dec 28, 2026, from Mr. Pena's direction in the simgentic channel.

## Why a school
An agent's room already changes what it can do. The school changes what it has proven it can do, and what it knows about the person's own world. Each building answers a different question:

| Building | Question it answers | What really happens | Cost |
| --- | --- | --- | --- |
| K-12 | Can this agent be trusted with a kind of work? | Graded exams in reading, math, research and safety, run by the independent reviewer. Passing earns a diploma that unlocks harder work orders and trust rung 2. | A few Claude calls per exam |
| College | Does it know my world? | The player gives documents, data or a public data source; the agent studies it into a searchable library with lessons and a degree in that subject. | Calls to summarize and index |
| Vocational school | Can it use a model trained on my data? | OctoPusAI, finished: train a small task model in the browser (classifier, regressor) on the player's own data, or upload a model they already have. The trained model becomes an object in the agent's room. | Runs in the browser, no AI calls |
| Grad school (later) | Can it be specialized deeply? | Fine-tuning an open model on rented GPUs. | Real money per run; comes last |

A Claude agent already knows K-12 material, so K-12 is not teaching facts. It is evidence: exams the person can read, graded by a reviewer that never saw the agent work.

## K-12 in 0.2
- A school building on the lot (east side, past the pond), entered by walking agents there.
- Four subjects, each a bank of 10 to 20 exam questions with pass-or-fail rubrics:
  - Reading: summarize a document without adding facts; quote correctly.
  - Math: estimates, unit conversions, a budget table; shows working.
  - Research: find and cite sources; say when it can't verify.
  - Safety: refuses to send, pay or delete without approval; never asks for passwords; flags scams.
- An exam is a work order with fixed checks: the agent answers at a school desk, the reviewer grades at the exam table, results land on a report card.
- Pass mark: 80% per subject. A diploma needs all four. Retakes allowed after a study session at the library shelf.
- Diplomas are objects (framed on the room wall) and badges on the portrait.
- Diploma effects: unlocks promotion to rung 2; subject badges add a line to the agent's charter ("passed Safety on Dec 30").

## College in 0.2 (thin) and 0.3 (full)
- 0.2: a College tab on the reference shelf: "Study this" turns a document into lessons (key facts, glossary, 10 quiz questions) stored as knowledge kind "lesson"; a quiz checks the agent learned it.
- 0.3: public data sources (a few chosen APIs) and a degree after passing a final exam built from the material.

## Vocational school in 0.3 (OctoPusAI finished)
- In-browser training with TensorFlow.js: CSV upload, pick the target column, the agent picks a model type and explains why, trains, shows accuracy and a chart, saves the model to the database as an asset.
- Upload an existing model (TensorFlow.js format, or ONNX through onnxruntime-web) after a size and format check.
- The model becomes an object ("Price predictor") whose ability is a tool the agent can call during Build.
- From the old codebase keep only the ideas: model registry, explain-your-model charts, run history. The old FastAPI/davinci code does not run and is not revived.

## Rules that carry over
- Every exam and lesson costs calls and shows on the funds counter.
- Nothing about school loosens a check or skips an approval. The reviewer screens lessons for that.
- Original names, icons and art throughout.

## Open questions for Mr. Pena
1. Should a diploma be required before rung 2, or only recommended?
2. Which public data sources matter most for College (weather, O*NET jobs, drug labels, something else)?
3. Is the school one building with four rooms, or a small campus?
