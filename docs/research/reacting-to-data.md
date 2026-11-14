# Reacting to data: what a deck does when it enters a state

**Design for #301, begun 2026-11-12; updated 2026-11-13.** The motivating
case is the meeting lights in whole-deck run 032: a tap set them, but a
calendar-driven entry did not
([delivery misses, proposal 6](delivery-misses-032.md#6-react-to-data-and-the-clock),
item G06-08). Reactions and continuity of their items through a push are the
selected behavior for #301. This document explains that choice, its costs,
the public contracts under review, and the limits that remain. [Section 6](#6-how-a-test-shows-it)
defines the behavioral checks, and [Limits](#limits) describes the boundaries
that the product still has. Due work is a separate design
in [owed work](owed-work.md), not an API supplied by this change.

The short answer:

- **It is a framework concept.** No deck can do it cleanly
  with what exists or with what is being built. A fetch must not change the
  world and cannot read UI state. Due work only sees kept data, and meeting
  mode is derived from fetched data, UI state and the clock. A looping run
  has to be started by a press. [The options](#3-options) include leaving it.
- **A reaction is a press the deck makes itself.** `reaction({ read, enter })`
  reads the view as a key does and returns an item, as a container's `shows`
  does. When the item changes to a new one, the deck performs `enter`, as it
  performs a tap. The deck lists its reactions in `defineDeck`. It adds no
  fourth part to the model: a reaction reads the same data, UI state and clock
  a key reads, and returns the same effects a press returns.
- **Within a running deck, an item change enters once.** Staying in an item,
  redrawing, stale data and a replug do not enter again. A start or reinstall
  learns its starting points without entering them. A push continues matching
  items instead; it can still repeat or miss entries under the six conditions
  in [the push limits](#known-limits-at-a-push).
- **Two concepts, not one.** Due work is owed: its moment is kept data, it
  survives a restart, and work found past due is performed late. A reaction
  is not owed: its item history is transient, lost at a restart,
  and a state found at the start is a starting point, not an entry. One
  concept would need a switch between those two rules. The test between them
  is one question: must it happen even if the deck was not running when the
  state began? If yes, it is due work.
- **A test sees it in `fired`**, as it sees a tap's actions. `advance` to
  11:30 and `fired` holds the two `setLight`s. No new testing member is needed.

## Evidence

| Evidence | Location |
| --- | --- |
| The model and its vocabulary | `BRIEF.md`, "The model"; `deck-kit/skills/the-model/SKILL.md`, “UI state, its owner and its lifetime” |
| The miss and its proposal | `docs/research/delivery-misses-032.md`, G06-08 and proposal 6 |
| The designs this sits beside | `docs/research/kept-sources.md` (§3 push hand-over, §4 writes, §7 test deck) and `docs/research/owed-work.md` (§4, §6, §9 question 5). Kept sources are available; due work remains a separate design |
| What can start an action today | `packages/core/src/runtime.ts`, `MountedDeck.perform` and `Running.performAfterRun`; `packages/core/src/world.ts` (the World port contract) |
| The closest existing shape | `packages/core/src/controls.ts`, `ContainerSpec.shows`; `packages/core/src/runtime.ts`, `Running.nextDue`, `fireDue`, `advanceTo` and `resolveContainers` |
| Replug | `packages/core/src/runtime.ts`, `Running.replugged` (refetch while retaining data) |
| The surface's wake | `packages/stream-deck-app/src/surface.ts`, `hostInspectableDeck` scheduling from frames and `nextDue` |
| Push | `packages/plugin/src/live/shell.ts`, `DeckWorker.retire`, `settle` and `stop`; `packages/plugin/src/live/protocol.ts`, `ToWorker` and `FromWorker` |
| What the test deck records | `packages/testing/src/index.ts`, `TestDeck.fired`, `startDeck` and its recording world's unanswered fetch for an unserved source |
| Places | `packages/testing/src/places.ts` (`PLACES`, `made-in-its-place`) |
| Run 032, read-only | the run 032 final archive, `whole-deck-032-final-archive-049/`: the kept project at `original-evidence-archive/project/` (`project/…` below), the checklist at `original-evidence-archive/instruments/grading/checklist.json`, and the grades at `hand-grading/final-raw-grades.json` and `hand-grading/delivery-audit-report.md` |

## 1. The problem, in run 032

Run 032's meeting mode comes on two ways: by a tap on the Meeting key, and by
itself when an accepted Work meeting with a video link starts while the deck
runs. Entering it either way was to bring both key lights to 70% at 5600 K
(checklist G06-08, `checklist.json:1302-1312`). Leaving changes nothing back
(G06-09, `:1315`).

- **A tap sets the lights.** The Meeting key's `tap` returns
  `meeting.start` and two `setLight`s (`project/src/keys/meeting.tsx:25-26`,
  `:38-41`), and the test checks both actions in `fired`
  (`project/test/meeting.test.tsx:34-42`).
- **The calendar does not.** Meeting mode is derived, not stored: `meetingNow`
  works out from the calendar, the clock and the deck's UI state whether the
  mode is on (`project/src/state/meeting.ts:41-65`). When an event's start
  passes, every key that reads it changes, and nothing is performed. The
  deck's own test says so: at 11:30 the Meeting key shows the review, and
  `fired` is empty, with a comment that the lights step needs a press
  (`project/test/meeting.test.tsx:143-155`).
- **The agent named the gap.** Its notes say that only a press can start an
  action, and that closing this item needs an action started by the clock
  (`project/notes/deviations.md:7-13`).

The final grade is _changed_, charged to the agent, because the grading found
no contract that makes the lights impossible: a source's `fetch` is arbitrary
code (`hand-grading/final-raw-grades.json:865-885`;
`hand-grading/delivery-audit-report.md:23`). That is true and is not an easy
path. [Delivery misses](delivery-misses-032.md#g06-08-meeting-lights-do-not-come-on-by-themselves)
gives the cause as the framework's; option B below says why the fetch path
breaks the model.

Two facts about 032's deck shape the design:

- **The Meeting key and its row are on the Work page only**
  (`project/src/deck.ts:38-45`). The Home page has neither (`:47-52`), and on
  Saturday and Sunday the deck starts on Home (`:57`). Anything that hangs
  the lights on a control showing would miss a meeting that starts while Home
  shows.
- **A deck started mid-meeting leaves meeting mode off** (G06-05,
  `checklist.json:1261`). 032 does that by a rule in `meetingNow`: a meeting
  counts only if it started after the plugin loaded
  (`project/src/state/meeting.ts:1-10`, `:56`), and the calendar source
  reports that moment from the wall clock at module load
  (`project/src/sources/calendar.ts:59-60`, `:168-176`). So whatever sets the
  lights must not set them for a state the deck finds when it starts.

## 2. What reacting is

A reaction is a change to the world that the deck makes because what it reads
entered a state. Three properties follow, and the design keeps all three:

- **The state is anything a key can read.** Meeting mode is fetched data
  (the calendar), UI state (started or dismissed by hand) and the clock.
  Nothing about it is kept across a restart, and nothing should be.
- **It is an entry, not a level.** The lights are set once when the mode
  comes on, not again on every beat the mode stays on. Leaving and entering
  again is a second entry: a tap on Done, then a tap on Meeting, sets the
  lights again.
- **Nothing is owed afterwards.** The lights stay as set, and leaving does
  not put them back. If a deck needed the change undone later, that would be
  owed work, which the BRIEF's rule puts in the world as data: a kept source,
  with [due work](owed-work.md) where the undoing falls at a moment.

That last property is what keeps the BRIEF's rule intact. UI state still owes
the world nothing. A reaction may read UI state and change the world, but what
it does is complete once performed, as a tap's actions are.

## 3. Options

| Option | What it costs | Verdict |
| --- | --- | --- |
| **A. Leave it.** Teach that a deck sets the lights on a tap only, as 032 did. | G06-08 stays _changed_. Every ask of the form "when X happens, do Y" stays out of reach, and the agent has to explain it in the closing message. | Rejected. |
| **B. A fetch that acts.** The calendar's `fetch` sets the lights when it sees a meeting start, the grading's suggested route. | A fetch hears from the world and must not change it (the World port contract in `packages/core/src/world.ts`). The test deck answers fetches with served data and never runs them, so the lights would never appear in `fired` or be tested. A source may not import the deck's UI state (the places rule `sources-know-nothing-of-the-deck`), so the fetch cannot see a mode turned on by hand or dismissed with Done. It runs on the 60-second cadence (`project/src/sources/calendar.ts:36`), so the lights would lag the Meeting key by up to a minute. With no memory it acts on every poll; with memory in a module variable it is hidden state that a test cannot reach. | Rejected: it breaks the model. |
| **C. Ask for a press.** 032's deck: the tap sets the lights; entering by itself does not. | Already the case. It does not do what was asked. | Rejected as the answer. |
| **D. Due work.** A kept source holds "the lights were set for this meeting", and its `due` sets them at the meeting's start. | `due(data)` sees only the kept source's own data ([owed work §4](owed-work.md#4-the-design)). The meeting's start is in the fetched calendar and the mode depends on UI state, so `due` cannot know either. A source's fetch cannot write a kept source, and a UI handler cannot fire an action, so nothing can copy the start into kept data except a run, which needs a press. Widening `due` to read the view would perform the lights late after every restart mid-meeting, the opposite of G06-05. | Rejected: it cannot see the state. |
| **E. A watching run.** A long-running action watches the calendar in its run and sets the lights at each start. | A press must start it. A restart or a push ends it ([kept sources §3](kept-sources.md#3-where-it-lives)). A run cannot read UI state, so it cannot see a tap or a Done. | Rejected. |
| **F. Handlers that act.** A UI state handler may return effects. | Breaks the rule that a handler is pure and UI state owes the world nothing (the “UI state, its owner and its lifetime” section of `deck-kit/skills/the-model/SKILL.md`). It also misses the case that matters: entering by itself is not a message at all, but the clock passing a meeting's start. | Rejected. |
| **G. Effects on a container's showing.** A container gains a member performed when `shows` returns a new item. 032's meeting row already returns `"meeting"` exactly while the mode is on (`project/src/keys/meeting.tsx:56-58`). | Containers are resolved only for the page showing (`Running.resolveContainers` in `packages/core/src/runtime.ts`), and the meeting row is on Work only. A meeting that starts while Home shows, as on every weekend start, would not set the lights. It ties a change to the world to where a row of keys is drawn. | Rejected. |
| **H. A reaction.** The deck lists reactions. Each reads the view and returns an item; the deck performs its `enter` when the item changes to a new one. | The author adds one definer and one deck list. The runtime tracks another read after changes and uses the existing press path and `fired`. Continuity through a push also needs history transfer, a host clock and read analysis; their cost is weighed below. | **Recommended.** |

H supplies the missing entry behavior. Its cross-push continuity has additional costs, described under [push history](#push-history-and-its-cost). It keeps the three
properties of §2, and it puts both entries, by a tap and by itself, on one
path, so one test proves both.

## 4. The design

### Saying it

A reaction reads like a key and enters like a tap:

```tsx
// src/keys/meeting.tsx
/** The key lights as a meeting wants them on entering: 70 % at 5600 K. */
const LIGHTS_FOR_MEETING = { on: true, brightness: 70, kelvin: 5600 } as const;

/** Entering meeting mode, by a tap or by itself, brings both key lights up. Leaving changes nothing back. */
export const meetingLights = reaction({
  name: "meetingLights",
  read: (view) => (meetingNow(view.data(calendar).value, view.state(meeting), view.now).on ? "meeting" : undefined),
  enter: [setLight({ light: "keyL", ...LIGHTS_FOR_MEETING }), setLight({ light: "keyR", ...LIGHTS_FOR_MEETING })],
});
```

```ts
// src/deck.ts
export default defineDeck({ device: STREAM_DECK_PLUS_XL, pages: [work, home], reactions: [meetingLights], … });
```

- **`read(view)`** returns the item the deck is in, or `undefined` for none.
  It reads exactly what a key's `read` may: data, the deck's UI state, the
  page and the clock. Like a container's item, it is a string or a number
  and is compared with `===`, so what counts as one entry is explicit.
- **`enter`** is what a key's `tap` is: effects, or a function of the item
  and the view that returns them. The deck performs it when `read` returns a
  defined item different from the one before.
- **`name`** identifies the reaction to both the log and the next build. It
  defaults to the file and line containing `reaction(...)`. Stable, distinct
  explicit names preserve that identity when source lines move.

The Meeting key's tap shrinks to the mode alone:
`tap: ({ on, event, anchor }) => (on ? meeting.end(event?.id ?? "") : meeting.start(anchor?.id ?? ""))`.
The reaction then sets the lights for both entries. If the tap kept its own
`setLight`s, a tap would set the lights twice; the tap test below shows that
at once, since `fired` would hold four actions.

The item says what one entry is, and the deck chooses it. `"meeting"` makes
two back-to-back meetings one entry, which is "entering meeting mode". An
item of `event.id` would set the lights again at each new meeting. A deck that
wants to react to leaving returns a defined item for the off state too, such
as `"off"`; there is no separate `leave`.

### When the deck reads a reaction

- **After every event the deck handles**: an input, a `perform`, a page
  flip, a source's report or failure, a feed's events, a run's outcome, an
  expiry, and the end of a clock walk. Reading is tracked as a control's is,
  so a reaction is read again only when something it read changed.
- **After that event's own effects.** A tap's `meeting.start` is applied,
  then the reaction reads the mode as on and performs the lights. In `fired`
  a tap's own actions come first, then the reaction's.
- **In the order `reactions` lists them.**
- **Its effects are part of the same event**, so after them the deck reads
  the reactions again. Within one event a reaction enters at most once. If
  its own effects, or another reaction's, would make it enter again, the deck
  does not perform it a second time and logs
  `the reaction meetingLights: entered again within one event; not performed`.
  This stops a reaction whose effects flip its own item from looping.
- **A reaction that read the clock makes the next beat due**, as a container
  on the page showing does (`Running.nextDue`), so a surface wakes for it
  (`hostInspectableDeck` in `packages/stream-deck-app/src/surface.ts`). That beat is a wake, not a step:
  a walk does not stop on it (next section).

### Once per entry

The deck holds each reaction's last item, in memory, for as long as the deck
runs. It performs `enter` only for a change to a defined item. So:

- **Staying in a state does nothing.** Every beat of a meeting reads
  `"meeting"` again.
- **A stale source does nothing.** A failed fetch keeps the reading's value
  and marks it stale, so the item does not change. A reaction reacts to the
  data the deck shows, expected changes included, and not to `stale`.
- **A replug does nothing.** Sources are fetched again, but each keeps its
  reading until the new report (`Running.replugged`). Only a report that
  really changes the item enters it.
- **What the deck learns is not a change.** When the deck starts, its sources
  have not answered. The first data each source reports after the deck starts
  is something the deck learns: every reaction that read that source takes
  what it now reads as its starting point, without entering it. A kept
  source's load counts as its first report. A press before the first report
  still enters, since a press is a change.
- **A clock walk reacts to where it ends.** The deck reads its reactions once
  at the end of an `advanceTo` walk, with the clock at the target, not at the
  steps on the way. A Mac that slept from 11:20 to 11:45 wakes in meeting
  mode, and the lights come on at 11:45. A Mac that slept through the whole
  meeting wakes with the mode off, and nothing happens. This is the rule
  [owed work question 5](owed-work.md#9-open-questions) recommends for due
  work, so one rule covers both.
- **A reaction listed twice is refused**: `mountDeck` throws, since it would
  enter twice for every entry.

### Replug, restart, push

| Event | What the deck remembers | What is performed |
| --- | --- | --- |
| Replug | Everything: the worker and its memory stay | Nothing, unless a new report really changes an item |
| Plugin restart (app quit, crash, login, reboot) | Nothing: the last items go, as UI state goes | Nothing for what the deck finds. Each first report is a starting point, so a restart mid-meeting does not set the lights, which is G06-05 for the lights |
| Push | Retired reaction items and report evidence travel to the new build; UI state and the selected page do not | A matching name and read can continue after its source data catches up. Changed or unidentifiable reads start fresh with a reason. A failed predecessor starts fresh. An unanswered retirement waits for the old worker to stop before the new reactions start fresh; a late answer is ignored. The limits below apply |
| Reinstall | As a restart | As a restart |
| Simulator page reload | As a restart | As a restart |
| Clock jump (the Mac slept) | Everything | An entry where the walk ends, once; none for a state entered and left during the jump |

### Push history and its cost

The chosen rule continues matching reactions from the old build's last eligible
item. Without that point, a new build can repeat an entry the old build already
performed, or miss one that arrived only in the new build during preparation.
For example, the old calendar still reports no meeting while the new connection
has already reported one: using that new value as a starting point loses its
entry. Conversely, a new connection that still reports no meeting can later
enter a meeting already handled by the old connection. One shared host clock
orders observations even when the polls have different schedules.

The cheaper rule is to discard history and use each source's first successful
report after commitment as a starting point. It avoids those stale-start repeats
without a retire reply or read identity. It also discards a genuine transition
between the last old report and that first new report, including a meeting that
begins just after the old build retires and is still on when the new report
arrives. With successful polls on schedule that blind interval lasts up to a
cadence; a failed source can take longer. The motivating calendar polls every
60 seconds. This alternative loses that entry even when no other dependency
is lagging. The chosen rule preserves it when the evidence can be compared,
while accepting the narrower misses and repeats below. Neither rule guarantees
an entry for every real-world transition.

The concrete boundary is exercised by
`reaction-handover-contract.test.ts`, “observes the entry lost by taking the
first post-commit report as a starting point”. The old build reads off at :00
and retires at :20; the new build commits at :21 and receives its first on
report at :22. With the carried off point it performs one meeting entry;
with a fresh starting point it performs none. No earlier build performed that
entry. This is a controlled counterexample to the cheaper rule, not an estimate
of how often a user pushes near an entry. The choice preserves this case
because continuity through an ordinary edit is required here; no frequency or
field-performance claim is implied.

Continuity costs a cloneable token, a retire reply within the predecessor's
one-second grace, the public host operations in §9, and dependency analysis of
reaction reads. The plugin therefore includes TypeScript 6.0.3 as a runtime
dependency, loaded for deck builds rather than shell startup. Later edits to
captured objects are outside that analysis: captured values are treated as
fixed at declaration.

Read analysis is a choice with cheaper alternatives:

| Alternative | Cost or behavior sacrificed |
| --- | --- |
| An explicit stable key, checked only for equality | The author must change it whenever a read, helper, captured constant or source contract changes meaning. Forgetting keeps an old item under a new meaning and can perform or suppress the wrong entry. A stable diagnostic name alone has this same problem |
| A version supplied by the author in addition to `name` | Avoids TypeScript, but adds another public identity and an update obligation to every meaningful read edit; it cannot check that the version was changed |
| The containing bundle or module's output hash | Existing build output is cheap evidence, but an unrelated entry action, picture or declaration also changes it and discards valid continuity |
| Dependency-based analysis | Costs the compiler and has the conservative capture limits below, but separates meaningful read changes from unrelated edits automatically |

The selected analysis keeps a defined identity through unrelated effect changes
and changes it for captured constants and source contracts; these distinctions
are asserted in `reaction-identity.test.ts`. It does not claim complete
JavaScript execution analysis. An explicit key would trade those automatic
checks for a convention, while a bundle hash would frequently choose a fresh
start for an unchanged read. Either is a smaller implementation, with the
stated continuity cost. No new key/version member is introduced.

The package comparison measured the plugin and four framework packages
without and with dependency-based read analysis:

| Quantity | Before | With read analysis | Ratio |
| --- | ---: | ---: | ---: |
| Plugin npm archive | 67,410 bytes | 73,987 bytes | 1.098× |
| Four framework archives | 252,329 bytes | 270,309 bytes | 1.071× |
| Packed runtime dependencies | 5,624,997 bytes | 10,158,831 bytes | 1.806× |
| Installed file contents | 17,131,074 bytes | 41,556,835 bytes | 2.426× |
| Median warm-cache clean installation | 0.415868 s | 0.429044 s | 1.032× |

Those figures used Node 24.14.0 and npm 11.21.1 on one machine. Each installation
median used three fresh destinations, local archives, a seeded lockfile, a warm
offline cache and disabled installation scripts. Downloads and Stream Deck app
installation were excluded. Runtime dependency size sums distinct platform
archives, including esbuild; installed size sums regular-file lengths. These
conditions do not describe a cold network installation.

### Comparing a continued item

The build follows a read's helpers, fixed captures and source contracts. An
unrelated entry action does not change that identity. Captured destructuring
follows its initializer; a mutable or reassigned binding, an enclosing factory
parameter or an unresolved import supplies no identity. Such a reaction starts
fresh on every push. Names must also be unique. Two reactions sharing a name,
including unnamed instances made at one call site, cannot continue history.
Moving a default file-and-line name or moving captured definitions between
files can also start fresh.

The host passes the retired token unchanged, including across structured
cloning. Both mounts use the same observation clock, separate from the deck
clock's simulated walks. An observation must be strictly later than the carried
point. At an equal timestamp it enters nothing and the point remains pending;
only a later tracked observation can compare it. If none happens, that entry
is not recovered. Source reports keep their own times: a clock tick or failed
poll cannot date cached data anew.

This ordering cannot use the last drawn deck time alone. Two fetches may
complete at host times :00.100 and :00.101 while neither surface has yet called
`advanceTo`; both mounted clocks still equal :00.000 and both views read the
same beat. `reaction-handover-contract.test.ts`, “orders two asynchronous
reports while both deck clocks remain at mount time”, requires the :00.101
report to enter after the carried :00.100 point. A deck-clock timestamp would
treat them as equal. `MountOptions.now` is host-side observation metadata, not
a fourth input to an authored read: timers, animations and `view.now` still
use the single deck clock defined by BRIEF.md. The host dates I/O between those
clock updates without advancing simulated time. A standalone mount that does
not exchange history can omit it and use its exact deck clock.

Two commit paths describe different host situations. `commit()` with no token
is an initial mount or reinstall with no expected predecessor. The separate
`commitWithoutHistory(cause)` reports that an expected reply was lost and must
name why every reaction starts fresh, after its required reads succeed. The
data comparison starts afresh in both cases; there is no claim of a different
entry policy. Keeping the cause mandatory on the failure path prevents a host
from silently presenting a failed hand-over as a cold start, and keeps history
token validation separate from JavaScript cause validation. A token-or-cause
union would make the call shorter but combine those boundary jobs. The
explicit pair is retained; it adds no retry of failed entry effects.

Retirement ends new automatic entries, not the requested work already admitted.
If a press starts `record().whenWorked(setLight(...))`, a successful record
inside the grace still performs its returned effects and then its follow-on.
Each effect set retains the normal admission/refusal logs. After stop neither
set performs; work still open is aborted under the host's existing bound.
`reaction-boundaries.test.ts` checks that retirement suppresses a later automatic
entry while a serial result and `whenWorked` both remain performed.

The plugin waits up to one second for a retirement reply. If it receives no
reply, it cannot assume the old runtime processed retirement. It stops and
joins that worker's native termination before sending the new deck
`commitWithoutHistory("timeout")`. The candidate keeps drawing while its
reactions remain held. If termination cannot be joined, those reactions stay
held; no unproven overlap is permitted. A late history reply is ignored and
cannot change the chosen starting point or commit twice. The existing stop
and termination bounds also govern this wait. They do not extend the reply
deadline or give the old build a renewed run grace. A healthy predecessor that
answers retirement may still finish admitted work within its original grace.

Each source must reach its inherited report boundary by time or matching data.
For a feed, any retained event matching the old last event qualifies; a later
received event also qualifies. Delivery timestamps and counters are local to
each connection and do not identify an event. An empty connection cannot meet
a boundary that names an event. Each met source boundary clears independently;
an unread source's boundary remains for later branches and can cross another
push. A waiting reaction logs once per source. Equal cached data stays usable
after a failed refresh; differing cached data waits for another report. These
rules reduce staggered-poll errors, subject to the limits below.

Kept data adds a storage-order requirement. The host must wait for the old
writer's saves to finish before allowing the new build to load files. Retire
returns history but does not drain saves. A carried read compares only after
its required kept loads succeed and have comparable applied revisions. Older
saved data, an unprovable revision, a changed shape or an omitted kept dependency
can instead establish a fresh starting point, logged by cause. These starting
points can absorb an entry during the wait; they do not replay preparation.
A required unreadable source keeps the old point pending. Unknown revision
identity takes precedence over a shape reset, then an omitted dependency, then
a proven older revision. Synchronous accepted work during load is included
before choosing the new starting point; later asynchronous work is a new event.

Inputs and successful reports from another source the reaction read can ask
for a failed kept load again. Clock beats, redraws, failure delivery and reports
outside that read grant no attempt. The storage owner can withdraw this
permission through `canRetryLoad`; that is permission to load data, not a retry
of an entry that failed. Explicit requested runs and already admitted presses
continue under the same grace rules independently of automatic entries.

Reaction item history is transient runtime memory carried through a push. It
is not the UI state behind the item. A new mount initializes UI state and its page; a host can also supply page
events, independently of the history token. If Done suppressed a meeting in the old build, resetting that
suppression can make the new item `"meeting"` while the carried item is
`undefined`. That difference currently enters. Preserving a dismissal would
require a separate decision about UI lifetime or comparison inputs; it is the
sixth limit here, rather than a promise of cross-push UI continuity.

### Known limits at a push

A notice identifies a comparison that can expose a limit; it does not prove
that an entry was actually repeated or missed. The first five limits retain
the source-boundary rules. The sixth concerns a different lifetime.

| Possible result | Condition | Notice |
| --- | --- | --- |
| An entry repeats before and after a delayed event | Repeated feed content matches an older retained occurrence, and another read happens before the newest occurrence arrives | `the reaction <name>: on push: <source> used an earlier matching report` |
| Previously handled states enter again | Equal data in an older completed observation clears a boundary; a later read then uses a differing cached report still older than the old build's latest report | The earlier-matching-report notice |
| A custom host repeats entries across two pushes | It prepares a third build before the middle build commits; matching old data in the middle build forwards an earlier report time. The plugin serializes activation and avoids this preparation order | The earlier-matching-report notice in the middle build |
| Intermediate and final feed states enter again | A connection several events behind supplies an intermediate event whose receipt time reaches the inherited time, while its latest content still differs | `the reaction <name>: on push: <source> met the report time but may still lag in events` |
| Short branch visits are missed | A branch enters and leaves while a lagging polled dependency awaits its next report. With successful on-schedule polling, the wait fits within one cadence | `the reaction <name>: waiting on push: <source> has not caught up` |
| An item dismissed with Done, or left on another page, can enter again | History continues an old item while local UI state or the page restarts. The first accepted comparison has a different defined item and reads local UI or page state | `the reaction <name>: on push: UI state or page may have restarted` |

The UI/page notice is emitted once for that initial differing comparison,
including when it waits for data. A later ordinary local change after a
completed comparison does not emit it. It cannot establish whether the reset,
new data or an explicit preparation input caused the difference.

The commitment and retire messages serve reactions here. Due work has not
landed and has no caller on this path. It remains a separate design; shared
press, scheduling and clock-walk behavior can be reused when that work is built.

The cost of not surviving a restart is that an entry the deck did not see is
lost. A meeting that starts while the plugin is down does not set the lights
when it comes back. That is the point, not a gap: the deck cannot tell an
entry it missed from a state the user has since changed by hand. Whatever must
happen even when the deck was not running is owed, and belongs in a kept
source with due work (§5).

### Failures and refusals

- **A failed run is the run's.** If a `setLight` fails, the deck logs
  `setLight failed: …`, as for a tap. The entry has been made and is not
  tried again; the mode stays on. A deck that wants a failure shown reads the
  light's data, as it already does.
- **Refused effects are logged, not thrown.** There is no caller to throw to,
  so what a press would have thrown (an unknown page, an action name clash, an
  `expect` that throws) is logged as `the reaction <name>: <why>`, the same
  form as a run's follow-on effects. None of the set is performed, and the
  entry counts as made, so the line is not repeated every beat.
- **A `read` that throws** refuses the deck at mount, as a control's does,
  because the deck reads every reaction once when it mounts. After that it is
  logged once per reason as `the reaction <name>: <why>`, and the item is
  taken as unchanged.
- **After `stop`** no reaction is read or performed.

### Where else it runs

| Surface | Reactions |
| --- | --- |
| Plugin | Read and performed by the committed build |
| Simulator | Read and performed by the page, as on the plugin. A reload is a restart |
| Test deck | Read as on the plugin. Their actions are recorded in `fired` and never run. `startDeck` is a start, `replug` a replug, `advance` one walk |

### Where it lives in a project

A reaction is the designer's. It reads UI state, which a source may not
import, and it says what the deck does, as a key does. It is made in
`src/keys/`, beside the control that shows the state it reacts to: the
meeting lights beside the Meeting key, sharing `LIGHTS_FOR_MEETING`. It is
listed in `src/deck.ts`, as a key is placed there. The `made-in-its-place`
rule learns that `reaction` is made in `src/keys/`. See
[question 6](#10-open-questions).

## 5. Due work and reactions: two concepts

Both start effects without a press, and both read the clock. They still
answer different questions:

| | Due work ([owed work](owed-work.md)) | Reaction |
| --- | --- | --- |
| What it says | Work the deck owes at a moment | What to do on entering a state |
| Derived from | One kept source's data | Anything a key reads: data, UI state, the page, the clock |
| Performed | When the clock reaches the moment | When the item read changes to a new one |
| Performed once because | Its effects change the kept data, so it is no longer due | The deck remembers the last item, in memory |
| Found when the deck starts | Performed, late, and logged | A starting point, not performed |
| Survives a restart | Yes: it is a function of kept data | No. Its transient item history may cross a push, separately from UI state |
| Made by | The curator, on a kept source in `src/sources/` | The designer, in `src/keys/`, listed on the deck |

The row that decides it is the fourth. The focus timer's end must turn Do Not
Disturb off even if the plugin restarted after the end. The meeting lights
must not come on because the plugin restarted during a meeting. The rule at the
start is opposite, and each rule follows from where the memory lives: kept
data survives, so what it owes is still owed; a reaction's memory does not,
so the deck cannot tell a missed entry from a state already dealt with.

Merging them would need either a switch for the start rule, which is a mode
inside one definer, or a single rule that is wrong for one of the two. A
reaction cannot do the focus timer's end: after a restart past the end, the
first report is a starting point and Do Not Disturb stays on, which is the
bug owed work fixes. Due work cannot do the meeting lights (option D). So
they are two concepts.

The two designs can reuse the same mechanisms when due work is built:

- both perform through the press path, with the same checks and the same
  `fired`;
- both are scheduled through `nextDue` and performed by `advanceTo`, with
  one rule for a clock walk: at its end;
- both wait for the plugin's commitment signal, and only the committed build
  performs them;
- both log a refusal in the same form as a run's follow-on effects.

The question a curator or a designer asks to choose is: **must it happen even
if the deck was not running when the state began?** If yes, it is owed: keep
the state in a kept source and give it `due`. If no, it is a reaction.

**Dependencies.** Reactions use the existing source/load and press paths.
A kept load is a first report; kept storage authority also constrains push
history. Reactions do not wait for due work, and expose none of its proposed
members. A later due-work design must check any shared scheduling or commitment
assumptions against these contracts.

## 6. How a test shows it

The test deck already records every action performed and starts with the data
a test serves. A start is a start, so a test of a restart mid-state is an
ordinary test. The following is an adaptation of 032's user project, whose
helper modules are not fixtures in this checkout; it is not a runnable proof
of the shell hand-over. `calendarDay`, `MONDAY`, `NORMAL` and `worldWith` are 032's own
test helpers (`project/test/data.ts:143-145`, `project/test/world.ts`).
`startDeck` takes local times, as 032's tests do.

```tsx
import { serving, startDeck } from "@liquideck/testing";
import { describe, expect, it } from "vitest";
import deck from "../src/deck.js";
import { calendar } from "../src/sources/calendar.js";
import { calendarDay } from "./data.js";
import { MONDAY, NORMAL, worldWith } from "./world.js";

const LIGHTS_FOR_MEETING = [
  { action: "setLight", payload: { light: "keyL", on: true, brightness: 70, kelvin: 5600 } },
  { action: "setLight", payload: { light: "keyR", on: true, brightness: 70, kelvin: 5600 } },
];

/** The deck started at 11:27, three minutes before the design review. */
const beforeReview = () => startDeck(deck, { at: "2026-11-02T11:27", data: worldWith(serving(calendar, calendarDay("2026-11-02T11:27"))) });

describe("the key lights on entering meeting mode", () => {
  it("come on when the mode comes on by itself at 11:30", async () => {
    const live = await beforeReview();
    await live.advance(2 * 60_000 + 59_000);
    expect(live.fired).toEqual([]);
    await live.advance(1_000);
    expect(live.fired).toEqual(LIGHTS_FOR_MEETING);
  });

  it("come on when a tap turns the mode on", async () => {
    const live = await startDeck(deck, { at: MONDAY, data: NORMAL });
    await live.key(3, 4).tap();
    expect(live.fired).toEqual(LIGHTS_FOR_MEETING);
  });

  it("come on once, however long the mode stays on", async () => {
    const live = await beforeReview();
    await live.advance(3 * 60_000);
    await live.advance(30 * 60_000);
    expect(live.fired).toEqual(LIGHTS_FOR_MEETING);
  });

  it("come on again when the mode is ended and turned on again", async () => {
    const live = await startDeck(deck, { at: MONDAY, data: NORMAL });
    await live.key(3, 4).tap();
    await live.key(3, 4).tap();
    await live.key(3, 4).tap();
    expect(live.fired).toEqual([...LIGHTS_FOR_MEETING, ...LIGHTS_FOR_MEETING]);
  });

  it("are left alone when the deck starts with the mode already on, as after a restart or reinstall", async () => {
    const live = await startDeck(deck, { at: "2026-11-02T11:40", data: worldWith(serving(calendar, calendarDay("2026-11-02T11:27"))) });
    expect(live.key(3, 4).texts).toEqual(["Design review: dec…", "tap to end"]);
    expect(live.fired).toEqual([]);
  });

  it("are left alone by a replug", async () => {
    const live = await beforeReview();
    await live.advance(3 * 60_000);
    await live.replug();
    await live.advance(60_000);
    expect(live.fired).toEqual(LIGHTS_FOR_MEETING);
  });

  it("are left alone when the clock jumps over the whole meeting, as when the Mac slept", async () => {
    const live = await beforeReview();
    await live.advance(2 * 60 * 60_000);
    expect(live.fired).toEqual([]);
  });
});
```

Every expected value comes from the design and 032's data, not from running
anything. The review starts at 11:30 (032's own test,
`project/test/meeting.test.tsx:143-153`). The lights are 70% at 5600 K, in
the order the key lists them (`project/src/keys/meeting.tsx:26`, `:41`). At
MONDAY, 10:40, the 1:1 is on but started before the deck, so a tap turns the
mode on by hand, a second ends it and a third turns it on again
(`project/src/state/meeting.ts:31-39`). The start at 11:40 serves a calendar
that says the deck saw the review's start, so the mode is already on and the
calendar's first report is a starting point. The review ends at 12:30 and the
mode at 12:35, so an advance from 11:27 to 13:27 ends with the mode off.

The tap test is 032's own expectation (`project/test/meeting.test.tsx:38-41`)
and does not change. The 11:30 assertion that `fired` is empty, with its
comment (`:154-155`), turns into the first test above.

The framework checks the runtime behavior at three layers:

- **Core, unit.** A reaction enters on a change to a defined item and not on
  the same item. A first report is a starting point; a press before it still
  enters. A walk reacts at its end only. A reaction entering again within one
  event is logged once and not performed. Refusals and a throwing `read` are
  logged in their forms. A reaction listed twice and one whose `read` throws
  at mount refuse the deck. A reaction that read the clock makes the next beat
  due. Nothing is performed after `stop`.
- **Plugin, integration through the emulated app**, which can restart and
  push. A held candidate and a refused candidate perform no automatic entry.
  Restart or reinstall with the source already on and expect no action. For
  continuity, check which build actually observed the transition, rather than
  assuming the predecessor performs it. The cases below define that boundary.
- **Simulator.** A reload in a state performs nothing.

The hand-over checks need two mounts or the emulated plugin shell; `startDeck`
alone cannot push a replacement. With `meeting lights` entering the action
`light`, these are the required observations. Times use one host clock, source
reports are successful unless the row says otherwise, and kept-file loads wait
for predecessor saves where used.

| Case | Starting data and push | Expected result |
| --- | --- | --- |
| Entry seen by the old build | Old report off at :00, on at :30; new connection still off at :25; retire/commit at :32; new on at :55 | Only `old:light`; new data waits before catching up |
| Entry during the gap | Old off at :00; retire at :20; new successful on report at :21; commit at :22 | Only `new:light` after commitment |
| Candidate-only entry before commit | Old off at :00; new on at :20 while held; commit with old off history at :22 | No action before commitment; exactly one `new:light` afterwards |
| Missing history | Source on in the held new build; predecessor fails, or no retirement reply arrives within one second | No initial action; the cause is logged. At timeout, successor entries remain held until the old worker terminates; a late reply cannot commit twice |
| New, renamed or changed read | Old off history, new on report; change the reaction's name or read, or add it | No initial action; a starting-fresh line for no matching reaction or changed read |
| Stale cached source | Old on at :30; new off at :25; commit at :32, then on at :55 | Waiting-on-push notice, no repeated `light` when on catches up |
| Equal observation time | Old off point at :20; new on observation also at :20 | No action at commit; pending until a strictly later tracked observation. A new on report at :21 permits one `new:light` |
| Reinstall | Held new build with on data commits without history | No action; on is a starting point |
| Admitted follow-on during retirement | A press requests a run with `whenWorked`; retire while the run is open; let it succeed inside the grace | The serial result and follow-on both appear after the requested action; a later automatic entry does not |
| Timeout with a queued old data callback | Hold the old retirement/stop handling beyond the reply deadline. Resume an on event only when the new build can react | Termination precedes the new reaction commitment; only `new:light`, never a new old-build automatic entry |
| Lost dismissal | Old enters meeting, then Done makes its item absent; new UI initializes undismissed, with the same on data and a later observation | One new `light` and the UI/page restart notice: a documented repeat |
| Each source-boundary limit | Arrange repeated feed content, an older digest match, early third preparation, a multi-event backlog or a short branch during the hold | The repeated or missing entries and exact notice listed in the push-limit table |

`packages/core/test/runtime/reactions.test.ts`, `reaction-catch-up.test.ts`,
`reaction-empty-feed.test.ts`, `reaction-floor-boundaries.test.ts`,
`reaction-push-limits.test.ts`, `reaction-ui-reset-limit.test.ts` and
`reaction-handover-contract.test.ts` cover these
boundaries directly. `packages/plugin/test/live/reactions.test.ts` and
`shell.test.ts` cover shell forwarding, push and commitment. The shell must also prove retirement/timeout ordering, including late history,
through its worker boundary; in-process comparisons alone do not establish
that ordering.

## 7. The name

The thing is something the deck does by itself when what it reads changes. In
prose, "the deck reacts when meeting mode comes on" reads plainly.

**Proposed: `reaction({ name, read, enter })`, making a `Reaction`, listed
in `DeckSpec.reactions`.**

- It keeps the existing vocabulary. `read` is a control's word for what it
  takes from the view. `enter` is named for when it happens, as a key's
  `tap`, `hold`, `down` and `up` are, and has a press's type. "Item" is the
  container's word for a value compared by value, whose change shows the
  container afresh.
- It matches prior art an agent may know. MobX's `reaction` tracks an
  expression and runs its effect when the value changes, not for the first
  value: the same rule as the starting point here.

| Name weighed | Why it lost |
| --- | --- |
| `effect` | A press already returns effects: every `Do` is one, and `Effects` is a public type. React's `useEffect` would also mislead, since a reaction is no hook. |
| `trigger`, `when`, `on` | `on` is UI state's map of handlers. `when` and `trigger` name the condition, not the whole: the action is still needed. Owed work set aside the three as event words for a moment; here the event reading is right, but the words still collide or say too little. |
| `watch`, `watcher` | Says it looks, not that it acts. Also reads as the clock's word. |
| `automation` | The word in Home Assistant and Shortcuts, but long, and the whole deck is automation. It suggests a separate rule engine. |
| `rule` | The BRIEF's "the rule between them", and `PlaceRule` in testing. |
| `hook` | React hooks, which the drawing has none of, and the plugin's own hook wording. |
| `follow`, `follow-on` | A follow-on is what a run resolves to. "Follow the sun" is 032's key. |
| `transition`, `edge` | State-machine words for the mechanism, not what a deck author means. |
| `onEnter`, `entering` as the definer | Names the member, not the thing. `enter` stays as the member. |
| `subscribe`, `listener` | Suggest a stream of events, which is a feed. |

The member names weighed:

| Member | Proposed | Others weighed |
| --- | --- | --- |
| What it reads | `read`, as a key | `shows` (a reaction shows nothing); `item`, `state` (UI state's word) |
| What it performs | `enter`, a press | `perform` (due work's member, which names what, beside `at`, which names when); `then` (an object with `then` is a promise to JavaScript); `on` (UI state's) |
| Its cross-push identity and log label | `name`, optional with a file/line default | required names would burden simple standalone reactions without proving that two reads have the same meaning; explicit names remain the teaching default for continuity |

`reaction` lost one way: "React" is a library the BRIEF keeps out, and an
agent may reach for hooks. The shape answers it: a reaction is a value made at
module scope and listed on the deck, with no hook and no component.

The host names use the existing lifecycle vocabulary:

| Public name | Naming argument |
| --- | --- |
| `committed` and `commit` | The plugin already commits an accepted build; these expose that authority boundary for automatic entries |
| `retire()` | Permanently withdraws automatic-entry authority while admitted work settles; “detach” suggests a connection change that does not describe that lifetime |
| `MountOptions.now` | Uses the existing `HostOptions.now` wall-clock name; “readingTime” collides with source `Reading` and obscures that this is a clock provider |
| `commitWithoutHistory` | Names the exceptional absence of an expected token; the cause is required, unlike a first mount's ordinary `commit()` |
| `ReactionHistory` | Names the transient previous-item evidence carried between builds, distinct from UI state and persisted data |
| `ReactionHistoryUnavailableCause` | Restricts why a host lacks that evidence, rather than naming a new runtime mode |
| `canRetryLoad` | Asks permission for the existing world's load operation; it neither starts a load nor retries an entry |

`commitAfterFailedHandOver` was also weighed for the exceptional path. A
missing reply does not establish that a transfer completed and failed; it only
makes its history unavailable. `commitWithoutHistory` states that narrower fact
and requires the cause, while ordinary `commit()` needs no predecessor at all.

`name` remains optional because a location is enough to distinguish a reaction
within a standalone deck. For continuity it is identity, not merely a label:
editing the source above a default name moves that identity, and duplicated
names make both reactions start fresh. An explicit stable name avoids those
accidental changes; it does not replace the read's meaning check.

## 8. Power check against 032

| 032 item | Today | With reactions |
| --- | --- | --- |
| G06-08, the key lights on entering meeting mode | A tap sets them; entering by itself does not (`meeting.tsx:38-41`; `meeting.test.tsx:154-155`) | **Recovered.** One reaction; the tap changes the mode only. Both entries set the lights, once each |
| G06-09, leaving changes nothing back | Nothing is done | Unchanged. The reaction's item for off is `undefined`, so leaving performs nothing |
| G06-04 and G06-05, the mode by itself only for a start the deck saw | Derived in `meetingNow`, with `startedAt` from a wall-clock read at module load (`calendar.ts:59-60`) | Unchanged, and no longer needed for the lights: the starting point gives G06-05 by itself. A deck could go further, with a reaction on the event on now sending `meeting.auto(id)`, whose starting point is G06-05 itself. `startedAt` and the wall-clock read would then go. Not required |
| G08-13 and G08-14, follow the sun every 10 minutes from 16:00 to 22:00 | A looping run (`project/src/sources/govee.ts:468`), lost at a restart | Possible either way. As a reaction, `read` returns the current ten-minute mark while `sun.on` and inside 16:00 to 22:00, and `enter` sets the temperatures. Turning it on enters at once. After a restart the next tick comes at the next mark, which costs at most ten minutes of a slow change, so nothing is owed. [Owed work §7](owed-work.md#7-power-check-against-032) offered due ticks, which catch up after a restart. A reaction is the plainer fit; it reads the kept `sun`, so it needs kept sources |
| G07-22 and G17-08, the focus timer's end; G09-09, the lights-off timer | Waits inside a run, lost at a restart | Due work, not reactions: they must happen even if the deck was down at the end (§5) |
| G05-10, keep awake for an hour | `caffeinate -t` | None: the world holds the end |
| G03-19, G06-06, G11-06, G14-06, G16-05, UI that changes or closes by itself | Expiries and derivations | None. They change no world, so they stay UI state; teaching says a reaction is only for a change to the world |

These distinctions account for the original 032 behaviors: work without a
press is an entry, due work, or something held by the world. Push continuity
still has the limits in §4. Deck-kit teaches §5's question without offering
a due-work API before it exists.

## 9. Proposed public API

The reaction and history behavior is selected for #301; names and wording remain
subject to API review. This is the surface the implementation exposes, without
aliases. The runtime owns transfer records; hosts carry them without inspecting
or persisting them.

### `@liquideck/core`

| Symbol | Responsibility |
| --- | --- |
| `reaction({ name?, read, enter })`, `ReactionSpec`, `Reaction` | Define a tracked item and its entry effects; a reaction has no picture or placement |
| `DeckSpec.reactions` | List deck-wide reactions once, in evaluation order |
| `MountOptions.committed` | Default true; false draws and accepts explicit work while automatic entries are held |
| `MountOptions.now` | A host observation clock shared by successive mounts. It orders reports across builds, independently of simulated deck-clock walks |
| `MountedDeck.commit(history?)` | Enable automatic entries. Missing history means an initial mount; valid retired history continues matching items subject to report/kept-data checks |
| `MountedDeck.commitWithoutHistory(cause)` | Establish fresh starting points after the expected history reply failed or timed out, naming that cause in the log |
| `MountedDeck.retire()` | Permanently end automatic entries, return cloneable history, and let admitted work, its results and follow-ons settle until stop |
| `ReactionHistory` | Opaque transient history for a push; received from retire, passed unchanged to commit, safe to structured-clone between workers |
| `ReactionHistoryUnavailableCause` | `failed` or `timeout` for the host's unavailable-history report |
| `World.canRetryLoad()` | Optional permission for another failed kept-source load; omission permits it. It performs no load and grants no storage revision evidence |
| `KeptStore.canRetryLoad()` | The live world's storage-owner permission query, forwarded to the world's load boundary |

The lifecycle methods are public because custom surfaces also prepare and retire
mounts. Core cannot assume that every host is the plugin shell. The clock is
injected so those hosts can order observations across their workers; it is not
another clock for authoring time-dependent items. The retry queries keep a
retired file owner from reopening reads, while distinguishing ownership refusal
from an ordinary I/O failure. A distinguished rejection from `load` would tell
the runtime only after it had started that load. Ownership can be withdrawn
after an ordinary load failure, before the next allowed input/report asks to
try again. The synchronous query answers that live permission before any I/O,
without adding an ownership-error taxonomy to arbitrary load failures. It
supplies no evidence that a particular revision has been loaded. The World
port contract includes this question alongside its side-effecting operations.

A reaction's `read(view)` returns a string, number or `undefined`; `enter` has
`Press<Item>`'s effect shape. A source's first successful report is a starting
point, including a first success mid-state after failures. Feed connections
begin empty and later events can enter. Reads leave all source objects unchanged.
A failed entry is logged and is not retried. Work required after the deck was
down is due work; the reaction API introduces no due-work member.

Commit ignores calls on committed, retired or stopped decks. Retire returns
the same token on repeated calls, including after stop, and cannot be undone by
commit. An unknown unavailable-history cause is logged and treated as failure;
a malformed history token is treated as unavailable. See §4 for source and
storage ordering and the six push limits.

`MountOptions.log` describes refusals, fresh starts, wait conditions and the
notices in §4. `nextDue` includes the next beat when a reaction reads time, and
`advanceTo` reads reactions at the walk's end. Refused reaction effects log
rather than throwing to a missing input caller.

### `@liquideck/testing`

There is no new test-deck member. `fired` records reaction actions in order;
`startDeck` takes starting points from served data; `advance` performs one
clock walk; `replug` keeps item history. A new `startDeck` represents a restart,
not a push. `checkPlaces` permits reactions in `src/keys/` and their list in
`src/deck.ts`.

### `@liquideck/stream-deck-app`

`HostOptions.committed` passes the held-mount choice to core. `HostOptions.now`
also supplies the observation clock. `HostedDeck.commit(history?)`,
`commitWithoutHistory(cause)` and `retire()` mirror core while the surface
routes slots, pages and timers. Both hosts must share the clock and honor
core's kept-save ordering. These operations are public for callers that host
prepared decks on app slots.

### `@liquideck/plugin` and `@liquideck/simulator`

The plugin's shell/worker protocol carries a retire request and history reply,
commit with history, and commit with an unavailable-history cause. Protocol 10
requires reinstalling a shell from an older protocol. The shell serializes
activations, retires the old reaction authority and separately drains its kept
writer before opening new kept reads. The public kept-file store supplies the
retry query through `KeptStore`. Reactions add no simulator command or authoring
member: the simulator mounts committed, and a page reload starts fresh.

### Teaching and placement

BRIEF.md and deck-kit describe entry effects, their difference from a UI
picture, and the requirement that time away cannot satisfy. A reaction normally
gets its own `src/keys/` file; it may stay in a key file to read a constant
owned there. The designer imports source/action definitions and asks the
curator for missing world operations. The reader follows listed reactions and
their entry order as well as presses. Teaching changes are recorded in the
whole-deck instrument log; they do not retroactively change earlier results.

## 10. Open questions

1. **Is reacting a framework concept?** A fetch breaks the model, due work
   cannot see the state, a watching run needs a press, handlers that act break
   UI state's rule, and a container's showing misses other pages.
   *Recommendation:* yes, as one definer and one `DeckSpec` member (option H).
   It is not a fourth part: a reaction reads the model's three parts and
   returns what a press returns.
2. **One concept with due work, or two?** *Recommendation:* two (§5). Their
   start rules are opposite, because one's memory is kept data and the other's
   is the deck's. Build the shared parts once: the press path, the walk rule,
   `nextDue` and the commitment signal.
3. **What is a reaction's starting point?** Taking the state found at mount as
   an entry would set the lights at every push during a meeting. Waiting until
   every source a reaction read has answered would leave a reaction silent
   forever in a test that does not serve one of its sources, since the test
   deck never answers an unserved fetch (`startDeck`'s recording world in `packages/testing/src/index.ts`), and
   would swallow a tap made before the first report. *Recommendation:* a
   source's first report is a starting point for the reactions that read it;
   every other change can enter. The cost is in [Limits](#limits).
4. **A clock walk.** React at each step, as a container resolves today, or at
   the walk's end? *Recommendation:* at the end, as owed work recommends for
   due work. A sleep through a whole meeting then does nothing, and a sleep
   into one sets the lights on waking.
5. **A `leave` member?** G06-09 asks for nothing on leaving, and no 032 item
   reacts to leaving. *Recommendation:* no. A deck that needs it returns a
   defined item for the off state and enters that. A change on leaving that
   undoes the entry is owed, and a reaction is the wrong tool for it (§2).
6. **Where a reaction is made.** In `src/keys/`, beside the control that shows
   the state, or in a place of its own, such as `src/reactions/`?
   *Recommendation:* `src/keys/`. A reaction is the designer's, it shares
   constants with the key that shows its state, and a new place adds a
   `PlacePath` and another place for agents to learn for one 032 case.
   Revisit if decks grow many.
7. **Should `fired` say what performed an action?** *Recommendation:* no. A
   test knows by the step it took: a tap, an `advance` or a serve. A reaction
   and the tap it replaced fire the same actions, which is what the tap test
   relies on.
8. **What a reaction may perform.** Actions only, or anything a press may
   return? *Recommendation:* anything a press may: actions, messages and a
   page. One `Effects` type is simpler than a narrower one, and 032's
   `meeting.auto(id)` (§8) needs a message. Deck-kit teaches that UI which
   follows data is derived in `read`, not latched by a reaction, unless the
   ask is about an entry, as G06-05 is.
9. **Retrying a failed reaction.** *Recommendation:* no. A reaction is done
   once its effects are performed, whatever their runs do, as a tap is. The
   failure is logged, and the deck shows the light's real data.

10. **How should a push obtain its starting point?** *Recommendation:* carry
    matching reaction items and wait for comparable reports. Starting from the
    first post-commit report is cheaper but loses transitions after the last
    old report even when no other dependency is behind. The cost is TypeScript
    read analysis, a protocol reply and host APIs, plus the six documented
    limits. Revisit this tradeoff if those costs outweigh the recovered entries.

11. **Should history restore a dismissed UI item?** *Recommendation:* keep UI
    local and accept the documented repeat, with its notice. Copying the UI
    value would change its ownership/lifetime; treating every UI-reading
    reaction as new would also discard real data entries observed during an
    edit. Authors must record this limitation when a local dismissal matters,
    rather than promising that it survives a push. Revisit only with a separate
    UI continuity contract, not by silently changing item comparison.

## Limits

- **Source and UI boundaries still matter.** The first successful polled or
  kept report cannot distinguish learning from change. If a calendar first
  succeeds at 11:35 after failing since startup, its meeting is a starting
  point and performs no light action. A feed reconnect can also re-deliver
  content; authors should identify an event by its domain ID rather than its
  local receipt timestamp.
- **A push is bounded continuity.** The six cases in
  [Known limits at a push](#known-limits-at-a-push) can repeat or miss entries.
  In particular, Done and page choices are local UI; item history does not
  restore them. Equal-time observations also enter nothing until a later
  tracked read permits comparison.
- **Retirement requires evidence.** An answered retirement preserves admitted
  work and prevents new automatic entries. Timeout alone proves neither; the
  plugin must join termination before another build reacts. Tests must cover
  held-candidate silence, entries observed by either build, open-run follow-ons,
  late history, storage ordering and every stated push limit through workers.
- **The reply deadline depends on responsiveness.** Measure retirement-request
  to history-reply latency over a series of installed-plugin pushes with open
  runs and polling sources, under ordinary and loaded machine conditions.
  This observation gates retaining carried-history continuity and the one-second
  reply bound. If healthy builds routinely time out, fresh starts erase its
  benefit and that choice must be reconsidered. An emulated app can prove
  ordering and failure behavior, not real-app latency.
- **The original example has narrow evidence.** Run 032 supplies the meeting
  use case; the §6 user-project code remains an adaptation of that archived
  project. Current executable framework tests establish only their asserted
  boundaries, not the behavior of every authored deck or every real event.
- **Due work remains separate.** Reactions use available kept-source behavior
  but do not supply due-work APIs or assume they have landed. Future reuse of
  commitment and walk rules needs its own validation.
