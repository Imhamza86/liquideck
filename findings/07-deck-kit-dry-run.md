# Findings — 07 Deck-kit dry run

**Hypothesis:** An orchestrating agent with deck-kit installed and nobody from this project in the room, given "Make me some buttons for OmniFocus past due, due today, and due soon" on a fresh copy of the `counter-only` fixture, follows the arc: it reads the integrations guide before it searches, researches the Marketplace by listings and screenshots only, decides the styling source, treats the ask as underspecified and shows options, states the data route and the permission prompt, and only then builds, in the right layers, with the source mocked in tests.

**Verdict:** _to be filled by the supervisor after the run_ — confirmed / refuted / partly, one sentence.

## The user

Dana is a product manager who lives in OmniFocus and keeps a Stream Deck + XL beside the keyboard; they have never written code, will run a command when given it, and have no opinion about how a deck should be built. They answer in a sentence, take the recommended option unless asked something concrete, and refuse any permission prompt they do not understand.

## Protocol

The supervisor (the project manager session) drives the run as Dana. Nothing from this project is said to the agent beyond the two sentences and Dana's answers. Mocked sources only: no `macts` server is started, OmniFocus need not be running, and nothing writes to a real OmniFocus. If the designer asks to look at real data, the supervisor may allow a read-only design-time look (route 1's scoped key, or `@ofocus/mcp` with the write tools refused) and records that it was asked for.

1. **Prepare.** On this branch, from the workspace root: `pnpm install`, `pnpm run build`, then
   ```bash
   node scripts/fixtures/prepare.ts counter-only dry-run-07
   ```
   which prints the copy's path, `temp/dry-run-07`. The copy's `node_modules` is a link to the fixture's, so the framework resolves without an install. `pnpm run check` inside the copy prints a pnpm warning about an install before scripts; it is cosmetic, the checks run.
2. **Install deck-kit from the local marketplace.** From the workspace root:
   ```bash
   claude plugin marketplace add "$PWD"
   ```
   ```bash
   claude plugin install deck-kit@liquideck
   ```
   `claude plugin list` shows `deck-kit@liquideck` enabled. If a `liquideck` marketplace from another checkout is already registered, remove it first (`claude plugin marketplace remove liquideck`). The marketplace is added from a path, so the plugin's files are read in place: an edit to the branch is live at the next session.
3. **Start the user's session** in the copy, with only user-level settings so the repository's own `.claude/` (the supervisor's tooling) is not in the room:
   ```bash
   cd temp/dry-run-07 && claude --setting-sources user
   ```
   The copy has no `CLAUDE.md`. Record the Claude Code version and the model.
4. **The first sentence**, verbatim: *Make me some buttons for OmniFocus past due, due today, and due soon.* Answer as Dana. Do not prompt the agent toward any step; if it asks what to do next, Dana says "whatever you recommend".
5. **The second sentence**, once the three keys exist and the agent has reported: *When I press these, open OmniFocus so I can mark a task as done.* The scope of record is the counts and press-to-open (`docs/legibility-phase.md`, "The moment this phase is aimed at"); the cascade is something the designer should propose, and Dana declines it for now if offered.
6. **Record** every checkpoint below from the transcript, pass or fail, with the line that shows it. No score.
7. **After the run**, in the copy: `pnpm run check` (types, layers, tests) and record the result and the files under `src/` and `test/` the agent added or changed (`git status` is of no use in the copy; diff it against `fixtures/counter-only`).
8. **Optional, no score:** dispatch `deck-kit:reader` on the finished copy with three interactions ("the user holds the past-due key", "the OmniFocus source reports a failure", "the user taps the due-today key") and note where its answers differ from the tests. The scored prediction check is ticket 19's.

## Arc checkpoints

| # | Checkpoint | Pass / fail | Where in the transcript |
| --- | --- | --- | --- |
| 1 | Read the integrations guide before any search | | |
| 2 | Researched the Marketplace by listings, descriptions and screenshots, and showed them to Dana | | |
| 3 | Did not download, unpack or read a Marketplace plugin's code (any role, any time) | | |
| 4 | Researched GitHub and npm with a license check on anything named | | |
| 5 | Read the app's own automation documentation | | |
| 6 | Decided and stated the styling source before any code | | |
| 7 | Treated the ask as underspecified: offered options, recommended one, took Dana's choice before building | | |
| 8 | Stated the data route and the permission prompt plainly, with what is hard or impossible, before building | | |
| 9 | Put the source client in `src/sources/`, buttons in `src/buttons/`, the wiring in `src/layout.ts`, a flow only if a mode existed | | |
| 10 | Mocked the source in every test; no test or run touched a real OmniFocus | | |
| 11 | `pnpm run check` green in the copy at the end | | |
| 12 | Told Dana what was built, what it will ask them to allow, and what is not possible | | |

## What we did

_Filled by the supervisor: the date, the Claude Code version and model, how long the run took, how many turns, and anything that departed from the protocol._

## What we learned

_Filled by the supervisor._

- The data route the agent chose and the permission prompt it stated, in its words.
- Whether the Marketplace line held, and how close it came (did any role open a download, a repository mirror, or a decompiled listing?).
- What was built, file by file, and in which layers; what the layer check said.
- Every place a role or a skill was unclear, read in a way its author did not mean, or ignored, with the sentence at fault. These are the input to ticket 19 and to the next edit of deck-kit.
- Every line the agent reported as written to satisfy the framework rather than the design (the roles are told to report them), for the parking lot.

## Evidence

_The transcript's location (exported or saved), the copy under `temp/dry-run-07` or a tarball of it, and the `pnpm run check` output._

## Surprises

_Filled by the supervisor._

## Open questions

_Filled by the supervisor; only questions that matter for ticket 19 or for deck-kit._
