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
commands. The current grading contract is `grading/protocol.md`.

## What is here

- `scenario.json`: the fixture, the two sentences, the persona, the model
  and the checkpoints.
- `ask.md`: the ask, verbatim as the builder of the first whole-deck run
  (`scale-01`) was given it. It is the first sentence.
- `grading/checklist.json`: every behaviour the ask asks for, each with
  what "delivered" means.
- `grading/reading-test.json`: the original reading corpus and supplemental
  RT23. Old intent keys remain delivery evidence, never observed truth.
- `grading/protocol.md`: how a grader applies both, and the grades file it
  writes.
- `grading/notes.md`: historical X1–X15 explanations, for the assessor only.
- `grading/study.json`, `uptake.json`, `reader.md`: accepted score partitions,
  separate uptake evidence and the reader-only material contract.

The original corpus came from the paradigm study. Exact prior scenario,
reading instrument and protocol bytes are retained as history; never copy
old generators over the current prospective contract or alter a scored
run's instruments to repair an ambiguity.

## Current prospective contract

New runs use [`grading/protocol.md`](grading/protocol.md) and the pinned
[`grading/study.json`](grading/study.json) partitions. Original delivery is
still 255 items; the 22 original reading questions keep their own coverage
and accuracy, RT23 adds four separate first-failure parts, UP01 is separate,
and original-six/extended-nine process totals are distinct. Research notes
are permitted only at the two named paths in scenario.json. The fully
specified ask does not invite another options conversation.

The 2026-11-08 contract is approved, but launch still requires the separate
observer/integrity implementation, sealed no-model rehearsal and frozen-
input audit. Current prospective scoring refuses before execution or reader
calls rather than manufacturing static prediction truth. Once the accepted
prerequisites pass, the one-subject/one-reader run is authorized under the
protocol's soft US$25 allowance; publication remains Mike's decision.

The exact earlier scenario, reading instrument and protocol are retained
under [`grading/history/`](grading/history/) for historical validation only.
Do not relabel, rerun or regrade historical results. Old X tags do not
establish a current framework limitation.

### Instrument change: 2026-11-08

Adds the approved prospective protocol, exact research-note paths, RT23,
UP01 and three process checkpoints, with separate denominators and explicit
observed/unobserved coverage. A frozen reader-only context permits source,
tests and installed framework declaration rollups without inheriting the
external model skill, research/handoff material or grader answers. The
subject's deck-kit and historical/count-key reader inputs are unchanged.
No paid call or whole-deck observer implementation accompanies this change.

### Instrument change: 2026-11-08 — subject background completion

Prospective subject launches set the process-local
`CLAUDE_CODE_PRINT_BG_WAIT_CEILING_MS=0`, so print mode with closed stdin
waits for permitted background work without its implicit idle ceiling.
Inherited settings cannot restore that ceiling. The sentence bytes,
same-session continuation, tools, permissions, model and reader policy stay
as specified. Completion remains process close; intermediate native result
events do not freeze the project or replace the final cumulative cost.

The incomplete exploratory attempt remains frozen and unscored. This runner
repair does not resume it. [The investigation](../../docs/research/print-background-lifecycle.md)
records the evidence, structured-event detection limits and offline test scope.
