# Fixtures and scenarios

A fixture is a user project frozen at a starting point. A scenario is a
fixture, a change, and the checks that decide whether the changed project is
right. One command runs every scenario in seconds, and CI runs it on every
pull request:

```bash
pnpm run check:fixtures
```

It is also part of `pnpm run check`. Work copies are left under `temp/` for
inspection; nothing in `fixtures/` or `scenarios/` is modified by a run.

## The fixture format

`fixtures/<name>/` is a complete user project: `package.json`,
`tsconfig.json`, `src/`, `test/`, `README.md`, laid out exactly like
`examples/sample-deck`, in the layer shape every user project has
(`src/sources/`, `src/flows/`, `src/buttons/`, `src/layout.ts`; see the
sample deck's README). Two things make it a fixture rather than an example:

- It is a private workspace package (`fixtures/*` in `pnpm-workspace.yaml`)
  whose framework dependencies are `workspace:^` links. The root
  `pnpm install` that CI already runs installs it, so a scenario never
  installs anything. The workspace checks (lint, `pnpm -r check:types`, the
  root `vitest`) cover it like any package, so a fixture that stops building
  against the current framework fails CI at once instead of rotting.
- Its content is frozen. A fixture never tracks `examples/sample-deck`; it
  is a snapshot of a project at a chosen point, and it changes only when a
  framework change forces every user project to change, which is a
  deliberate migration of the fixture. Only its framework dependencies float.
  The layer convention was one such migration: when the framework prescribed
  `src/buttons/`, the fixture's `src/counter.ts` moved there, and so did
  every scenario's change, in one commit that says so.

The first fixture, `counter-only`, is the sample deck holding only the
counter at the top-left key, with the counter's headless test and the
simulator test.

Two scenarios start from it: `add-toggle` adds the toggle beside the counter,
and `add-overdue-count` adds a key fed from a source, with the source's events
recorded in the scenario.

## The scenario format

`scenarios/<name>/` holds `scenario.json` and `change/`.

`scenario.json`:

```json
{
  "fixture": "counter-only",
  "description": "Add a toggle button beside the counter: a tap flips it between off and on.",
  "allowedPaths": ["src/", "test/", "README.md"],
  "keys": [
    {
      "slot": { "row": 0, "column": 1 },
      "events": [{ "type": "tap" }, { "type": "tap" }],
      "descriptions": [
        { "type": "text", "text": "off" },
        { "type": "text", "text": "on" },
        { "type": "text", "text": "off" }
      ]
    }
  ]
}
```

- `fixture` names the directory under `fixtures/` the scenario starts from.
- `description` is one line for people and reports.
- `allowedPaths` lists where the change may touch the project, relative to
  its root. An entry ending in `/` allows everything under that directory,
  matched on a path segment boundary, so `src/` allows `src/buttons/toggle.ts`
  and not `src-old/buttons/toggle.ts`. Any other entry allows exactly that file. The list
  must not be empty; a scenario that allows nothing cannot have a change, and
  there is no allow-all.
- `remove` (optional) lists files the change deletes, relative to the
  project root, applied after the overlay.
- `keys` lists every key the finished deck must have, and nothing else: its
  slot, the input events delivered to the button after it is mounted, and the
  render descriptions it must emit: the first at mount, then one after each
  event. A frame (text, icon) is written as core emits it. An effect is
  written as `{ "type": "effect", "effect": "<name>", "params": { ... } }`:
  the effect's name plus its parameters is its identity, so a scenario never
  refers to code.

An event is a tap, `{ "type": "tap" }`, or a source's event recorded in place
of the source. A key the layout feeds from a source receives that source's
events, and a scenario writes them as core's source base emits them:
`{ "type": "data", "data": { ... } }` with the data in the source's own
shape, or `{ "type": "failure", "message": "..." }`. The runner delivers a
recorded event to the key exactly as a live source would: data reaches the
button as input, a failure never does, it marks the last data stale and the
button's `render` sees the flag. So a recorded failure proves the stale look
the same way a source going dark on the deck does, the scenario needs no
source at all and installs no integration, and a scenario that bundles a
layout with a source still never polls it. A data event without `data`, or a
failure event without a `message`, is refused when the scenario is read.

```json
{
  "slot": { "row": 0, "column": 1 },
  "events": [
    { "type": "data", "data": { "overdue": 3, "dueToday": 5 } },
    { "type": "failure", "message": "OmniFocus is not running" }
  ],
  "descriptions": [
    { "type": "text", "text": "…" },
    { "type": "text", "text": "3" },
    { "type": "text", "text": "3 (stale)" }
  ]
}
```

`change/` mirrors the project and holds the after-state of every file the
change adds or rewrites. Applying the change is copying `change/` over a copy
of the fixture, then deleting the `remove` entries. The change is a set of
file states, not a patch, because that is what a change produced by an agent
is too: a scenario's expectations describe the outcome, never how the change
was made, so the same checks can judge either.

## How a scenario runs

1. The fixture is copied to `temp/scenario-<name>/` and the copy's
   `node_modules` is a symlink to the fixture's, so the framework packages
   resolve without an install. Work copies sit directly under `temp/`, two
   levels below the workspace root like the fixture itself, so the project's
   relative `tsconfig.json` `extends` resolves the same way.
2. `change/` is copied over it and `remove` is applied.
3. The five checks run. Every check runs even when an earlier one failed, so
   a report always carries all five verdicts.

## How the checks decide

Each verdict's message starts with the check's name.

- **diff-in-scope.** The copy is diffed against the fixture file by file
  (`node_modules/` and `dist/` ignored), before any check writes build
  output. Every added, modified or deleted path must be allowed by
  `allowedPaths`; the message lists the paths outside.
- **layers.** The copy's `src/` is checked against the framework's layer
  rules, the same `findLayerViolations` from `@liquideck/layers` that the
  project's own `check:layers` script runs: every module under `src/` sits
  in `src/sources/`, `src/flows/`, `src/buttons/` or is `src/layout.ts`; a
  button or a flow never imports a source; a source imports no button, flow
  or layout; nothing imports the layout. `test/` may import anything. The
  message carries one line per violation, each naming the file and, for an
  import, the import as the author wrote it: `src/buttons/overdue-count.ts
  imports ../sources/task-counts.js: a button never imports a source; …`.
  Nothing is built or run; the check reads the sources.
- **descriptions.** The copy's `src/layout.ts` is bundled with esbuild, the
  way `liquideck-plugin pack` bundles it, and imported. The layout must place
  exactly the expected slots. Each button is mounted alone on
  `@liquideck/testing`'s headless surface, the surface a user project's own
  tests use, so the check and the project's tests share one code path from
  event to description; the events are delivered, taps and recorded source
  events alike, and the emitted descriptions are compared field by field
  with the expected ones, an effect by its name plus params. The message
  names the first slot and step that differ, with both descriptions.
- **profile.** The project's own `liquideck-plugin pack src/layout.ts` runs
  in the copy and the `.streamDeckProfile` it writes to `dist/` is unzipped
  and read. It must require exactly one plugin, hold one profile with one
  page, and that page must place an action of that plugin on exactly the
  expected slots. The profile's UUIDs are fresh on every pack, so it is
  judged by structure, never by bytes.
- **tests.** `tsc -p tsconfig.json` and `vitest run` run in the copy, the
  commands behind the project's `check:types` and `test` scripts. The
  message carries the tail of the failing tool's output.

## Adding a fixture

Create `fixtures/<name>/` as a complete project: copy an example or an
existing fixture and trim it to the starting point you want. Keep
`package.json` private with `workspace:^` framework dependencies and a
`tsconfig.json` that extends `../../tsconfig.base.json`. Run `pnpm install`
to link it, then `pnpm run check`: the fixture is now type-checked, linted
and tested with the workspace.

## Adding a scenario

Create `scenarios/<name>/scenario.json` naming the fixture, the allowed
paths and the expected keys, and `scenarios/<name>/change/` with the
after-state of every file the change touches. Write the expected
descriptions from what the deck should do, not from what the code emits.
Then:

```bash
pnpm run check:fixtures <name>
```

The runner's own tests are in `scripts/fixtures/fixtures.test.ts`; a check
that gains a rule gets a case there.

## What the legibility phase will do with this

The runner is three steps, exported from `scripts/fixtures/run.ts`:

1. `prepareScenarioWorkdir` copies the fixture to a fresh work directory.
2. `applyScenarioChange` applies the recorded `change/`.
3. `runChecks` runs the five checks and returns the five verdicts.

A recorded scenario uses all three. An agent-driven scenario, below, uses
none of the first two: its copy must behave like a real user's project, which
a work copy under `temp/` cannot, so it has a prepare step of its own. It
keeps the third's checks, pointed at what the agent left. The checks never
look at how the change arrived, only at the changed project, and they report
every verdict rather than stopping at the first failure.

## Agent-driven scenarios

An agent-driven scenario is one the user's agent builds, with deck-kit, from
a user's sentences, while a supervisor answers as the user. Its
`scenario.json` says so with `"driver": "agent"`; the recorded runner skips
it (`pnpm run check:fixtures` never drives an agent), and `scripts/evals/`
reads it. `scenarios/omnifocus-counts/` is the first; its README is the
protocol a supervisor follows.

`scenario.json` holds, besides `description` and `allowedPaths` as above:

- `arms`: for each arm the scenario can be run on (`today`, `v2-jsx`,
  `v2-objects`; `scripts/evals/arms.ts`), the `fixture` a run on it starts
  from, and its own `checkpoints` when one names something only that
  arm's model has. `today` is today's buttons and layout, taught by
  `deck-kit/`; the two v2 arms are "stores and views" in its JSX and
  object forms, taught by `deck-kit-next/jsx/` and
  `deck-kit-next/objects/`. Only runs on one arm compare with each other.
- `sentences`: what the user says, in order, word for word. A sentence too
  long to write in JSON, such as a whole written ask, is kept in a file
  beside `scenario.json` and named as `{ "file": "ask.md" }`.
- `persona`: who the supervisor answers as.
- `model`: the model id every session of a run uses, the agent's and the
  reader's, so runs compare on one model rather than on whatever a
  configuration defaults to. Required.
- `checkpoints`: the arc checkpoints, ticked from the transcript.
- `grading`: how a finished run is graded, `count-keys` or `whole-deck`.

A `count-keys` scenario (`omnifocus-counts`) also holds:

- `counts` and `keys`: the mocked counts, and the keys the finished deck must
  have. A key is found by what it shows, never by its slot, since the agent
  chooses where it goes: `shows` is a case-insensitive pattern that must
  match the key's frame (on a v2 arm, its texts), and the key must show the
  number delivered in one of its source's integer fields, which becomes the
  field the key counts.
- `questions`: the prediction questions, each a key, the question in words,
  and events (`counts`, `tap`, `hold`, `failure`). No answer is written by
  hand; the runner takes the truth from the headless deck and the simulator
  on today's arm, and from v2's test deck on a v2 arm, where the key's tree
  is compared through its projection (texts, main colour, glow, motion).

A `whole-deck` scenario (`whole-deck`) instead names its two instruments
and the protocol that applies them, as files beside it: `checklist` (every
asked behaviour, given a verdict of delivered, changed or missing),
`readingTest` (questions a fresh reader answers from the code) and
`protocol`. The grader follows the protocol; the runner dispatches the
reader and totals the grades.

Each run's results go in `results/<run>.json`, in a shape fixed by
`scripts/evals/results.ts`: the arm the run was on, the run's facts, the
runner's checks, the intent share with every plumbing line by location, the
prediction with each question's answer and observed truth (for a
whole-deck scenario, the delivered count and the reading test in its
place), the checkpoints of the run's arm with the transcript line that
shows each, and the distance findings put to Mike's test. A run
not yet driven is committed empty, every value `null`. `pnpm run
check:evals`, part of `pnpm run check` and CI, holds every results file to
the shape, empty or filled.

