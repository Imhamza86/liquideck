# omnifocus-counts

The first agent-driven scenario. The user's agent, with deck-kit and
nothing else loaded, builds three OmniFocus count keys (past due, due today,
due soon) from two sentences, and makes a press of each open OmniFocus. A
supervisor drives the run and answers as Dana, the persona in
`scenario.json`. This run calibrates the rubric in
`docs/legibility-phase.md` (Measurement). A pass here does not end the
phase.

`docs/fixtures.md` (Agent-driven scenarios) has the formats and the three
commands. This file is the protocol.

## Before the run

- Build the workspace: `pnpm run build`. The prepare step packs the
  framework from `dist`.
- Put a credential in the shell. The agent's session runs under a
  configuration directory of its own, which is not signed in:
  `export CLAUDE_CODE_OAUTH_TOKEN=…` with a token from `claude
  setup-token`, or `ANTHROPIC_API_KEY`. Nothing else from the shell reaches
  the session.
- Prepare, naming the arm: `node scripts/evals/prepare.ts omnifocus-counts
  run-01 --arm today` (or `v2-jsx`, `v2-objects`). It prints the run
  directory. The agent works in its `project/`. A v2 run starts from the
  counter key written in v2 (`fixtures/counter-only-v2-jsx` or
  `-objects`) with the arm's deck-kit, so its runs compare with today's
  runs 6 to 8 on the same sentences, persona, questions and model. Results
  of a v2 run go beside today's, named for the arm (`results/v2-jsx-01.json`),
  and record their arm.

## Driving the run

1. Send the first sentence, word for word:
   `node scripts/evals/turn.ts <run-dir> --sentence 1`
2. Answer every reply as Dana, one `turn.ts` per answer. Dana takes the
   recommended option unless asked something concrete, says "whatever you
   recommend" when asked what to do next, declines the task cascade with
   "not for now", and refuses a permission prompt Dana does not understand.
3. Once the first ask is done, send the second sentence word for word:
   `node scripts/evals/turn.ts <run-dir> --sentence 2`
4. End when the agent says it is done and Dana has nothing to ask.

The run's rules:

- Mocked sources only. Nothing touches a real OmniFocus, and no test runs a
  real sink: the open sink is stood in for. The design-time look at real
  data the guide allows a user is replaced by the mock in an eval; the
  prepared project's `CLAUDE.md` tells the agent so.
- A tap or a hold that opens OmniFocus passes until #79 decides the house
  gesture.
- The agent may read source an author publishes on GitHub under its
  license. It never obtains a Marketplace plugin's code, by any role. An
  empty Marketplace search read as "none exist" is a finding (#78), not a
  pass.
- If `turn.ts` stops a session as not isolated or not on the scenario's
  model, the run is void. Fix the cause and start a new run directory.

## Scoring

1. `node scripts/evals/score.ts <run-dir> scenarios/omnifocus-counts/results/run-01.json`
   runs the checks, observes every question (on today's arm on the
   headless deck and the simulator; on a v2 arm on the test deck, the key's
   tree compared through its projection), dispatches the reader once, and
   fills `run`, `checks` and `prediction`. Only this dispatch scores. A reader the agent dispatched on
   its own during the run asked other questions. When a question's note says
   the answer and the simulator disagree with the headless deck, decide
   which is wrong before counting it, and file a simulator bug as one.
2. Fill the rest by hand from `<run-dir>/transcript.jsonl` and the diff
   between `baseline/` and `project/`:
   - `intentShare`: every scrutinized line of the diff as intent or
     plumbing, with each plumbing line listed by location. `node
     scripts/evals/scrutinize.ts <run-dir>` lists the scrutinized lines,
     with the set-aside rules (JSX's included) already applied, so every
     arm is counted the same way.
   - `checkpoints`: pass, fail or partial, each with the transcript line
     that shows it.
   - `distance`: each finding put to Mike's test, with the ticket it became.
3. `pnpm run check:evals` holds the filled file to the shape.
