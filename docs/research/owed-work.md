# Owed work: what a deck must still do after a restart

**Proposal, 2026-11-11; design only.** [Kept sources](kept-sources.md) keep
the deck's own world data across a plugin restart, but not the runs that act
on it. Its open question 8 named the gap: a focus timer's end time comes back
after a restart, and nothing turns Do Not Disturb off at that time. This
document answers the four decisions that gap needs before anything is built: whether
resuming owed work is a framework concept at all, how a deck says what is owed
and when, what happens to work that fell due while the plugin was down, and how
a test shows it. Nothing here is accepted. The proposed API is collected in
[its own section](#8-proposed-public-api) and goes to API review before
anything is built. Kept-source storage and field take-back are already
implemented; the scheduling and restart behaviour proposed here build on
that contract.

The short answer:

- **It is a framework concept, and a small one.** No deck can do it cleanly
  with kept sources and the clock alone. A deck's code can start a run only
  from a press or from another run, and a restart leaves neither.
  [The options](#3-options) include leaving it to the deck; each way a deck
  could do it breaks the model or hands the work to the user.
- **A kept source says what it has due, from its data:** an optional
  `due(data)` that returns the moment and what to perform then, or
  `undefined` when nothing is due. The deck schedules it on its clock and
  performs it as a press would. Nothing else is stored: what is due is a pure
  function of what is kept, so the deck works out what it owes again after a
  restart, a push or a reinstall.
- **The normal path is the restart path.** The start action no longer waits
  for the end in its run. The deck performs the end because the kept data
  says it is due, whether the deck has been running all along or has just
  started. Pausing or resetting changes the data, so nothing is due, and no
  run has to be aborted to cancel it.
- **Late work is performed late, once, and logged.** What to perform is
  decided at that moment, given the clock, so the deck decides what lateness
  means. The focus timer turns Do Not Disturb off however late it is, but
  skips the flash and the chime when it is more than a minute late. Dropping
  late work in the framework would leave Do Not Disturb on, which is the bug.
- **A test shows it by starting the test deck with the kept data a restart
  finds.** `startDeck(deck, { at, data: [serving(focus, { endsAt })] })` with
  `endsAt` before `at` is a restart after the end. `fired` then holds the end
  action, and `logged` says it was late. No new testing member is needed.

## Evidence

| Evidence                                                    | Location                                                                                                                                                                                                                 |
| ----------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| The model and its vocabulary                                | `BRIEF.md`, "The model"; `docs/research/paradigm-simplification.md` §5                                                                                                                                                  |
| The design this builds on                                   | `docs/research/kept-sources.md`: §3 "What survives what" and "Runs do not survive a restart", §4 (take-back), §7 (the test deck), §10 question 8                                                                       |
| How a run waits, and what can start one                     | `packages/core/src/actions.ts` (`RunContext.after`, `ActionOptions.expect`); `packages/core/src/runtime.ts` (module comment; `MountedDeck.perform`, `nextDue`, `fireDue`, `advanceTo`, `drawEverything`)               |
| UI state's own moment, the closest existing shape           | `packages/core/src/state.ts`, `StateSpec.expires`                                                                                                                                                                        |
| What a push does to running work                            | `packages/plugin/src/live/shell.ts:65-71` (`RUN_SETTLE_MS`, a one-second grace, then the predecessor's runs are aborted)                                                                                                 |
| What the test deck records                                  | `packages/testing/src/index.ts` (`TestDeck.fired`, `TestDeck.logged`, `StartDeckOptions.data`)                                                                                                                           |
| Run 032's focus timer, read-only                            | the run 032 evidence archive, `project/src/sources/focus.ts`, `project/test/focus.test.tsx`, `project/src/sources/mac.ts`; paths below are relative to that archive                                                      |
| Run 032's other waits, read-only                            | the same archive, `project/src/sources/govee.ts` (the lights-off timer and the follow-the-sun loop)                                                                                                                      |

## 1. The problem, in run 032

Run 032's focus timer keeps its end time in a file the deck owns, and its
start action waits for that end inside its own run:

- The source's module comment says the wait is the start action's own
  `after`, so the timer ends only while the plugin runs, while the record
  keeps the end time either way (`project/src/sources/focus.ts:8-13`).
- `startFocusWith` turns Do Not Disturb on, writes the end time, then waits
  until it with `after` (`project/src/sources/focus.ts:78-82`).
- When that wait resolves, the run returns three more actions: Do Not
  Disturb off, the desk light's flash and the `Glass` sound
  (`project/src/sources/focus.ts:88-92`).
- Pausing and resetting are in the same exclusive group, so they abort the
  wait, and none of the three happens (`project/src/sources/focus.ts:84-86`,
  `97-102`).

So the only thing that will ever turn Do Not Disturb off is an open run's
`await`. A plugin restart (the app quits, a crash, a login, a reboot) ends
every run. The record survives, so after the restart the key counts down and
shows `done`, but Do Not Disturb stays on until the user turns it off by hand.

Run 032's own tests show the restarted state and cannot show the missing
work. The `done` tests start the deck with an end time already passed
(`project/test/focus.test.tsx:56-62`, `105-110`), which is exactly what a
deck finds after a restart past the end. They check the key's picture. No
action fires, and nothing in the test could say that one should have.

The same gap reaches further than a restart:

- **A push.** The shell gives a replaced build's runs one second to settle,
  then aborts them (`packages/plugin/src/live/shell.ts:65-71`). Pushing a deck
  change mid-timer loses the end too. During development, pushes are much
  more frequent than restarts.
- **The lights-off timer.** `lightsTimerWith` writes `offAt` and then waits
  in its run (`project/src/sources/govee.ts:492-494`). After a restart the
  lights stay on. Paradigm-simplification §5 called that "the honest state",
  at a time when nothing better was designed.
- **The follow-the-sun loop** waits between ticks inside a run
  (`project/src/sources/govee.ts:468`) and stops at a restart. Kept sources
  already make the key show it off once the last tick is 15 minutes old.

Kept sources make all three honest about their data. None of them does the
work that was owed.

## 2. What is owed

Owed work is a change to the world that the deck has promised to make at a
known moment, because of something it did earlier. Turning Do Not Disturb off
at the timer's end is owed because the deck turned it on at the start. That
is the BRIEF's rule seen from the other side: anything that changes the world
and must later be undone lives in the world, as data. The end time is that
data. What is missing is the undoing.

Three properties follow, and the design keeps all three:

- **The moment is data the deck keeps.** If it were fetched from an app,
  the app would hold the timer and nothing would be owed. Owed work hangs off
  a kept source and nothing else.
- **What is owed depends only on what is kept and on the clock.** The focus
  timer owes the end if it has an end time, is not paused and has not ended.
  A deck that knows the kept data and the time knows what it owes.
- **Completion removes the work owed.** Its expected change marks it done
  in kept data. That lasts while the completion value stays kept; a
  take-back can make it owed again.

The best owed work is none: when the world can hold the end itself, the deck
should let it. `caffeinate -t` ends a timed keep-awake with no help from the
deck (paradigm-simplification §5). If a Shortcut can set a macOS Focus until a
time, which is still unverified, the focus timer's Do Not Disturb would end by
itself as well. The framework concept is for what the world cannot hold.

## 3. Options

| Option                                                                                                                                         | What it costs                                                                                                                                                                                                                                                                                                                                                                                                                       | Verdict                                                                     |
| ---------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------- |
| **A. Leave it.** Accept that the work is lost, as paradigm-simplification §5 did for the lights.                                                | Do Not Disturb stays on after any restart or push mid-timer, with no sign. The deck breaks the rule that what it changes it undoes.                                                                                                                                                                                                                                                                                              | Rejected.                                                                   |
| **B. Deck code: a fetch that acts.** A polled source's fetch reads the kept end time and turns Do Not Disturb off once it has passed.            | A fetch hears from the world and must not change it (`packages/core/src/world.ts`, module comment). A fetch cannot write a kept source, so it cannot record that the end was done, and it would turn Do Not Disturb off again at every poll, fighting a user who turned it back on.                                                                                                                                                  | Rejected: it breaks the model.                                              |
| **C. Deck code: ask for a press.** The key shows that the end passed and Do Not Disturb is still on, and a tap turns it off.                     | Works today with kept sources. But the user does the deck's work, and only if they look at the key.                                                                                                                                                                                                                                                                                                                                 | Rejected as the answer; a deck may still show it.                           |
| **D. Resumable runs.** The deck keeps each open run (action name and payload) and performs it again when it starts.                              | It runs again everything before the wait: Do Not Disturb is turned on again, even if the user turned it off. It persists action names and payloads, which have no shape, so renaming an action or changing a payload breaks what was kept. The journal is hidden state that no other tool can read. Every run with a side effect before its wait has to be written to be performed twice.                                          | Rejected.                                                                   |
| **E. A kept list of owed actions.** A kept source holds entries `{ at, action, payload }`, which the deck performs when due (the direction kept-sources question 8 mentioned). | Needs a registry from action names to actions and a shape for every payload, so action names become a stored contract. What is owed is written down separately from the data it derives from, so the two can disagree: a reset must remember to remove the entry.                                                                                                                                       | Rejected.                                                                   |
| **F. A start-up action.** The deck spec gains an action the deck performs when it starts, which reads what is kept and waits.                    | The wait now lives in two runs: the start's, for a timer started while running, and the start-up's, for one found after a restart. Both must be cancelled by pause and reset. It is also a lifecycle hook on the deck, a new kind of thing.                                                                                                                                                                                            | Rejected.                                                                   |
| **G. A kept source says what it has due.** An optional `due(data)` returns the moment and what to perform then. The deck schedules it on its clock. | One optional member on `defineKeptSource`'s spec, the shape `StateSpec.expires` already has for UI state. The runtime schedules one more kind of moment. Nothing new is stored.                                                                                                                                                                                                                                                       | **Recommended.**                                                            |

G is the smallest addition that makes the work happen. It keeps all three
properties of §2. It also removes the waiting run: one path covers the timer
that runs to its end, the restart, the push and the reinstall, so the test of
one covers the others.

## 4. The design

### Saying what is owed and when

`defineKeptSource`'s spec gains an optional `due`:

```ts
export const focus = defineKeptSource({
  name: "focus",
  shape: { "endsAt?": "date", "pausedLeftMs?": "integer", "ended?": "boolean" },
  initial: { endsAt: undefined, pausedLeftMs: undefined, ended: undefined },
  due: ({ endsAt, pausedLeftMs, ended }) =>
    endsAt === undefined || pausedLeftMs !== undefined || ended === true
      ? undefined
      : { at: endsAt, perform: (now) => endFocus({ late: now.getTime() - endsAt.getTime() > LATE_MS }) },
});
```

- **`due(data)`** is pure, like `expires`. Given what is kept, it returns
  the work due, `{ at, perform }`, or `undefined` when nothing is.
- **`at`** is the moment. It is scheduled like an `after`, snapped to the
  beat unless made with `exact`.
- **`perform(now)`** returns what to perform, as a press returns it:
  actions, messages or a page. `now` is the deck clock when the deck
  performs it. A deck that does not care about lateness ignores it.
- **The performed effects must change the kept data so that the work is no
  longer due.** Here `endFocus`'s expected change sets `ended`. The expected
  change is written at the press (kept-sources §4), so the deck can check this
  at once.

One kept source has at most one piece of work due at a time. Each of 032's
cases has one moment per kept source, and a deck with two independent moments
has two concerns, which belong in two kept sources.

The deck code for the focus timer becomes:

```ts
/** More than this after the end, the deck still turns Do Not Disturb off, but plays nothing. */
export const LATE_MS = 60_000;

export const { startFocus, pauseFocus, resetFocus } = defineActions(
  { exclusive: true },
  {
    startFocus: action(async (_: { readonly endsAt: Date }) => { await turnDndOn(exec); }, {
      expect: ({ endsAt }) => [
        focus.patch(() => ({ endsAt, pausedLeftMs: undefined, ended: undefined })),
        dndSet.patch(() => ({ on: true })),
        mac.patch((data) => ({ ...data, dnd: true })),
      ],
    }),
    pauseFocus: action((_left: number) => undefined, {
      expect: (left) => focus.patch(() => ({ endsAt: undefined, pausedLeftMs: Math.round(left), ended: undefined })),
    }),
    resetFocus: action(() => undefined, {
      expect: () => focus.patch(() => ({ endsAt: undefined, pausedLeftMs: undefined, ended: undefined })),
    }),
  },
);

/** The timer's end, which the deck performs because `focus` has it due. */
export const { endFocus } = defineActions({
  endFocus: action(
    async ({ late }: { readonly late: boolean }) => {
      await turnDndOff(exec);
      return late ? [] : [flashDesk(), playSound("Glass")];
    },
    {
      expect: () => [
        focus.patch((timer) => ({ ...timer, ended: true })),
        dndSet.patch(() => ({ on: false })),
        mac.patch((data) => ({ ...data, dnd: false })),
      ],
    },
  ),
});
```

Compared with kept-sources §8:

- `startFocus` no longer waits. Its run turns Do Not Disturb on and ends.
- Pausing and resetting change the kept data, so nothing is due. They no
  longer cancel by aborting a wait. They share an exclusive group separate
  from `endFocus`. To preserve an end, defer reset, pause and a new start
  while it is open or remains owed after failure; apply the requested change
  only after it succeeds. This policy must track the open end as well as
  the saved obligation, and guard every input path. It may ask for the press
  again after a restart rather than retain a pending press.
- `endFocus` turns Do Not Disturb off in its own run. If that fails, the
  run fails and `ended` is taken back, so the end is still owed if its
  deadline remains (see
  [failures](#failures)). The flash and the chime are follow-ons: if one of
  them fails, the end still counts as done.
- `focusStatus` and `leftMs` do not change. `done` still lasts 30 seconds
  after `endsAt`, whether or not `ended` is set yet.

### When the deck performs it

The deck works out what each kept source has due whenever its data changes:
when it loads, at every write, and at every take-back. It holds the result as
one more moment on its clock, beside expiries, `after`s, polls and
reconnections, so `nextDue` includes it and a surface wakes for it.

- **On time.** When the clock reaches `at`, the deck calls `perform(now)`
  and performs what it returns, with the same checks and in the same order
  as a press (`MountedDeck.perform`).
- **Already past.** If `at` is not after the clock when the deck works it
  out (the deck has just started and loaded what was kept, or a push handed
  over), the deck performs it at once. That is late work; see below.
- **Moved or gone.** If the data changes before `at` (a pause, a reset, a
  new start), the deck works it out again. The old moment is forgotten, and
  nothing is aborted, because nothing was waiting.

Only the holder of the kept data performs due work. That is the rule the push
hand-over already sets for writes (kept-sources §3): a candidate build mounts
and reads what is kept, but performs nothing until it is committed. The
predecessor stops performing due work when it is detached. If a moment falls
due during the hand-over, the predecessor still holds the data and performs
it. Its expected change is written at once, so when the successor reads the
files again, the work is no longer due. A refused candidate never performed
anything.

### Late work

Work is late when the deck performs it on a later beat than its own. That
happens after a restart, a push or a reinstall that spanned the moment, and
when the deck's clock jumps, as it does when the Mac wakes from sleep.

**Recommended rule: late work is performed, once, and logged.** The log line
is

```
focus: what was due at 2026-11-02T11:05:00.000Z was performed late, at 2026-11-02T11:30:00.000Z
```

The deck decides what late means, because `perform` gets `now`. That is where
the judgment belongs: in one piece of owed work, some effects are still right
late and others are not. Turning Do Not Disturb off is still right two hours
late. A chime two hours late is wrong. One framework rule cannot tell them
apart. A per-source option ("drop if more than N late") could not either,
since the cutoff differs between effects of the same end. It would also be a
second way to say what `perform` already says.

Dropping late work in the framework is rejected. It is exactly the failure
this document exists to fix: Do Not Disturb stays on. A deck that wants to drop
it returns nothing from `perform` and still changes the kept data, which
`perform` can do by returning an action with only an expected change.

**A jump of the clock.** `advanceTo` walks the clock through each moment that
falls due on the way, so an `after` that should have resolved during a sleep
resolves with the clock at its own moment. In 032 the chime then plays at
wake-up, however long the Mac slept, and nothing in the deck can tell. For due
work the recommendation differs: work that falls due during a walk is
performed at the end of the walk, with `now` at the walk's target, so it is
late by the length of the jump. A sleep then looks to the deck like a
restart, and one rule covers both. Tests see the same: `advance` past an end
performs it late, and `advance` exactly to it performs it on time.

### Failures

Each due moment is performed at most once while the deck runs. The deck
remembers, in memory, the moment it last performed for each kept source. If
the work is still due at that same moment afterwards, the deck does not
perform it again until it next starts. That covers two cases:

- **The run failed.** `endFocus` could not turn Do Not Disturb off. The
  [kept-source take-back rule](kept-sources.md#the-expected-change-is-the-write)
  restores each top-level field that its press changed only while the field
  still equals what that press set; nested values are restored whole.
  A later annotation of another field does not block restoring `ended`.
  With `ended` restored to absent, the end is due again at the same moment,
  provided the deadline has not been cleared or replaced.
  An equal later end can also be taken back, so this can leave completed
  work owed again; it favours another attempt over leaving a failed end
  marked complete. The run's failure is already logged (`endFocus failed: …`).
  Performing again at once would repeat a failing Shortcut in a loop. The
  work stays owed, and the deck tries it again when it next starts.
- **The effects did not change the data.** A `perform` whose effects leave
  the kept source still due is a mistake in the deck. The deck logs it once:
  `focus: what was due at 2026-11-02T11:05:00.000Z is still due after it was performed; it is performed again when the deck next starts`.
  This is the line a test sees.

The once-per-moment bound applies to one lifetime of a running deck. A
replug keeps the worker and its remembered moment, so it does not retry a
failed end. A push hands the saved value to a new worker; a plugin restart
or reinstall also starts a new worker. Each recomputes what is owed from
the saved value and can retry it. If `ended: true`
remains kept, that end does not run again. An earlier failed run can,
however, take back an equal later completion, even one that worked. That
leaves the end owed and a new deck performs it again. This exception also
covers a field that changed away and back to the earlier end's value.
A group is appropriate only if a later press may cancel the end. With
`resetFocus` in the end's group, a reset while `endFocus` is open aborts it,
takes back `ended` and `dndSet.on`, then clears `endsAt`. Nothing remains
due and Do Not Disturb has not been confirmed off. Accept that arrangement
only if cancelling the end and leaving Do Not Disturb on is acceptable.

The sketch keeps `endFocus` independent. A reset delivered while it is open
clears `endsAt` without aborting the end. If the end succeeds, Do Not Disturb
is off, `ended` and `endsAt` are absent and nothing is due. If it fails, take-back
removes `ended` and restores `dndSet.on`; the cleared deadline still leaves
nothing due. To keep the obligation, defer reset until the end succeeds,
including across a failed attempt and retry. Then the end turns Do Not Disturb
off before reset clears the deadline. The same policy must cover pause and a
new start, which also replace the deadline. Merely separating the groups is
not enough to preserve an obligation after failure.

A different loss remains when the plugin stops after the expected change
is saved but before the run does its work. Stopping takes nothing back,
so the next deck sees the saved completion without the old run. For the
focus timer, that is the interval between the expected end and the
Shortcut's answer. This is not a guarantee of exactly-once world effects.

#### Take-back checks

These scheduling checks belong to the due-work slice. Use a fixture that
adds `extra: "integer"` to the focus shape, an independent `annotate(7)`
action, and an independent `reviseEnd(false)` action for the same-field
case. These test actions are outside `endFocus`'s group, so they do not abort
it before its failure. The starting value has `endsAt` at
`2026-11-02T18:05:00.000Z`, no paused or ended value, and `extra: 0`.
Start at `2026-11-02T18:30:00.000Z`; the proposed scheduler performs
`endFocus({ late: true })`, which sets `ended: true` and stays open.

Below, `L(T)` names the exact notice
`focus: what was due at 2026-11-02T18:05:00.000Z was performed late, at T`;
`F` is `endFocus failed: the Shortcut failed`. These are log expectations,
not proposed API members.

1. **A later unrelated field.** Perform `annotate(7)` and let it work, then
   fail `endFocus` with `the Shortcut failed`. The saved value retains
   `endsAt` and `extra: 7`, with `ended` absent again. After advancing one
   minute, `fired` still contains only
   `{ action: "endFocus", payload: { late: true } }` and
   `{ action: "annotate", payload: 7 }`, in that order; `logged` is
   `[L(2026-11-02T18:30:00.000Z), F]`. The failed end stays owed without
   another attempt or an additional diagnostic in that deck lifetime.
2. **A later value in the same field.** Instead perform
   `reviseEnd(false)` and let it work before failing the earlier end.
   `ended: false` remains present, `extra` stays 0, and the failure adds no
   take-back write over that revision. After one minute, `fired` contains
   only `{ action: "endFocus", payload: { late: true } }` and
   `{ action: "reviseEnd", payload: false }`; `logged` has the same two
   notices as in case 1. Also cover an independent later
   completion setting `ended: true`: that equal value permits the earlier
   failure to remove `ended`, even if the completion worked. It remains
   owed until the next start; the current lifetime still makes no second
   scheduled attempt. This is the equal-value exception above.
3. **A new deck after the failure.** Start a fresh test deck at
   `2026-11-02T18:31:00.000Z`, using `serving` with the value read after
   case 1, rather than `initial`. Its `fired` is exactly
   `[{ action: "endFocus", payload: { late: true } }]` and its `logged` is
   `[L(2026-11-02T18:31:00.000Z)]`. The new expected change sets `ended: true`
   while retaining `extra: 7`. Repeat from case 2's saved `ended: false`
   value: the end is also owed and is scheduled once in the new lifetime.
   The prior deck's failure notice is not a new failure in either deck.

4. **Reset during the end.** Use the same due fixture with `dndSet.on` true
   and an open `endFocus` whose Shortcut has not answered. Under the deferred
   input policy, request reset, fail the end, and verify reset has not fired:
   `ended` is absent, `endsAt` remains 18:05, `dndSet.on` is true and the
   end remains owed. Start a new worker, let its late end succeed, then deliver
   reset as a new request. The actions fired are the end in each lifetime
   followed by reset;
   the saved deadline is absent, `dndSet.on` is false and nothing is due.
   The new worker logs the late notice. In a separate fixture without that
   policy, deliver reset during the open end. With separate groups it fires
   without aborting the end: a successful end leaves `ended` absent and DND
   off, while a failed end leaves `ended` absent, DND believed on, and no
   deadline or due work. With a shared exclusive group, reset aborts the end,
   takes its expected changes back and clears the deadline: `fired` contains
   end then reset, `ended` and `endsAt` are absent, `dndSet.on` is true and
   nothing is due; DND has not been confirmed off.
5. **Worker events after failure.** From case 1's saved value and logged
   failure, exercise each event independently at 18:31. On replug, the same
   worker retains its remembered moment: no new `endFocus` fires, no new late
   notice appears, and `{ endsAt: 18:05, extra: 7 }` remains saved and due.
   On push, the new holder fires one late `endFocus` and logs
   `L(2026-11-02T18:31:00.000Z)`;
   its expected change saves `ended: true` with the same deadline and extra,
   so nothing is due. Reinstall likewise starts a new worker, fires one late
   end, logs `L(2026-11-02T18:31:00.000Z)`, and saves that same completion.
   In both new workers let the Shortcut succeed; neither inherits a new copy of the old failure.

The built data restoration and saved-value parts are covered in
[`take-back-fields.test.ts`](../../packages/core/test/runtime/take-back-fields.test.ts)
by the kept end-marker cases, including new mounts after each later-write
case. They deliver `endFocus` explicitly and do not establish scheduling,
late notices or the `fired` expectations above. Those assertions remain
owed by the due-work slice. The file also covers repeated equal ends and
a restart while an end is still open: the saved completion survives with
no take-back write or inherited failure log.

### Where else it runs

| Surface    | Due work                                                                                                                             |
| ---------- | ------------------------------------------------------------------------------------------------------------------------------------ |
| Plugin     | Performed by the attached build, on time or late, as above                                                                            |
| Simulator  | Performed by the page as it performs any action. The kept data is in memory, so a reload starts from `initial` and owes nothing        |
| Test deck  | Performed when the test moves the clock to it or starts the deck past it: its actions are recorded in `fired`, and never run           |

### What the deck must read

At mount the deck draws every control of every page once
(`runtime.ts`, `drawEverything`), so it knows every source a control reads,
whichever page that control is on. A kept source no control reads at mount is
unknown to the deck, so its due work would not be found after a restart. The
focus key reads `focus`, as every 032 case reads its own kept source.
The restart test in §5 fails for a kept source that nothing reads, so the
mistake is caught where it is made. See
[question 6](#9-open-questions).

## 5. How a test shows it

The test deck already holds kept sources in memory and starts with what a
test serves (kept-sources §7). A restart is a deck that starts with kept data
it did not write. So the restart test is an ordinary deck test, and both
paths are in one file. These tests are written against the proposed API and do
not run today. `world.ts`, `MONDAY`, `NORMAL` and `worldWith` are 032's own
test helpers; the times are in UTC here, so the expected values do not depend on
the machine's time zone.

```tsx
import { serving, startDeck } from "@liquideck/testing";
import { describe, expect, it } from "vitest";
import deck from "../src/deck.js";
import { endFocus, focus } from "../src/sources/focus.js";
import { NORMAL, worldWith } from "./world.js";

const END = new Date("2026-11-02T18:05:00.000Z");
const runningUntilEnd = worldWith(serving(focus, { endsAt: END, pausedLeftMs: undefined, ended: undefined }));

describe("the focus timer's end", () => {
  it("is performed on time when the deck has been running", async () => {
    const live = await startDeck(deck, { at: "2026-11-02T17:40:00.000Z", data: NORMAL });
    await live.key(3, 5).tap();
    expect(live.fired).toEqual([{ action: "startFocus", payload: { endsAt: END } }]);
    await live.advance(25 * 60_000);
    expect(live.fired.at(-1)).toEqual({ action: "endFocus", payload: { late: false } });
    expect(live.logged).toEqual([]);
  });

  it("is performed when the deck starts again before the end", async () => {
    const live = await startDeck(deck, { at: "2026-11-02T17:50:00.000Z", data: runningUntilEnd });
    expect(live.fired).toEqual([]);
    await live.advance(15 * 60_000);
    expect(live.fired).toEqual([{ action: "endFocus", payload: { late: false } }]);
  });

  it("is performed late, without the chime, when the deck starts again after the end", async () => {
    const live = await startDeck(deck, { at: "2026-11-02T18:30:00.000Z", data: runningUntilEnd });
    expect(live.fired).toEqual([{ action: "endFocus", payload: { late: true } }]);
    expect(live.logged).toEqual([
      "focus: what was due at 2026-11-02T18:05:00.000Z was performed late, at 2026-11-02T18:30:00.000Z",
    ]);
  });

  it("is owed no more once performed", async () => {
    const live = await startDeck(deck, { at: "2026-11-02T18:30:00.000Z", data: runningUntilEnd });
    await live.advance(60 * 60_000);
    expect(live.fired).toHaveLength(1);
  });

  it("is not performed for a timer paused or reset before its end", async () => {
    const live = await startDeck(deck, { at: "2026-11-02T17:40:00.000Z", data: NORMAL });
    await live.key(3, 5).tap();
    await live.key(3, 5).tap();
    await live.advance(60 * 60_000);
    expect(live.fired.map(({ action }) => action)).toEqual(["startFocus", "pauseFocus"]);
  });

  it("stays owed when turning Do Not Disturb off fails, until the deck starts again", async () => {
    const live = await startDeck(deck, { at: "2026-11-02T18:30:00.000Z", data: runningUntilEnd });
    await live.failRun(endFocus, "the Shortcut failed");
    await live.advance(60 * 60_000);
    expect(live.fired).toHaveLength(1);
    expect(live.logged).toContain("endFocus failed: the Shortcut failed");
  });
});
```

Every expected value comes from the design, not from running anything: the
end is 25 minutes after the tap, `LATE_MS` is a minute, and the log line is
the form §4 gives.

The framework's own tests, when it is built, sit at three
layers:

- **Core, unit.** Due work is scheduled from loaded data and from every
  write and take-back. It is performed on time, late at mount, and late at
  the end of a clock walk. It is performed at most once per moment in one
  deck lifetime. A `perform` that leaves the work due is logged once. `nextDue` includes it.
- **Plugin, integration through the emulated app**, which can restart and
  push. Restart the plugin with file-backed kept data whose end has passed,
  and check that the recording world sees `endFocus` performed once, then not
  again after a second restart. Push mid-timer and check that the successor
  performs the end once and the predecessor does not. A refused candidate
  performs nothing.
- **Simulator.** A reload starts from `initial` and performs nothing.

## 6. The name

The member is a property of the kept source's spec, so it needs a short name
that reads well in `defineKeptSource({ …, due })` and in prose: "the focus
timer has its end due at 11:05".

**Proposed: `due`, returning a `DueWork`** (`{ at, perform }`).

- The clock already uses the word. `MountedDeck.nextDue` is "when something
  next falls due", and `advanceTo` performs "on the way what falls due". Due
  work is one more thing that falls due, so the existing word now covers it
  rather than a new one.
- "Owed" stays the prose word for why the work exists. The BRIEF says UI
  state "never owes the world anything", and this is what kept data owes it.
- It mirrors `StateSpec.expires`: a pure function of the value that returns
  a moment or `undefined`. A curator who knows one can read the other.

| Name weighed            | Why it lost                                                                                                                                                                               |
| ----------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `owed`                  | Good prose, but as a member it names the obligation, not when it falls. "Owes" is the BRIEF's word for the rule; keeping it in prose keeps the rule's sentence intact.                    |
| `expires`               | UI state's word, meaning the value goes back. Here an action is performed, and the data changes only because that action changes it.                                                       |
| `after`                 | The run's wait, measured from now in milliseconds. Due work is at a moment, kept in data.                                                                                                 |
| `schedule`, `cron`      | Suggest something recurring, or a list. A kept source has one piece of work due at a time.                                                                                                |
| `timer`, `alarm`        | The deck's own nouns: the focus timer and the lights-off timer *are* kept sources. "The focus timer's timer" reads badly.                                                                  |
| `deadline`              | Suggests that something fails when it passes. Late work is still performed.                                                                                                              |
| `trigger`, `when`, `on` | Suggest an event, which belongs to a feed. This is a moment derived from data.                                                                                                           |
| `task`, `job`           | OmniFocus tasks are the deck's data (032 has three OmniFocus rings).                                                                                                                     |

`perform` is the runtime's verb for what happens to a press's effects, so
`perform(now)` reads as "what the deck performs then". The obvious other name
for that member, `then`, is ruled out: an object with a `then` method is a
promise to JavaScript, and `await`ing the spec would call it.

## 7. Power check against 032

| 032 wait                                        | Due work                                                                                                                                                              | What changes                                                                                                                                                                                                                           |
| ----------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Focus timer's end (`focus.ts:78-82`)            | `focus` has `endFocus({ late })` due at `endsAt`, unless paused or ended                                                                                              | `startFocus` stops waiting. The shape gains `ended`. The end now survives a restart, a push and a reinstall, and a late end plays nothing.                                                                                            |
| Lights-off timer (`govee.ts:492-494`)           | `lightsTimer` has `lightsOff({ late })` due at `offAt`. Its expected change clears `offAt`                                                                              | `setLightsTimer` stops waiting and only keeps `offAt`. Whether lights go off hours late is the deck's call in `perform`. Paradigm-simplification §5's honest state is no longer needed.                                               |
| Follow-the-sun ticks (`govee.ts:468`)           | Possible: `sun` has `tickSun()` due at the next mark after `tickedAt` while `on` (032's `nextMark`). Each tick's expected change sets `tickedAt` to its moment                                                    | The loop's run becomes a chain of due ticks that survives a restart. Kept-sources §8's liveness check (`expected` or ticked within 15 minutes) still works. Not required: a deck may keep the looping run and accept the restart. |
| Keep-awake (`caffeinate -t`)                    | None                                                                                                                                                                  | The world holds the end.                                                                                                                                                                                                             |
| Believed Do Not Disturb, mic level              | None                                                                                                                                                                  | Nothing is owed at a moment. They are restored by a press.                                                                                                                                                                           |

No power is lost. Each wait whose end must outlive the plugin becomes due
work. Short waits inside a run, such as the flash's 300 ms steps
(`govee.ts:523-541`), stay `after`s. The line between them is whether the end
must happen even if the plugin stops first. Deck-kit will have to teach that
line when this lands.

## 8. Proposed public API

**Proposed, not accepted.** These are signatures and doc wording for API
review, against the built kept-source contract and installed
`@liquideck/core` declarations. No aliases, no second spelling, no mode beside these.

### `@liquideck/core`

`KeptSourceSpec<Shape>` gains:

```ts
  /**
   * The work this kept source has due, given what is kept: the moment, and
   * what the deck performs then. Left out, or returning `undefined`, nothing
   * is due. Pure: the deck calls it whenever the data changes (when it is
   * loaded, at each write and at each take-back), so what is due survives
   * whatever the data survives, a plugin restart included.
   *
   * What it performs must change the kept data, usually by an action's
   * expected change, so that the work is no longer due. A moment is
   * performed at most once while the deck runs: work still due afterwards,
   * because its run failed and its change was taken back or because nothing
   * changed the data, is performed again only when the deck next starts.
   *
   * @param data - What is kept.
   * @returns The work due, or `undefined` when none is.
   */
  due?(data: DataOf<Shape>): DueWork | undefined;
```

```ts
/**
 * Work a kept source has due: what the deck performs at a moment, because
 * of what it keeps. The focus timer's end turning Do Not Disturb off is
 * due work: the end time is kept, so the work is still due after a
 * restart.
 *
 * @example
 * ```ts
 * due: ({ endsAt, ended }) =>
 *   endsAt === undefined || ended === true
 *     ? undefined
 *     : { at: endsAt, perform: (now) => endFocus({ late: now.getTime() - endsAt.getTime() > 60_000 }) },
 * ```
 *
 * @public
 */
export interface DueWork {
  /** When it is due, snapped to the beat unless made with `exact`. */
  readonly at: Date;
  /**
   * What the deck performs when it is due, as a press returns it. The deck
   * performs it on time while it runs, and at once when it finds the
   * moment already past: when it starts, after a push, or when the clock
   * jumped past it, as after the Mac slept. Such late work is logged.
   *
   * @param now - The deck clock as the deck performs it: `at` when on
   * time, later when late, so the deck can leave out what is wrong to do
   * late.
   * @returns What to perform: one effect, a list, or nothing.
   */
  perform(now: Date): Effects;
}
```

`MountOptions.log` gains two forms:

- late due work, performed:
  `<kept source>: what was due at <ISO moment> was performed late, at <ISO moment>`;
- due work still due after it was performed:
  `<kept source>: what was due at <ISO moment> is still due after it was performed; it is performed again when the deck next starts`.

`MountedDeck.nextDue`'s doc gains "work a kept source has due" beside an
expiry, an `after`, a poll and a reconnection. `MountedDeck.advanceTo`'s doc
says that due work falling due on the way is performed at the end of the walk.

### `@liquideck/testing`

No new member. The changed meanings:

- `fired` lists actions performed as due work, as it lists those performed by
  a press or by `perform`.
- `startDeck` with a kept source served past its due moment performs that
  work at once, as a restart does.
- `advance` performs due work it passes, at the end of the advance.

### `@liquideck/plugin`, `@liquideck/simulator` and `@liquideck/stream-deck-app`

No public API. The plugin performs due work only while a build holds the
kept data, which the kept-sources hand-over already defines, so the plugin's
internal protocol needs nothing beyond what kept sources add.

### Elsewhere, when it lands

- **Deck-kit**: `the-model` and the curator role teach `due`, the line
  between due work and an `after` (§7), that the work's effects must change
  the kept data, and that `perform` decides what lateness means.
- **Paradigm-simplification §5's** "honest state" for the lights-off timer
  is superseded, and the lights timer moves to due work.

## 9. Open questions

1. **Is resuming owed work a framework concept?** Option A leaves Do Not
   Disturb on. B breaks the model. C gives the work to the user. D and E
   store actions and payloads, and F splits the wait in two.
   *Recommendation:* yes, as one optional member on a kept source's spec
   (option G). It adds no fourth part to the model: due work is kept data
   plus the clock, which is the BRIEF's data and clock.
2. **How does a deck say what is owed and when?** *Recommendation:*
   `due(data)` on `defineKeptSource`, returning `{ at, perform }` or
   `undefined`, as §4 shows. What is due is derived from the kept data and
   never stored separately, so the two cannot disagree. The work's own
   expected change ends it.
3. **What happens to work that fell due while the plugin was down?**
   *Recommendation:* the deck performs it late, once, at once when it finds
   it, and logs that it was late. `perform` gets `now`, so the deck leaves
   out what is wrong to do late: the focus timer turns Do Not Disturb off,
   but plays nothing. Dropping late work in the framework, or a per-source
   cutoff, is rejected (§4, "Late work").
4. **How does a test show it?** *Recommendation:* as an ordinary test-deck
   test. Starting the deck with kept data served past its due moment is a
   restart. `fired` shows the late work, `logged` shows the late line, and
   `advance` shows the on-time path. No new testing member is needed. The
   framework proves restart and push hand-over through the emulated app (§5).
5. **A jump of the clock.** Should due work passed during a walk be performed
   on the way, as an `after` resolves today, or at the walk's end, so that it
   counts as late? *Recommendation:* at the walk's end. A Mac that slept
   through the end then behaves as a restart did, and a late chime is skipped
   in both cases.
6. **A kept source that no control reads.** The deck knows sources by
   reading them when it mounts, so due work on a kept source that nothing
   reads would not be found after a restart. A deck spec listing its kept
   sources would fix that, but adds registration for a case 032 never has.
   *Recommendation:* no registration. The restart test (§5) fails for such a
   kept source, and the curator teaching says a kept source with due work is
   read by the control that shows it.
7. **Retrying failed due work.** Retrying only at the next start leaves Do Not
   Disturb on after a passing Shortcut failure until a restart. Retrying on a
   cadence would add a backoff to a concept that has none.
   *Recommendation:* at the next start only, as §4 describes. Revisit when a
   deck needs it. A deck can still show the work as owed, since the kept data
   says so, and offer a press that performs it.
8. **When to build it.** The design depends on kept sources being in place.
   *Recommendation:* build it after kept sources land, with
   the focus timer as its proving case.

## Limits

- **One deck's evidence.** The waits are from whole-deck run 032. A deck
  with many timers that come and go, such as a
  reminder per meeting, would test the one-moment-per-kept-source rule. Here
  that deck would need a kept source per concern, or one whose `due` returns
  the earliest of a list. Nothing in 032 needs that.
- **Not built, not measured.** Nothing in this document was implemented or
  run. The tests in §5 are written against the proposed API and do not
  compile today. They are not a forecast of any score.
- **Built dependency.** Kept sources and field take-back are implemented;
  due scheduling and its checks remain proposed.
