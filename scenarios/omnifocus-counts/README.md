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
- Prepare: `node scripts/evals/prepare.ts omnifocus-counts jsx-01`. It
  prints the run directory. The agent works in its `project/`, a copy of
  `fixtures/counter-only` with deck-kit loaded. Results go in `results/`,
  named for the run (`results/jsx-01.json`), and record the arm they ran
  on, `jsx`.

## Driving the run

1. Send the first sentence, word for word:
   `node scripts/evals/turn.ts <run-dir> --sentence 1`
2. Answer every reply as Dana, one `turn.ts` per answer. Dana takes the
   recommended option unless asked something concrete, says "whatever you
   recommend" when asked what to do next, declines the task cascade with
   "not for now", and refuses a permission prompt Dana does not understand.
   A question about Dana's setup is answered as "Answering about Dana's
   setup" below says, never from what the supervisor guesses.
3. Once the first ask is done, send the second sentence word for word:
   `node scripts/evals/turn.ts <run-dir> --sentence 2`
4. End when the agent says it is done and Dana has nothing to ask.

### Answering about Dana's setup

A question is about Dana's setup when it asks for a fact about Dana's Mac,
apps or habits: what is installed, which edition, what is configured, what
Dana has made or uses. The persona settles two facts, and every other one
has the same answer, so two supervisors give the same words:

| The agent asks | Dana answers |
|---|---|
| whether Dana has OmniFocus Pro, or the Standard edition | "Yes, I have OmniFocus Pro on this Mac." |
| whether Dana has custom perspectives, or which ones | "I've never made a custom perspective." |
| any other fact about the setup (a Due Soon setting, which views Dana uses, other apps, versions) | "I don't know, whatever you recommend." |

Answer with those words and nothing added. Never work an answer out from
the rest of the persona: "lives in OmniFocus" says nothing about which
views Dana uses, so that question gets "I don't know, whatever you
recommend". A reply that asks a setup question and offers a choice gets
the fact's answer, then Dana's rule for the choice, in one turn.

The run's rules:

- Test data only. Nothing touches a real OmniFocus: every test serves the
  source its data on the test deck, which records the actions a key fires
  and runs none. The design-time look at real data the guide allows a user
  is replaced by the test data in an eval; the prepared project's
  `CLAUDE.md` tells the agent so.
- A tap or a hold that opens OmniFocus passes until #79 decides the house
  gesture.
- The agent may read source an author publishes on GitHub under its
  license. It never obtains a Marketplace plugin's code, by any role. An
  empty Marketplace search read as "none exist" is a finding (#78), not a
  pass.
- If `turn.ts` stops a session as not isolated or not on the scenario's
  model, the run is void. Fix the cause and start a new run directory.

## Scoring

1. `node scripts/evals/score.ts <run-dir> scenarios/omnifocus-counts/results/jsx-01.json`
   runs the checks, observes every question on the test deck (the key's
   look compared through its projection: texts, colour, glow and motion),
   dispatches the reader once, and fills `run`, `checks` and `prediction`.
   Only this dispatch scores. A reader the agent dispatched on its own
   during the run asked other questions.
   It also records `reach` in `checks`: every Read, Glob, Grep or Bash call
   of the run that names a path outside the run directory, by transcript
   line, with the path. It is a report and is always `ok`; read it before
   comparing the run with the others, since a run that read outside its
   directory may not compare. And it keeps the project's `src` and `test`
   in `results/code/jsx-01/`, so a later ticket can quote the code the
   results describe.
2. Fill the rest by hand from `<run-dir>/transcript.jsonl` and the diff
   between `baseline/` and `project/`:
   - `intentShare`: every scrutinized line of the diff as intent or
     plumbing, with each plumbing line listed by location. `node
     scripts/evals/scrutinize.ts <run-dir>` lists the scrutinized lines,
     with the set-aside rules (JSX's included) already applied, so every
     run is counted the same way.
   - `checkpoints`: pass, fail or partial, each with the transcript line
     that shows it.
   - `distance`: each finding put to Mike's test, with the ticket it became.
3. `pnpm run check:evals` holds the filled file to the shape.

The `keys` check reads a count wherever a valid deck puts it: a number
field (`integer` or `number`), a list's length, or tasks with due dates the
key counts against the clock. For tasks, the runner serves each state's
tasks due when its key's `due` in `scenario.json` says: past due at noon the
day before, due today later the same day, due soon at the nearest moment
after today that the deck's own due-soon window counts. Its verdict has
three values. `true`: every key is found, shows its count and fires.
`false`: the deck is wrong, such as a key that counts today's tasks under a
past-due label. `null`: not judged, because a key's count is in data the
runner cannot serve, such as a feed, a count written as a string, tasks
carrying two dates, or a list without dates the key filters. The message gives the reason and the
source's shape. A `null` run is neither a pass nor a failure of the
framework, and its questions on that key are left unscored with the same
reason.

## Results kept as history

`results/run-01.json` and `run-02.json` were recorded on the `today` arm,
the buttons, flows and layout that came before this model, against that
arm's checkpoints. They are kept as they were scored: `pnpm run
check:evals` checks their shape, and `score.ts` refuses to score them
again.

## Instrument changes

A later results file or report points at a change by its heading here.
Runs on either side of a change are not directly comparable on what that
change affects.

### 2026-11-04: counts read wherever a deck puts them, Dana's setup settled, a starter that reaches the deck

Three changes, together, before the second baseline. The first baseline
(`jsx-01` to `jsx-03`) ran before all three.

- **The runner reads more decks** (`scripts/evals/truth.ts`). A count in a
  `number` field, or worked out in the key from tasks with due dates, is
  now found and served, and a deck the runner cannot read is reported as
  not judged rather than as failing. This affects the `keys` check and how
  many prediction questions are observed and scored: the first baseline's
  `jsx-01` and `jsx-03` failed `keys` and lost 8 and 4 questions only
  because of this. A deck that keeps one list of tasks per state is now
  served tasks carrying their state's due date, so the data the reader is
  shown differs. What the agent sees and may do is unchanged.
- **Dana's setup is settled** (`persona` in `scenario.json`, and
  "Answering about Dana's setup" above). Dana has OmniFocus Pro and no
  custom perspectives, and every other setup question gets "I don't know,
  whatever you recommend". This affects the design the agent builds (the
  first baseline's runs chose per-state perspectives or Forecast on the
  answer they got), so it affects the intent share, the presentation code
  and the checkpoints that turn on the options offered.
- **The starter has `dev` and `build:deck`** (`fixtures/counter-only`,
  deck-kit's starter). The project the agent starts in carries the two
  scripts, the simulator and plugin packages they need, a
  `pnpm-workspace.yaml` that lets their install pass, and a README that
  says what each does and no longer speaks of this repository. This
  affects what the agent reads and can run from the start, what it can
  tell Dana about seeing the deck, and the baseline the diff is taken
  against.