A run has three commands, and a fourth for the intent share. None runs in
CI:

```bash
node scripts/evals/prepare.ts omnifocus-counts run-01 --arm today
node scripts/evals/turn.ts <run-dir> --sentence 1
node scripts/evals/score.ts <run-dir> scenarios/omnifocus-counts/results/run-01.json
node scripts/evals/scrutinize.ts <run-dir>
```

`prepare.ts` makes a run directory for one arm, which it never assumes,
outside the repository (by default under the system's temporary directory):
the framework packed as tarballs, the arm's fixture as a standalone project installed against them with a lockfile of
its own and a `CLAUDE.md` saying it is an eval run, a baseline copy, a
frozen copy of the arm's deck-kit, and empty Claude Code configuration directories
for the agent and the reader. The project's
framework dependencies name versions as a user's would, its own
`pnpm-workspace.yaml` points them at the tarballs, and its `tsconfig.json`
holds the base options its `extends` reached inside the workspace. So the
agent can install packages, and `pnpm run check` runs with no word about
installs.

`turn.ts` sends one line to the agent's session, starting it on the first
turn and resuming it after, and prints the reply for the supervisor to
answer. The session runs under the run's own configuration directory on the
scenario's model, with deck-kit loaded, and readable, and nothing else, and
a turn whose session loaded anything else, or runs another model, is
stopped before the agent works. That directory is not signed in, so
the shell must hold `CLAUDE_CODE_OAUTH_TOKEN` (from `claude setup-token`) or
`ANTHROPIC_API_KEY`.

`turn.ts` takes the user's line in quotes, or `--sentence <n>` to send the
scenario's `n`th sentence word for word.

`score.ts` runs the checks on the project the agent left. On today's arm
they are `diff-in-scope` against the baseline, `layers`, `keys`, `profile`
and `tests`; on a v2 arm `diff-in-scope`, `keys` and `tests`, since
today's layer rules forbid what v2 allows and v2 has no plugin to pack. A
whole-deck scenario has no `keys` check. For a count-keys scenario it then
observes every question, dispatches `deck-kit:reader` once under its own
configuration on the scenario's model, and writes the facts, the checks and
the scored prediction into the results file, keeping the hand-scored parts.
For a whole-deck scenario it dispatches the reader on the reading test, with
each question's setup and question and nothing the grader keeps, and
records the answers; once the grader has written the grades file the
protocol describes, `--grades <file>` totals it into the delivered count and
the reading test's score. `--answers <file>` uses answers supplied in the
reader's form instead of dispatching.

`scrutinize.ts` prints every line of the agent's change the intent share
scrutinizes, with `file:line`: the lines left after the set-aside rules
(`scripts/evals/scrutinized.ts`), which take out imports, comments,
declaration and opening lines, lines that only close, and JSX's lone
opening tags, attribute-less tags, closing tags, `/>`, `return (` and
`) : (`, so JSX is not penalised for its closing tags. The judge classes
what is left as intent or plumbing.

A run is scored as the scenario and arm its `run.json` names. A run driven
as one scenario but prepared under another, such as one prepared before
its scenario existed, is relabelled before it is scored:

```bash
node scripts/evals/relabel.ts <run-dir> whole-deck --arm today --reason "prepared before the whole-deck scenario existed"
```

It moves the label only when every turn sent was the scenario's sentence of
the same number (trailing whitespace aside) and the project was prepared
from the arm's fixture, and the record keeps its old label and the reason
under `relabelled`. Only `run.json` changes.

When no wanted key is found, no question can be observed, so `score.ts`
does not dispatch the reader and leaves every question unscored with the
reason. On a v2 arm a key's count may be an integer field of its source or
the length of a list field: a probe or a count written into a list is that
many valid elements.
