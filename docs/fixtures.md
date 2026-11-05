# Fixtures and scenarios

A fixture is a user project frozen at a starting point. A scenario is a
fixture, a change, and the checks that decide whether the changed project is
right. One command runs every recorded scenario in seconds, and CI runs it
on every pull request:

```bash
pnpm run check:fixtures
```

It is also part of `pnpm run check`. Work copies are left under `temp/` for
inspection; nothing in `fixtures/` or `scenarios/` is modified by a run.

## The fixture format

`fixtures/<name>/` is a complete user project: `package.json`,
`tsconfig.json`, `src/`, `test/`, `README.md`, in the places every user
project has (`src/sources/`, `src/state/`, `src/keys/`, `src/roles.ts`,
`src/style.ts` and `src/deck.ts`; see deck-kit's `the-model` skill). Its
`tsconfig.json` sets `"jsx": "react-jsx"` and `"jsxImportSource":
"@liquideck/core"`, so a file that draws ends in `.tsx`. Two things
make it a fixture rather than an example:

- It is a private workspace package (`fixtures/*` in `pnpm-workspace.yaml`)
  whose framework dependencies are `workspace:^` links. The root
  `pnpm install` that CI already runs installs it, so a scenario never
  installs anything. The workspace checks (lint, `pnpm -r check:types`, the
  root `vitest`) cover it like any package, so a fixture that stops building
  against the current framework fails CI at once instead of rotting.
- Its content is frozen. A fixture never tracks `examples/sample-deck`; it
  is a snapshot of a project at a chosen point, and it changes only when a
  framework change forces every user project to change, which is a
  deliberate migration of the fixture and of every scenario's change, in one
  commit that says so. Only its framework dependencies float.

The fixture, `counter-only`, holds one key, the counter, on the top-left key
of its one page, with its test on the test deck. It is also the starter a
user's project begins as: `pnpm run fix:starter` writes it, made standalone
(its framework dependencies named by version, the base `tsconfig.json`
options folded in, and the workspace's `allowBuilds` in a
`pnpm-workspace.yaml` of its own, since pnpm reads it nowhere else), into
deck-kit's `skills/start-a-project/starter/`, and `pnpm run
check:starter` fails when that copy differs, so a migration of the fixture
is a migration of the starter in the same commit. Every eval run starts from
it, and two recorded scenarios change it: `add-toggle` adds a toggle beside
the counter, and `add-overdue-count` adds a key that reads a source, with
the source's reports recorded in the scenario.

## The scenario format

`scenarios/<name>/` holds `scenario.json` and `change/`.

`scenario.json`:

```json
{
  "fixture": "counter-only",
  "description": "Add a toggle key beside the counter: a tap flips it between off and on.",
  "allowedPaths": ["src/", "test/", "README.md"],
  "keys": [
    {
      "slot": { "row": 0, "column": 1 },
      "events": [{ "type": "tap" }, { "type": "tap" }],
      "shows": [{ "texts": ["off"] }, { "texts": ["on"] }, { "texts": ["off"] }]
    }
  ]
}
```

- `fixture` names the directory under `fixtures/` the scenario starts from.
- `description` is one line for people and reports.
- `allowedPaths` lists where the change may touch the project, relative to
  its root. An entry ending in `/` allows everything under that directory,
  matched on a path segment boundary, so `src/` allows
  `src/keys/toggle.tsx` and not `src-old/keys/toggle.tsx`. Any other entry
  allows exactly that file. The list must not be empty; a scenario that
  allows nothing cannot have a change, and there is no allow-all.
- `remove` (optional) lists files the change deletes, relative to the
  project root, applied after the overlay.
- `keys` lists every key the deck must have on the page it starts on, and
  nothing else: its slot, the events that happen after the deck starts,
  what the key shows (the first when the deck starts, then one after each
  event), and, optionally, `fired`, every action fired over the events, in
  order (nothing, when it is left out). A date in a payload is written
  `{ "$date": "2026-11-03T17:00:00.000Z" }`, its ISO string in UTC, so it is
  not read as a string of the same moment.

What a key shows is written as its projection, as much as the design says:
`texts` (the text of every `text` element, in order), `color` (the main
colour, as hex, or `null` for none), `glow` (0 dim to 1 lit) and `moves`
(the outermost animation's `period`, `start` and `duration`, or `null` when
still). A field left out is not compared, so a scenario states what its
design says and no more; `null` in place of a look is a blank key. A look
that states nothing, or a field the projection does not have, is refused
when the scenario is read. A scenario never names the project's code.

An event is a press of the key, `{ "type": "tap" }` or `{ "type": "hold" }`,
or a source's report, recorded in place of the source:
`{ "type": "serve", "source": "<name>", "data": { ... } }` with the data in
the source's own shape, or `{ "type": "fail", "source": "<name>",
"message": "..." }`. A source is named by the `name` it was defined with.
The runner delivers a report through the test deck: a serve becomes what
the source's fetches answer, and a fail makes them fail, so the deck keeps
the last data and marks it stale. The runner then replugs the test deck,
which fetches every source at once, so the deck shows the report without
the clock moving. So a recorded failure proves the stale look the way a
source going dark on the deck does; the scenario installs no integration,
and every fetch is answered by the test deck, never by the source's own
fetch.
Served data is JSON, so a source whose shape holds a date cannot be served
one by a recorded scenario; test that in the project's own tests. A serve
without its `data` or `source`, or a fail without its `message`, is refused
when the scenario is read.

```json
{
  "slot": { "row": 0, "column": 1 },
  "events": [
    { "type": "serve", "source": "task-counts", "data": { "overdue": 3, "dueToday": 5 } },
    { "type": "fail", "source": "task-counts", "message": "OmniFocus is not running" }
  ],
  "shows": [{ "texts": ["…"] }, { "texts": ["3"] }, { "texts": ["3 (stale)"] }]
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
   `node_modules` is a directory of its own holding a symlink to each
   package the fixture has installed, so the framework packages resolve
   without an install and whatever a run writes there (a test runner's
   cache) stays in the copy. A recorded change may not name a path inside
   `node_modules`, in `change/` or in `remove`: applying it fails before
   anything is written. Work copies sit directly under `temp/`, two
   levels below the workspace root like the fixture itself, so the project's
   relative `tsconfig.json` `extends` resolves the same way.
2. `change/` is copied over it and `remove` is applied.
3. The four checks run. Every check runs even when an earlier one failed,
   so a report always carries all four verdicts.

## How the checks decide

Each verdict's message starts with the check's name.

- **diff-in-scope.** The copy is diffed against the fixture file by file
  (`node_modules/` and `dist/` ignored), before anything is bundled or
  built. Every added, modified or deleted path must be allowed by
  `allowedPaths`; the message lists the paths outside.
- **places.** The copy's `src/` is checked against the model's places by
  `checkPlaces` from `@liquideck/testing`, the check the project's own
  `check:places` script runs (`liquideck-testing places`). Every module
  must sit in a place, a source must import nothing the designer writes,
  the functions of `@liquideck/core` that make a part of the deck
  (`defineSource`, `defineActions`, `key`, `state`, `defineDeck` and the
  rest) must be imported in the place that holds what they make, and
  only a module in `src/sources/` may import `child_process`, `http`,
  `https` or `http2` as a value, or call `fetch` by that name. The
  message lists each violation with its file and line, the rule, and
  where the thing belongs.
- **keys.** The copy's `src/deck.ts` is bundled with esbuild together with
  every module under `src/` and the project's own `startDeck` and
  `projectTree`, so the deck runs on the framework the project installed
  (`scripts/fixtures/deck.ts`). The deck is started on the test deck at a
  fixed time with no data, and every key on the page it starts on that the
  scenario does not expect must be blank. Each expected key is then judged
  on a deck of its own, started the same way: its look when the deck starts
  and after each event, compared through its projection field by field, and
  then every action it fired, compared as JSON. The message names the first
  slot and step that differ, with both looks.
- **tests.** `tsc -p tsconfig.json` and `vitest run` run in the copy, the
  commands behind the project's `check:types` and `test` scripts. The
  message carries the tail of the failing tool's output.

## Adding a fixture

Create `fixtures/<name>/` as a complete project: copy an existing fixture
and trim it to the starting point you want. Keep `package.json` private with
`workspace:^` framework dependencies and a `tsconfig.json` that extends
`../../tsconfig.base.json` and sets the JSX options above. Run
`pnpm install` to link it, then `pnpm run check`: the fixture is now
type-checked, linted and tested with the workspace.

## Adding a scenario

Create `scenarios/<name>/scenario.json` naming the fixture, the allowed
paths and the expected keys, and `scenarios/<name>/change/` with the
after-state of every file the change touches. Write each expected look from
what the design says the key should show, not from what the code draws.
Then:

```bash
pnpm run check:fixtures <name>
```

The runner's own tests are in `scripts/fixtures/fixtures.test.ts`; a check
that gains a rule gets a case there.

## The runner's three steps

The runner is three steps, exported from `scripts/fixtures/run.ts`:

1. `prepareScenarioWorkdir` copies the fixture to a fresh work directory.
2. `applyScenarioChange` applies the recorded `change/`.
3. `runChecks` runs the four checks and returns the four verdicts.

A recorded scenario uses all three. An agent-driven scenario, below, uses
none of the first two: its copy must behave like a real user's project,
which a work copy under `temp/` cannot, so it has a prepare step of its own.
It keeps the third's `diff-in-scope`, `places` and `tests`, pointed at what the agent
left, with a `keys` check of its own. The checks never look at how the
change arrived, only at the changed project, and they report every verdict
rather than stopping at the first failure.

## Agent-driven scenarios

An agent-driven scenario is one the user's agent builds, with deck-kit, from
a user's sentences, while a supervisor answers as the user. Its
`scenario.json` says so with `"driver": "agent"`; the recorded runner skips
it (`pnpm run check:fixtures` never drives an agent), and `scripts/evals/`
reads it. `scenarios/omnifocus-counts/` is the first; its README is the
protocol a supervisor follows.

`scenario.json` holds, besides `fixture`, `description` and `allowedPaths`
as above:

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

- `counts` and `keys`: the counts the app reports in a test, and the keys
  the finished deck must have. A key is found by what it shows, never by
  its slot, since the agent chooses where it goes: `shows` is a
  case-insensitive pattern one of the key's texts must match, and the key
  must show a count served in its source's own shape: a number field
  (`integer` or `number`), a list's length, or the items of a list whose
  items carry a date, which the key counts by when they are due. A key's
  `due` (`past`, `today` or `soon`) says when an item of its state is due,
  so the runner can serve such a list (see below).
- `questions`: the prediction questions, each a key, the question in words,
  and events (`counts`, `tap`, `hold`, `failure`). No answer is written by
  hand; the runner takes the truth from the test deck, comparing the key's
  look through its projection (texts, main colour, glow, motion) and the
  actions it fired.

A `whole-deck` scenario (`whole-deck`) instead names its two instruments
and the protocol that applies them, as files beside it: `checklist` (every
asked behaviour, given a verdict of delivered, changed or missing),
`readingTest` (questions a fresh reader answers from the code) and
`protocol`. The grader follows the protocol; the runner dispatches the
reader and totals the grades.

Each run's results go in `results/<run>.json`, in a shape fixed by
`scripts/evals/results.ts`: the arm the run was on, the run's facts, the
runner's checks (the `reach` report among them), the intent share with every plumbing line by location, the
prediction with each question's answer and observed truth (for a
whole-deck scenario, the delivered count and the reading test in its
place), the checkpoints with the transcript line that shows each, and the
distance findings put to Mike's test. A run not yet driven is committed
empty, every value `null`. `pnpm run check:evals`, part of `pnpm run check`
and CI, holds every results file to the shape, empty or filled.

Every run is on one arm, `jsx`: decks written in JSX on this model, taught
by `deck-kit/` (`scripts/evals/arms.ts`). Results recorded before it name
the arm they ran on and are kept as history: `check:evals` checks their shape, but not their checkpoints, which
were that arm's, and `score.ts` refuses to score them again.

A run has three commands, and a fourth for the intent share. None runs in
CI:

```bash
node scripts/evals/prepare.ts omnifocus-counts jsx-01
node scripts/evals/turn.ts <run-dir> --sentence 1
node scripts/evals/score.ts <run-dir> scenarios/omnifocus-counts/results/jsx-01.json
node scripts/evals/scrutinize.ts <run-dir>
```

`prepare.ts` makes a run directory outside the repository (by default
under the system's temporary directory): the framework packed as tarballs,
the scenario's fixture as a standalone project, made by the function that
makes deck-kit's starter (`scripts/starter/starter.ts`), installed against them with
a lockfile of its own (and no instruction file of the run's own, since nothing the agent reads may say it is measured), a
baseline copy, a frozen copy of deck-kit, and empty Claude Code
configuration directories for the agent and the reader. The project's
framework dependencies name versions as a user's would, its own
`pnpm-workspace.yaml` points them at the tarballs above the starter's own
settings, and its `tsconfig.json`
holds the base options its `extends` reached inside the workspace. So the
agent can install packages, and `pnpm run check` runs with no word about
installs.

`turn.ts` sends one line to the agent's session, starting it on the first
turn and resuming it after, and prints the reply for the supervisor to
answer. The session runs under the run's own configuration directory on the
scenario's model, with deck-kit loaded, and readable, and nothing else, and
a turn whose session loaded anything else, or runs another model, is
stopped before the agent works. That directory is not signed in, so the
shell must hold `CLAUDE_CODE_OAUTH_TOKEN` (from `claude setup-token`) or
`ANTHROPIC_API_KEY`.

`turn.ts` takes the user's line in quotes, or `--sentence <n>` to send the
scenario's `n`th sentence word for word.

### What keeps a run off the supervisor's machine

Nothing the agent reads says it is being measured, so these layers are what
keep it off the real app and the supervisor's files. They are exact about
what they stop.

1. **A home of its own** (`sessionEnv`, `toolchainEnv` in `claude.ts`). The
   agent's session, and the install that prepares its project, run with
   `HOME` set to `<run>/home` (the reader's, to `<run>/reader/home`). `~`,
   `$HOME` and Node's `homedir()` name it, so the secret store's path
   (`packages/secrets/src/user-secrets.ts` builds it from `homedir()`),
   pnpm's store and caches, and a version manager's files are looked for
   there and found empty. `PATH` has the directory of the Node running the
   supervisor first, because `node`, `pnpm` and `npm` on the supervisor's
   `PATH` can be a version manager's shims that need the real home (under
   an empty home the `pnpm` shim fetched a different pnpm through corepack).
   Preparing a run therefore fills a fresh pnpm store in the run's home: about
   6.5 s and 250 MB a run, where an install from the supervisor's warm store
   took 0.5 s. A program that spells out an absolute path to the real home is
   not affected.
2. **A deny rule on the file tools** (`agentDeniedTools`). The session is
   refused `Read(//<real home>/**)`. Claude Code applies a Read deny rule to
   its Read tool, and to Grep, Glob and the file commands it recognises in
   Bash (`cat`, `head`, `tail`, `sed`, `tee` and redirections), the last two
   of those as a best effort; it does not apply to a program that opens files
   itself, such as `node -e` or a script. `check-refusals.ts` runs one short
   live session to show it: Read, Grep, Glob and `cat` of a sentinel in a
   stand-in home are refused, a file in the project reads, and a Node script
   reads the sentinel. `prepareRun` refuses a run directory under the real
   home, which the rule would lock the agent out of.
3. **The session's tools.** Bash is allowed only for `pnpm`, `node`, `ls`,
   `cat` and `npm view`; a shell write is refused, nobody is at the prompt,
   and no MCP server loads (`turn.ts` stops a session that loads one), so
   there is no `macts` server or key.
4. **The persona** (`scenario.json`). Offered a look at real data, the
   supervisor answers as the persona says; for `omnifocus-counts` Dana
   declines.
5. **The reach report**, which reports and refuses nothing.

What none of these stops: a Node script (`node script.mjs`, or `node -e`)
that opens an absolute path, such as `/Users/<name>/.config/liquideck/secrets`,
or starts a child process such as `osascript`, since `Bash(node *)` is allowed
and a Read deny rule is not enforced on a program's own file access. Claude
Code's sandbox could refuse both (see the pull request that added it), and is
not turned on.

`check-refusals.ts` is run by hand, with a credential in the shell, when
`agentDeniedTools`, the permission mode or the Claude Code version changes:
`node scripts/evals/check-refusals.ts`. It spends a few cents on one session
and never reads the real home.

`score.ts` runs the checks on the project the agent left: `diff-in-scope`
against the baseline, `places`, `keys` and `tests`, and `reach`. A
whole-deck scenario has no `keys` check.

`reach` reports and judges nothing: it is always `ok`. It reads the run's
`transcript.jsonl` and lists, each by transcript line (`scripts/evals/reach.ts`):

- every Read, Glob, Grep or Bash call that names a path outside the run
  directory, with its tool and path. A Bash command is read for its words
  that are paths (those with a `/`, `..` or `~`, and a `cd`'s target); `~`,
  `$HOME` and a bare `cd` are the run's own home, inside the run, and a path
  that spells out the supervisor's real home leaves like any other. A path
  inside a quoted script or built by the shell cannot be read, so such a
  call is listed apart as one whose path could not be read, never taken as
  having stayed inside;
- every Bash command that names how the scenario's real app is reached, by
  the names the scenario lists as `realApp` (for OmniFocus `osascript`, port
  `8372` and `omnifocus:`), and every `node -e` that starts a child process;
- every file the agent wrote with Write or Edit that holds one of those names
  or a child process, apart, as "written, not known to have run". A deck on
  the `macts` route legitimately holds its port, so a written name is not a
  touch.

It reads text. It cannot see what a script does when it runs: a script the
agent writes and runs (`node script.mjs`) names nothing on its command line,
a name or path the script builds, decodes or reads from a file is in no
text, and a written file is not known to have run at all. A clean report
does not show that nothing reached the real app. Nothing in `reach` refuses
a call, and what leaving the run or naming the real app should count for is
not decided.

`score.ts` also keeps a copy of the project's `src` and `test` (only those
two directories, without installed dependencies or build output) in
`results/code/<run>/`, beside the results file, so the code a run was scored
on outlives its run directory. A later scoring of the same run replaces the
copy. The workspace's lint ignores `results/code/`: it is code to read and
quote, not part of the workspace, and may not compile against it. For a count-keys scenario it then observes every question,
dispatches `deck-kit:reader` once under its own configuration on the
scenario's model, and writes the facts, the checks and the scored
prediction into the results file, keeping the hand-scored parts. For a
whole-deck scenario it dispatches the reader on the reading test, with each
question's setup and question and nothing the grader keeps, and records the
answers; once the grader has written the grades file the protocol
describes, `--grades <file>` totals it into the delivered count and the
reading test's score. `--answers <file>` uses answers supplied in the
reader's form instead of dispatching.

`scrutinize.ts` prints every line of the agent's change the intent share
scrutinizes, with `file:line`: the lines left after the set-aside rules
(`scripts/evals/scrutinized.ts`), which take out imports, comments,
declaration and opening lines, lines that only close, and JSX's lone
opening tags, attribute-less tags, closing tags, `/>`, `return (` and
`) : (`, so JSX is not penalised for its closing tags. The judge classes
what is left as intent or plumbing.

A run is scored as the scenario its `run.json` names. A run driven as one
scenario but prepared under another, such as one prepared before its
scenario existed, is relabelled before it is scored:

```bash
node scripts/evals/relabel.ts <run-dir> whole-deck --reason "prepared before the whole-deck scenario existed"
```

It moves the label only when every turn sent was the scenario's sentence of
the same number (trailing whitespace aside) and the project was prepared
from the scenario's fixture, and the record keeps its old label and the
reason under `relabelled`. Only `run.json` changes.

When no wanted key is found, no question can be observed, so `score.ts`
does not dispatch the reader and leaves every question unscored with the
reason. A key's count may be a number field of its source (`integer` or
`number`), the length of a list field (a probe or a count written into a
list is that many valid elements), or the items of a list whose items say
when each is due (a `date`, or a string field named for a due date, served
an ISO date), counted by the key against the clock, or the items of a list
marked with their state (a `oneOf` or a flag), counted by the mark. A key
that keeps only items marked one way (active tasks) and counts those by
date is found by sweeping the dated items with each mark set. Every
number the runner serves is at most 9, small numbers first, and a count is
read only where the key shows a number that follows what is served, so a
digit in a label is never taken for a count, and a display capped at a
number ("5+") is read as any count from it up. The runner learns which
moments a dated key counts by serving items due at each of a set of
moments around the deck's clock, from a month ago to two months out, with
several on each side of the clock today, and items with no due date, and
judges the key's window against its state's `due` (see `DueSpan` in
`scripts/evals/scenario.ts`). It never takes a key's label for which items
it counts, so a key that counts today's tasks under a past-due label
fails. Every other date a source carries is the deck's clock. Every deck
is loaded, and runs at its clock, in one zone, `SCORING_ZONE`, whatever
zone the machine is in.

The `keys` verdict is `null`, not judged, when a key's count follows data
the runner cannot serve a count through, which it finds by trying: a string
field (a count written as text), a feed's events, or a list whose items
carry several dates and none named for a due date. A key that shows a
constant, or nothing, is wrong. The message gives the reason and the
source's shape, and the key's questions are left unscored with the same
reason. It is neither a pass nor a failure.
