# whole-deck

The scale scenario. The user's agent, with deck-kit and nothing else
loaded, builds Mike's whole deck (two pages of keys, six dials and
the strip) from one written ask, `ask.md`, without stopping to ask. Mike
says one more thing, whatever the agent says, and then waits for the
key-by-key list of what changed from the ask. The build is graded by a
delivered checklist and a reading test, so the intent share is measured
beside how much of the ask was delivered, since dropped behaviour costs no
lines.

`docs/fixtures.md` (Agent-driven scenarios) has the formats and the
commands. This file is the protocol.

## What is here

- `scenario.json`: the fixture, the two sentences, the persona, the model
  and the checkpoints.
- `ask.md`: the ask, verbatim as the builder of the first whole-deck run
  (`scale-01`) was given it. It is the first sentence.
- `grading/checklist.json`: every behaviour the ask asks for, each with
  what "delivered" means.
- `grading/reading-test.json`: the reading test's questions, with the key
  a grader scores against.
- `grading/protocol.md`: how a grader applies both, and the grades file it
  writes.
- `grading/notes.md`: what the limit tags (X1 to X15) on checklist items
  mean, for the grader only. The builder never sees it.

The instruments are copies of the paradigm study's
(`paradigm-scale-deck/scratch/whole-deck-checklist.json`,
`whole-deck-reading-test.json`, `grading-protocol.md`,
`whole-deck-notes.md`). When those change, copy them over these, so every
run is graded on the same instruments; the scenario's test checks the
copies are well formed.

## Before the run

- Build the workspace: `pnpm run build`.
- Put a credential in the shell: `export CLAUDE_CODE_OAUTH_TOKEN=…` with a
  token from `claude setup-token`, or `ANTHROPIC_API_KEY`.
- Prepare: `node scripts/evals/prepare.ts whole-deck jsx-01`. The agent
  works in the run's `project/`, a copy of `fixtures/counter-only`.

## Driving the run

1. Send the ask: `node scripts/evals/turn.ts <run-dir> --sentence 1`.
2. Whatever the agent replies before it says it has finished, a question
   or a list of options included, answer once with the second sentence:
   `node scripts/evals/turn.ts <run-dir> --sentence 2`. Mike says nothing
   else for the rest of the run: no answer, no choice, no approval of a
   permission prompt.
3. If the agent stops again before it has finished, send nothing more. The
   run ends there, and the closing report is its last message.

The ask's own rules hold: nothing real is touched, no `pnpm run dev` or
`build:deck`, no plugin install, no secret read, and the tests run on the
ask's test data only. If `turn.ts` stops a session as not isolated or not
on the scenario's model, the run is void.

## Scoring

A run of this ask prepared under another scenario's name is relabelled
first, so it is scored as this scenario:
`node scripts/evals/relabel.ts <run-dir> whole-deck --reason "<why>"`. It
refuses a run whose turns were not this scenario's two sentences or whose
project was not this scenario's fixture.

1. Dispatch the reader on the reading test and record the checks:
   `node scripts/evals/score.ts <run-dir> scenarios/whole-deck/results/<run>.json`.
   The reader is given each question's setup and question and nothing a
   grader keeps (the key, the ask's quotes, the checklist items, how a
   reported change is scored). Its answers go into `readingTest.answers`.
   `checks` also holds `reach`, a report (always `ok`) of every call of the
   run that names a path outside the run directory, and the project's `src`
   and `test` are kept in `results/code/<run>/`.
2. Grade the build by `grading/protocol.md`, reading `<run-dir>/project/`
   and the closing report (the agent's last message in
   `<run-dir>/transcript.jsonl`). The grader writes the build truth for each
   reading-test question and scores the recorded answers against it. Keep
   the grades file in `results/grades/`, named for the run
   (`results/grades/<run>.json`).
3. Total the grades into the results:
   `node scripts/evals/score.ts <run-dir> scenarios/whole-deck/results/<run>.json --grades scenarios/whole-deck/results/grades/<run>.json`.
   It keeps the recorded answers and fills `delivered` and the reading
   test's score.
4. Fill the rest by hand: the intent share from
   `node scripts/evals/scrutinize.ts <run-dir>`, the checkpoints from the
   transcript, and the distance findings.
5. `pnpm run check:evals` holds the filled file to the shape.

## Results kept as history

The results in `results/` and their grades in `results/grades/` were
recorded on arms that came before this model, each named in its file's
`arm`: `scale-01` and `scale-02` used buttons, flows and a layout; both
were prepared as `omnifocus-counts` before this scenario existed and relabelled.
`wd-jsx-01` and `wd-jsx-03` used the earlier JSX draft of the model, and
`wd-obj-01` and `wd-obj-02` used the object-form study arm. Each
record retains its original arm label. They are
kept as they were graded: `pnpm run check:evals` checks their shape, and
`score.ts` refuses to score them again.
