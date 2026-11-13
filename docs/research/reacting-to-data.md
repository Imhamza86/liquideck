# Reacting to data: what a deck does when it enters a state

**Proposal, 2026-11-12; design only.** Today only a press, a host's
`perform` or a run's follow-on effects can start an action. So a deck cannot
act when what it reads enters a state, such as "on entering meeting mode, set
the key lights". In whole-deck run 032 the meeting lights came on for a tap
and never when the calendar turned meeting mode on
([delivery misses, proposal 6](delivery-misses-032.md#6-react-to-data-and-the-clock),
item G06-08). This document answers the questions that gap needs before
anything is built: whether reacting is a framework concept, how it relates to
[due work](owed-work.md), how a test sees it, how it avoids acting twice for
one entry, and what happens across a replug, a restart and a push. The
authoring API remains proposed and is collected in
[its own section](#9-proposed-public-api) and goes to API review before
anything is built.

The short answer:

- **It is a framework concept, and a small one.** No deck can do it cleanly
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
- **One entry, one performance.** The deck remembers each reaction's last
  item in memory and performs `enter` only when the item changes to a
  different, defined one. Staying in the state, redrawing, a stale source and
  a replug do nothing. The first data a source reports after the deck starts
  is something the deck learns, not a change, so a restart or reinstall that
  finds meeting mode on does not set the lights again. A push carries the
  predecessor's reading history as described below, rather than treating every
  candidate reading as a new starting point. Kept revision provenance prevents
  an older loaded value from becoming a false transition (§4).
- **Two concepts, not one.** Due work is owed: its moment is kept data, it
  survives a restart, and work found past due is performed late. A reaction
  is not owed: its memory is the deck's, lost at a restart as UI state is,
  and a state found at the start is a starting point, not an entry. A push
  can preserve that memory through the predecessor's last reading. One concept
  would need a switch between the two restart rules. The test between them
  is one question: must it happen even if the deck was not running when the
  state began? If yes, it is due work.
- **A test sees it in `fired`**, as it sees a tap's actions. `advance` to
  11:30 and `fired` holds the two `setLight`s. No new testing member is needed.

## Evidence

| Evidence | Location |
| --- | --- |
| The model and its vocabulary | `BRIEF.md`, "The model"; `deck-kit/skills/the-model/SKILL.md:99-100` (a handler cannot fire an action) |
| The miss and its proposal | `docs/research/delivery-misses-032.md`, G06-08 and proposal 6 |
| The designs this sits beside | `docs/research/kept-sources.md` (§3 push hand-over, §4 writes, §7 test deck) and `docs/research/owed-work.md` (§4, §6, §9 question 5). Neither is on `main` yet |
| What can start an action today | `packages/core/src/runtime.ts` (`MountedDeck` and its `perform`; the private `perform` of a run's follow-on effects); `packages/core/src/world.ts:1-20` (module comment) |
| The closest existing shape | `packages/core/src/controls.ts:192-226` (`ContainerSpec.shows`, an item compared by value); `runtime.ts:813-832` (`nextDue`), `:834-852` (`fireDue`), `:860-872` (`advanceTo`), `:1393-1419` (containers resolve for the page showing only) |
| Replug | `runtime.ts:1173-1186` (sources fetched again; readings kept until the next report) |
| The surface's wake | `packages/stream-deck-app/src/surface.ts:240` (next frame or `nextDue`) |
| Push | `packages/plugin/src/live/shell.ts:1-14`, `:65-71`; `packages/plugin/src/live/protocol.ts:24` (what the shell tells a worker) |
| Push observation ordering | At the published PR 365 revision `8b071e2`, `packages/core/src/runtime.ts:1304-1308` discards preparation history at commit; `packages/plugin/src/live/shell.ts:847-854` releases predecessor storage at acknowledgement without a detach/history reply. This is evidence for the gap, not an implementation of the contract below. Independent 30-second polls produce §4's two histories |
| What the test deck records | `packages/testing/src/index.ts:200-201` (`fired`), `:597-608` (`startDeck`), `:461-469` (an unserved source never answers) |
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
| **B. A fetch that acts.** The calendar's `fetch` sets the lights when it sees a meeting start, the grading's suggested route. | A fetch hears from the world and must not change it (`packages/core/src/world.ts:4-6`). The test deck answers fetches with served data and never runs them, so the lights would never appear in `fired` or be tested. A source may not import the deck's UI state (the places rule `sources-know-nothing-of-the-deck`), so the fetch cannot see a mode turned on by hand or dismissed with Done. It runs on the 60-second cadence (`project/src/sources/calendar.ts:36`), so the lights would lag the Meeting key by up to a minute. With no memory it acts on every poll; with memory in a module variable it is hidden state that a test cannot reach. | Rejected: it breaks the model. |
| **C. Ask for a press.** 032's deck: the tap sets the lights; entering by itself does not. | Already the case. It does not do what was asked. | Rejected as the answer. |
| **D. Due work.** A kept source holds "the lights were set for this meeting", and its `due` sets them at the meeting's start. | `due(data)` sees only the kept source's own data ([owed work §4](owed-work.md#4-the-design)). The meeting's start is in the fetched calendar and the mode depends on UI state, so `due` cannot know either. A source's fetch cannot write a kept source, and a UI handler cannot fire an action, so nothing can copy the start into kept data except a run, which needs a press. Widening `due` to read the view would perform the lights late after every restart mid-meeting, the opposite of G06-05. | Rejected: it cannot see the state. |
| **E. A watching run.** A long-running action watches the calendar in its run and sets the lights at each start. | A press must start it. A restart or a push ends it ([kept sources §3](kept-sources.md#3-where-it-lives)). A run cannot read UI state, so it cannot see a tap or a Done. | Rejected. |
| **F. Handlers that act.** A UI state handler may return effects. | Breaks the rule that a handler is pure and UI state owes the world nothing (`the-model/SKILL.md:99-100`). It also misses the case that matters: entering by itself is not a message at all, but the clock passing a meeting's start. | Rejected. |
| **G. Effects on a container's showing.** A container gains a member performed when `shows` returns a new item. 032's meeting row already returns `"meeting"` exactly while the mode is on (`project/src/keys/meeting.tsx:56-58`). | Containers are resolved only for the page showing (`runtime.ts:1393-1397`), and the meeting row is on Work only. A meeting that starts while Home shows, as on every weekend start, would not set the lights. It ties a change to the world to where a row of keys is drawn. | Rejected. |
| **H. A reaction.** The deck lists reactions. Each reads the view and returns an item; the deck performs its `enter` when the item changes to a new one. | One definer, one optional `DeckSpec` member, and one more kind of thing the runtime reads after each change. It shares the press path, the refusals and `fired` with every other way effects are performed. | **Recommended.** |

H is the smallest addition that does what was asked. It keeps the three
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
- **`name`** is for the log, as a state's is, and defaults to the file and
  line `reaction(...)` was called at.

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
  on the page showing does (`runtime.ts:824`), so a surface wakes for it
  (`stream-deck-app/src/surface.ts:240`). That beat is a wake, not a step:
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
  reading until the new report (`runtime.ts:1173-1186`). Only a report that
  really changes the item enters it.
- **What the deck learns is not a change.** When the deck starts, its sources
  have not answered. The first data each source reports after the deck starts
  is something the deck learns: every reaction that read that source takes
  what it now reads as its starting point, without entering it. A kept
  source's load counts as its first report. A press before the first report
  still enters, since a press is a change. A push with a matching transferred
  starting point uses the comparison below; the first successful candidate
  report can be a later observation, rather than a cold-start baseline.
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
| Push | The detached predecessor supplies each matching point's item, host reading time and kept revision map | Candidate comparison needs a later reading with eligible kept revisions. Older loads and unchanged beats of them cannot enter; unknown provenance starts the affected reaction fresh, logged |
| Reinstall | As a restart | As a restart |
| Simulator page reload | As a restart | As a restart |
| Clock jump (the Mac slept) | Everything | An entry where the walk ends, once; none for a state entered and left during the jump |

A candidate mounts uncommitted and may read data, but performs no reaction.
Before it commits, the predecessor detaches: it stops reading reactions and
starting new follow-ons while already accepted work keeps its existing settling
opportunity. Its reply carries each reaction's last item, the time that item was
read, its name, reading identity and kept revisions used by that reading. Copy
the last eligible comparison point; detach must not call read again or refresh
its timestamp. Ignored older readings never replace a carried point.
A reaction with no completed predecessor point starts fresh with the
no-completed-predecessor-reading reason. Only after the reply may the candidate
commit against the available points.
With that reply, there is no interval where both builds are enabled to enter
reactions. A short interval with neither enabled does not erase their recorded
observations.

A reaction matches only when its name and reading contract are unchanged across
the builds: the same sources and the same derivation of its item. This is not
JavaScript function-object identity, and equal current values do not prove a
match. Nor must the two observed items be equal: their difference is precisely
what can establish an entry. A change to enter alone does not change the reading
contract or replay an existing entry. When a read changes under the same name,
a name changes, or an unchanged reading cannot be established, use the
candidate's own current reading as a fresh baseline and perform nothing for
that baseline. Log the reaction's name and why it started fresh. Subsequent
ordinary changes still enter normally.

For a matched reaction, install the predecessor's last item as the comparison
point. Compare the candidate's latest completed observation only if its recorded
time is strictly later than the transferred time and its kept dependencies
qualify under the revision rule below. Older/equal times or rolled-back kept
revisions cannot replace the point. If there is no later observation yet, keep the point
until the candidate actually reads again. Do not give a cached observation a
new timestamp merely because commit was called, and do not replay every state
passed during preparation. A later, defined item different from the point enters
once under the normal entry rule. A real undefined item is a valid last reading;
it is distinct from having no recorded reading at all. A polled/kept source
still loading supplies no completed observation. With a matching point, its first
successful candidate report may establish an entry only if its time and kept
revisions qualify; a proven older load stays ineligible even on later unchanged
beats. If another push occurs before an eligible own reading, forward the carried
item, original time and revision map; do not export an ignored preparation/load
reading or the next detach time.

All reading times use one host clock through the existing timing seam, including
preparation, detach and commit. Do not compare worker-local clocks or refresh a
reading's time at transfer. Tests inject the same fake clock into both builds
and keep the source's actual cadence; no accelerated polling or wall-time margin
is needed to make the cases pass. Reading identity is internal transfer metadata,
not another author-supplied name or a field a deck has to persist.

A failed predecessor, or one that cannot produce a detach reply within the
existing grace, cannot supply trusted history. Use the existing retirement path
and commit the candidate with fresh baselines from its own readings. This gives
up entry continuity rather than extending the wait. Log each affected reaction;
an eventual old reply cannot change a baseline after fallback commit. Late
replies must also be tied to their generation so they cannot commit or re-enable
a replaced candidate. A reaction added or renamed during a push similarly starts
fresh; a removed reaction has nothing to enter in the candidate.

The log form, once for each affected reaction on that push, is:

```text
the reaction <name>: starting fresh on push: <reason>
```

The reasons are `its reading changed`, `no matching predecessor reaction`,
`the predecessor failed`, `the predecessor did not reply within its grace`,
`its reading could not be established`, `no completed predecessor reading`,
`its kept revision could not be established`,
`a carried kept source is no longer read`,
`its kept data went back to an older saved revision`, or
`its kept data was reset for a changed shape`.
Do not include the item or source data in these lines. A normal first mount is
not a failed push and needs no such warning. Fresh baselines fire nothing;
these warnings do not claim that no entry was missed during a failed hand-over.

Kept-file ownership remains separate from reaction commitment. The successor
can react to available data once committed against the transferred points, even
while its kept loads wait. The predecessor retains file access through
retirement and the bounded covering-save drain, as
[due work's push boundary](due-work.md#commitment-detach-and-file-ownership)
specifies. Successor kept reads complete afterwards, so due work needs no separate
settlement latch or receipt. Shared commitment does not transfer due attempts.

#### Kept data and unsaved starting points

A reaction observes expected changes before saving finishes. Its carried item
can therefore be ahead of the files. A focus end can enter idle from E in
memory while storage still holds U. The successor must not interpret a later
load of U as a new focus or enter idle again just because due work replays E.
Time alone cannot distinguish a newer reading from an older stored revision.

Each transferred point carries these internal fields:

- reaction name and reading identity, matching the same sources and derivation;
- last eligible item, including a real undefined item, and its original reading
  time on the shared host clock;
- for each kept dependency used by that reading, its source identity and applied
  revision, qualified by the owning-generation lineage.

The [hand-over dependency contract](due-work.md#hand-over-dependencies) defines revision
identity, the report, loaded-value binding before and after the drain, and unchanged
forwarding through an intermediate build. A reaction point's reading revision stays distinct
from a source's held/saved report and a file's storage receipt. These internal records do
not change the data-only file format.

Retain the carried dependency set without eager loads for it. A source counts as
omitted by the current branch only on a complete observation, whose actual reads
have all completed or failed. A loading kept source or unanswered poll makes the
evaluation incomplete. Carried sources not reached through that read stay
pending; no unread-source reason is chosen from the provisional branch.

#### Read retry

A failed source still read by the current branch retries once per ordinary input
and once per qualifying successful report from another source. Which reports
qualify remains an [open question](due-work.md#open-questions). Clock beats
never trigger a retry. At most one retry is in flight; other readers join it. A
retry's own failure starts nothing. Retrying is unavailable only while the
profile is under the unconfirmed-writer rule or its store has been released.

#### Recovery completion

A complete observation may resolve a carried source as unread. Unavailable or
unprovable revision evidence resolves it as unknown for its separate reason.
These resolutions do not start a baseline while any carried source is proven
older and short of its recovery boundary. Record candidate observations without
entering or changing the held point, including changes made by ordinary input.
This preserves the first-check protection even if the older value itself makes
the branch stop reading another carried source.

An older non-due source's boundary is its first successful load; an older due
source also completes its first check of that loaded record. Include immediate
replay writes and reaction processing. Failed loads complete neither boundary.
No work/future, empty plan, planning failure/refusal, busy group and open body
all complete the turn; it never waits for the external body's settlement. Later
writes cannot erase a still-required boundary, and no retry restarts one that
has finished.

After all required boundaries pass, use the current observation with usable read
values rather than an older branch. A newer evaluation with outstanding reads
still waits. Baseline eligibility when an observation reached a failed read or a
poll without a value is [open](due-work.md#open-questions), owned by PR 365;
“completed or failed” determines omission, not the answer to that gate. Recheck
omission at the final observation: a source dropped by U can be read again after
replay and match, clearing its unread cause.

For the three established causes, select one line with no baseline entry:

- Unknown provenance uses `its kept revision could not be established` and
  takes precedence over the other two causes.
- An omitted source uses `a carried kept source is no longer read`.
- With neither cause left, the proven-older case uses the rollback reason.

Shape reset's hold ordering and precedence remain an [open
question](due-work.md#open-questions) for its implementation slice.

All use the existing `the reaction <name>: starting fresh on push: <reason>`
form, once at completion. No provisional unread line fires during the hold.
Matched readings with no recovery compare normally, using strictly later times
and qualified revisions. A still-read failed source remains pending while
retrying is possible. Omission resolves that source's classification; the
failed-read completion question still governs whole-reaction baseline
eligibility. There is no extra metadata wait or timer.

If non-due dnd loads its older value while due focus is pending, dnd alone
cannot rebase the reaction. Keep the carried idle point through focus's first
successful U load and synchronous E replay; dnd still behind prevents an idle
entry during that replay. Then rebase once to the latest idle observation: A
idle once, B zero, one rollback line. No temporary fresh focusing baseline can
be installed between these loads. A later calendar/clock entry uses the fresh
point normally.

A real press can be absorbed too: when a queued start-focus press writes F after
load but before the first check, the future end is scheduled and the press body
runs. The rebase takes focusing as baseline, so its focusing reaction does not
enter. The rollback line records the fresh start; it does not identify the lost
press entry. This is a stated continuity limit, not input cancellation.

An unread fresh start can absorb an entry too, a press's included. Done can make
a complete off branch omit a failed dnd read. Its off state then becomes the
fresh baseline, without the off entry. The distinct unread-source line names why
the fresh start happened; it does not identify the absorbed entry. Done's body
and save proceed normally. This limit sits beside the recovery-press limit above
and is not a cancellation of ordinary input.

A replay that instead writes E asynchronously after the all-resolved rebase can
enter idle again. Its earlier first check may have established a fresh focusing
baseline while the end body was still open. The rollback reason describes the
fresh start's cause; it does not say which entry may repeat. Another push before
recovery forwards the carried point, not a partial baseline or a new timestamp;
after recovery it forwards the fresh point and cannot revive the old hold.

The [open recovery questions](due-work.md#open-questions) identify the
failed-read finish gate, retry-report scope and shape-reset ordering to resolve
with their implementation owners. Current healthy-data walks do not settle those
cases.

Delivery ownership and first-check notifications follow the [hand-over
dependencies](due-work.md#hand-over-dependencies). Carried sources still read
remain in the resolution set; omitted ones use the unread reason, without being
loaded only for recovery.

The [file hand-over](kept-sources.md#3-where-it-lives) follows retirement and
the covering-save drain, sharing the one-second deadline from the first detach
request. Active already-dispatched due bodies can write without parking before
release; parked writes and new continuations stay refused. Saving E in time
usually eliminates the rollback altogether. If a save fails and leaves a proven
U revision older than the carried point, retain that proof and ignore U through
the all-carried-dependency recovery boundary. Save failure alone does not mean
provenance is missing. A newer saved take-back, conversely, is eligible: an
actual restored state is not a stale load.

Before file hand-over, an observation waiting on a kept read or poll is
incomplete. It cannot classify an unreached carried source as omitted. Once
complete, an unread or unavailable source is resolved but its fresh baseline
still follows every proven-older hold. Inherited report entries remain intact
and forward independently of that current branch classification.

At completion the baseline fires nothing. Late provenance cannot revise it;
subsequent changes enter normally. Unknown fresh starts may absorb the entry
that dropped a read, including a press's entry, while its body and save proceed.
A later replay may enter again. Missing history keeps its existing fallback.
Shape reset's combined recovery ordering remains an [open
question](due-work.md#open-questions); an unread carried source uses its
distinct reason.

#### Push walk on a 30-second source

These are prospective fake-clock assertions, not executed examples. All times
below are seconds within `2026-11-13T11:00:00Z`; both mounts use that host clock.
The source polls every 30 seconds. Meeting entry fires one lights action. A and
B label the predecessor's and candidate's recording outputs; snapshots are taken
after A has detached, without performing another read.

| Case                                | Observations and hand-over                                                                                                                                  | Expected entry and log                                                                                                                                                                                                                                                           |
| ----------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Candidate saw the new state first   | A reads no meeting at :00. Meeting starts :10. B reads meeting at :20. A detaches and replies at :22, then B commits.                                       | B's :20 reading is later than A's :00 point: B enters once at commit. A cannot react to a :30 report; B's :50 and 11:01:20 readings add nothing. Total: A zero, B one. No fresh-baseline warning.                                                                                |
| Predecessor already entered         | B reads no meeting at :25. Meeting starts :27. A reads meeting and enters at :30. A detaches/replies before B commits at :32.                               | B's :25 reading is older and ignored. Its :55 and 11:01:25 meeting readings equal A's transferred item: no B entry. Total: A one, B zero. No fresh-baseline warning.                                                                                                             |
| Reading changed under the same name | Same source, but meetingLights now returns event.id rather than the meeting-mode item; B's first completed reading is at :20, detach/reply at :22.          | Do not compare different derivations: fresh baseline, no entry at commit, one its-reading-changed line. Repeat with a different source under the same name, including equal item values, to reject name-only/value-only matching. A later real item change can enter.            |
| Reaction renamed                    | B has a new reaction name for the same source and derivation, with its meeting reading at :20 and reply/commit at :22.                                      | No matching predecessor name: fresh baseline, no initial entry, one no-matching-predecessor-reaction line naming B's reaction. A later off/on transition can enter normally.                                                                                                     |
| Predecessor does not reply          | B reads meeting at :20; request detach at :22 and withhold its reply until after the existing grace.                                                        | B stays uncommitted until timeout, then starts fresh with meeting and logs the missing-reply reason. No baseline entry and no entry from a late reply. Repeat with a failed predecessor and the failure reason. Due admission remains behind its separate retirement/read gates. |
| Equal reading times                 | Both recorded readings have the same host timestamp at detach.                                                                                              | B's equal-time reading cannot supersede A's point; wait for an actually later observation. Do not invent an order by rounding to beats or retimestamping at commit.                                                                                                              |
| Two pushes before B polls again     | A enters meeting at :30. B's :25 no-meeting observation is ignored when it commits at :32. C reads meeting at :33; B detaches/replies and C commits at :34. | B forwards A's meeting point with its :30 time. C's :33 value equals it, so no new entry at commit or its 11:01:03 poll. Total: A one, B and C zero.                                                                                                                             |

#### Push walk with an unsaved kept end

File-backed proven-older cases require slice B's receipts; cases labelled
before B exercise the minimal report's matched or unknown binding. Comparator
unit cases can use constructed provenance independently.

These are prospective file-backed fake-clock assertions. T is the focus end;
U/r0 maps to focusing and E/r1 to idle. A enters idle once at T. Its processed
detach reply carries idle, T and focus/r1 before B commits. Retirement/drain
precedes B's later kept load. Inspect both builds and subsequent unchanged beats.
Unless a row drops a read, the current branch reads every carried kept source;
ordinary shared loads may therefore remain pending. No recovery-only load is
part of these assertions.

| Persistence case                         | Stored revision                                                                      | Expected reactions                                                                                                                                                    |
| ---------------------------------------- | ------------------------------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| E saved before hand-over                 | B loads E/r1                                                                         | No reverse focusing or second idle entry. A idle once, B zero; no owed end to replay.                                                                                 |
| E was queued behind U in core            | Drain issues E while A still holds files and completes it in time                    | B loads E/r1, with no due replay or reaction entry. Commitment does not refuse the save.                                                                              |
| E save fails; older revision proved      | B loads U/r0 with valid provenance                                                   | Suppress load; first check replays E: A idle once, B zero. Then rebase/log older revision. Later normal changes enter without another kept write.                     |
| Issued E save reaches the drain deadline | Host deadline warning; B loads proven U/r0                                           | Suppress through first check, then rebase/log. Unconfirmed revocation or revision instead uses unknown fallback. No extra grace.                                      |
| Real failure take-back saved             | After idle/r1, A fails and restores U/r2; covering save succeeds                     | B's later U/r2 load is a genuine newer change and may enter focusing once. This is not suppressed as rollback to r0.                                                  |
| Genuine successor focus                  | B has rebased after its first loaded-record check                                    | New focus enters focusing once, then idle at its later end; no old kept-write condition survives the rebase.                                                          |
| Calendar plus one kept source            | Calendar plus non-due DND/r2, carried DND/r3                                         | At the first successful DND load, fresh baseline/log with no entry: this is the only carried kept dependency. A later meeting enters once; no toggle needed.          |
| Another push while B is behind           | B carries idle/T/r1 before its first-check boundary                                  | B's load may be open or failed. Forward the point, inherited revision pair and untouched receipt unchanged; C resolves them without a spurious unknown reset.         |
| Missing saved-revision provenance        | Loaded value cannot be tied to a saved revision                                      | After any proven-older holds, use the kept-revision fresh baseline with no entry; ignore late evidence. A later replay may enter again without an older hold.         |
| Non-due source alone                     | A kept preference loads r2 while its point used r3                                   | Rebase at first successful load, no entry, older-revision reason once. A later real preference or clock change enters normally.                                       |
| Due check fails, refuses or does nothing | Older record: error/refusal, future/none, empty plan, waiting group or open body     | Complete this source's check; rebase/log only after every carried dependency resolves. Due wait/body remains owned and does not extend its boundary.                  |
| Several older kept sources               | Non-due load plus due-source first check complete in their one-time boundaries       | After both required boundaries, one whole-reaction fresh baseline/log. Later calendar entry runs once; no new wait is acquired and no external call extends recovery. |
| Shape invalid on successor               | Shape reset alone; initial has a new successor revision                              | Fresh baseline with shape-reset line, no entry. Combined holds/reason ordering remain open for the shape-reset slice. Later valid writes enter normally.              |
| Unconfirmed old writer                   | Release request exceeds two seconds or failed-worker native join exceeds ten seconds | Hand over with the host unconfirmed-release line and unknown-revision fresh fallback. A late old save can still overwrite; no exclusive-writer proof.                 |

| Recovery case                                      | Required observations and output                                                                                                                                                                                                                                                                       |
| -------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Disk full; non-due dnd/r2 answers before due focus | A carried dnd/r3 and idle from focus E/r1. B commits, proves dnd older, but focus provenance is pending: no rebase or log yet. Focus then loads U/r0; first due check replays E synchronously while dnd remains behind. Rebase once to idle. A idle once, B zero; one older-revision line.             |
| Focus read fails, then succeeds                    | PR 365 must settle the completion gate. Proposed: retain the point through failure, successful load and first check, with no extra idle entry. This is not an accepted failed-read baseline rule.                                                                                                      |
| Post-success end writes asynchronously             | A's successful ended write entered idle but its save failed. After all carried loads resolve, B's first check starts an end with no expected E, then rebases to focusing with no entry and one rollback line. Later world success writes E: B enters idle once. Total idle entries two, one per build. |
| A carried source matches while another is older    | Wait until every carried source has resolved. The matched source needs no recovery check; the older due source needs its first successful load/check. Rebase once, not at the first source response.                                                                                                   |
| Failed dnd is no longer read; no rollback          | A quiet point read dnd/r3. Dnd read fails; a complete off branch after meeting end omits it. After older holds, baseline off with no off entry and one unread-source line. That entry is absorbed; later meeting entry works without replug or dnd write.                                              |
| Candidate never reads carried dnd                  | A's point includes dnd but B's branch uses calendar only. Make no recovery load of dnd. A complete branch can mark it unread; its distinct fresh start follows any older holds. Preserve inherited report entries for the next build independently.                                                    |
| After slice B: B read open or failed at detach     | Forward inherited pairs and untouched receipts unchanged. The outstanding-load variant holds; failed-read recovery awaits the PR 365 completion question. Proposed result: A idle once, B/C zero.                                                                                                      |
| B never loads and nothing rolled back              | A's held and saved revisions agree. B forwards them and the untouched receipt verbatim. C's matching successful load compares normally with no spurious unknown-revision line.                                                                                                                         |
| No inherited provenance                            | An unloaded/unwritten source has an explicit unknown report entry, not an omitted entry or a pending promise. C takes the logged fresh fallback, without waiting for metadata that cannot arrive.                                                                                                      |
| Before slice B: issued save pending                | Held r1 differs from confirmed saved r0. Even if the issued r1 save later finishes and the successor loads E, use explicit unknown and a fresh baseline, not a false r0 rollback label.                                                                                                                |
| Before slice B: queued save refuses                | Reply has held r1 and saved r0 with an unsaved change. Successor loads U and starts fresh/logged unknown, never matched as held r1 and never a false focusing entry from that load.                                                                                                                    |
| Ordinary press during rollback recovery            | A queued start-focus press applies F at load and starts its body before the first due check. That check finds a future end, then rebases to focusing without a focusing entry. The press runs and F is kept; the reaction transition is absorbed with the rollback fresh-start line.                   |

| Branch and retry case                        | Required observation and result                                                                                                                                                                                                                                                              |
| -------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Routine push: focus then dnd                 | A deep point used saved focus/r4 and dnd/r3. Focus loading at commit leaves dnd unreached/pending, with no log. Running focus then leads the branch to read dnd. The complete deep observation compares normally: no entry or fresh diagnostic.                                              |
| Unanswered poll before the kept branch       | While calendar has not answered, no complete observation exists and carried kept sources not reached remain pending. After its report, evaluate the real branch normally. No premature unread-source line.                                                                                   |
| After slice B: U branch omits dnd            | A entered idle from E/r1 plus dnd/r3, but disk full leaves proven U/r0. U yields complete focusing without dnd. Resolve dnd unread without rebasing through focus's first-check hold. Replay E reads dnd again and matches; final idle rollback baseline adds no entry. A idle once, B zero. |
| After slice B: omission remains after replay | U omits dnd and focus's hold is still open: no fresh baseline yet. Once E replay/check and the current complete observation finish, take one unread-source fresh baseline at idle, with no entry. A idle once, B zero.                                                                       |
| Done press removes the failed read           | The complete off branch omits failed dnd. After other older holds, use off as fresh baseline with one unread-source line. Off's reaction entry is absorbed, while Done's body and save still run.                                                                                            |
| Retry event accounting                       | Assert the shared retry rule above for each event, in-flight joining, repeated clock beats, failure and the two unavailable-store conditions.                                                                                                                                                |

The drain diagnostic is
`kept data: save drain reached the retirement deadline; some accepted changes may not have been saved`.
Known older and unknown are separate test outcomes, not two names for the same
storage failure. Include a coalesced save whose callback resolves after a newer
memory write, and ensure the receipt still identifies the revision actually
saved. None of these cases loads before retirement or refuses a save at commitment.

Assert the complete outputs after push completion and after the later polls,
not just the first matching call. Also hold the detach reply while changing B's
readings: it cannot enter before commit. Once detached, A never resumes reading
reactions. A state neither build ever observes is still unobserved, and a fresh
fallback deliberately provides no replay guarantee.

The cost of not surviving a restart is that an entry the deck did not see is
lost. A meeting that starts while the plugin is down does not set the lights
when it comes back. A source-held obligation to change the world after absence
belongs in due work, not a reaction's transferred entry memory (§5).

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
| Survives a restart | Yes: it is a function of kept data | No: as UI state |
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

They share validation, clock and commitment boundaries:

- both use the same effect checks and `fired`; reactions use the ordinary press
  path, while [due work](due-work.md) waits outside input order before entering
  an externally busy group. Within an admitted set, both retain ordinary
  exclusive-group supersession;
- both are scheduled through `nextDue` and performed by `advanceTo`, with
  one rule for a clock walk: at its end;
- both require commitment; due admission also waits for kept reads after
  retirement/drain, while available reactions begin at commitment;
- both log a refusal in the same form as a run's follow-on effects.

A reaction caused by a due change is still an ordinary press: it may supersede
another press in its exclusive group. A late restart end is a change after the
load baseline, so an unconditional reaction to that end can play late feedback.
Keep optional end feedback in `perform(now)` or give the reaction its own clock
guard. Due work's direct no-supersession rule does not change either behaviour.

The question a curator or a designer asks to choose is: **must it happen even
if the deck was not running when the state began?** If yes, it is owed: keep
the state in a kept source and give it `due`. If no, it is a reaction.

**Dependencies.** Reactions can exist without kept sources or due work. In
composition, a kept load counts as a first report; a matching push instead uses
the detach/history reply before commitment, separately from file access. Kept
files pass after retirement/drain; due work waits for those reads. Reaction
points additionally carry kept revisions so an older load cannot become a new
entry. Missing provenance starts fresh with its named continuity limit. Both
concepts use the same clock-walk endpoint.

## 6. How a test shows it

The test deck already records every action performed and starts with the data
a test serves. A start is a start, so a test of a restart mid-state is an
ordinary test. These tests are written against the proposed API and do not
run today. `calendarDay`, `MONDAY`, `NORMAL` and `worldWith` are 032's own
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

  it("are left alone when the deck starts with the mode already on, as after a restart", async () => {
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

The framework's own tests, when it is built, sit at three layers:

- **Core, unit.** A reaction enters on a change to a defined item and not on
  the same item. A fresh mount's first report is a starting point; a matching
  push instead compares against the transferred point. A press before the
  first report still enters. A walk reacts at its end only. A reaction entering again within one
  event is logged once and not performed. Refusals and a throwing `read` are
  logged in their forms. A reaction listed twice and one whose `read` throws
  at mount refuse the deck. A reaction that read the clock makes the next beat
  due. Nothing is performed after `stop`.
- **Plugin, integration through the emulated app**, which can restart and
  push. Restart in a state the reaction would enter, and check that the
  recording world sees nothing. The 30-second push walk above checks entry
  ownership with the shared fake clock and the final output of both builds:
  the entry can belong to either build, but occurs once in each unchanged-reader
  case. Changed/renamed reads and missing detach replies start fresh with their
  named lines. A candidate performs no reaction before commit; a refused
  candidate performs none. File-backed cases prove covering-save drain,
  coalesced revision attribution, rollback suppression on unchanged beats,
  genuine later focus, multiple dependencies, forwarded carried points and
  named unknown-provenance fallback.
- **Simulator.** A reload in a state performs nothing.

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
| Its log name | `name`, optional, as a state's | required (a state's is not) |

`reaction` lost one way: "React" is a library the BRIEF keeps out, and an
agent may reach for hooks. The shape answers it: a reaction is a value made at
module scope and listed on the deck, with no hook and no component.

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

No power is lost. Every 032 behaviour that changes the world without a press
is now either a reaction, due work, or held by the world itself. The line
deck-kit has to teach is §5's question.

## 9. Proposed public API

**Proposed, not accepted.** Signatures and doc wording for API review. No
aliases, no second spelling, no mode beside these.

### `@liquideck/core`

```ts
/**
 * A reaction as its author writes it, for {@link reaction}.
 *
 * @typeParam Item - What `read` returns, compared with `===`: a different
 * item is a new entry.
 *
 * @public
 */
export interface ReactionSpec<Item extends string | number> {
  /** Used in logs and push matching. Left out, the file and line `reaction(...)` was called at. */
  readonly name?: string;
  /**
   * The item the deck is in, from what a key could read: data, the deck's
   * UI state, the page and the clock. Tracked, so it is read again only
   * when something it read changed.
   *
   * @param view - What the reaction can read.
   * @returns The item, or `undefined` while the deck is in none.
   */
  read(view: View): Item | undefined;
  /**
   * What the deck performs on entering an item: when `read` returns a
   * defined item different from the one it returned before. Performed as a
   * press is, after the effects of whatever changed the item. Not performed
   * for what a fresh mount finds or learns from its first source report,
   * which is a starting point. On push, later candidate observations compare
   * against the matching predecessor point instead. A clock walk enters only
   * where it ends, not at its intermediate steps.
   */
  readonly enter: Press<Item>;
}

/**
 * Something the deck does by itself when what it reads enters a state: the
 * key lights on entering meeting mode. A press the deck makes, with no key.
 * A restart or reinstall takes fresh starting points, not entries. A push
 * transfers matching predecessor items and reading times; only later
 * candidate observations can enter from those points. Changed readers or
 * unavailable history start fresh with a log. Work owed even while the deck
 * is absent belongs to a kept source's `due`. List reactions in
 * {@link DeckSpec.reactions}.
 *
 * @public
 */
export interface Reaction {
  /** Tells a reaction from other values. */
  readonly kind: "reaction";
}

/**
 * Make a reaction.
 *
 * @example
 * ```tsx
 * export const meetingLights = reaction({
 *   read: (view) => (meetingNow(view.data(calendar).value, view.state(meeting), view.now).on ? "meeting" : undefined),
 *   enter: [setLight({ light: "keyL", on: true }), setLight({ light: "keyR", on: true })],
 * });
 * ```
 *
 * @param spec - What it reads, and what it performs on entering.
 * @returns The reaction, for `DeckSpec.reactions`.
 *
 * @public
 */
export function reaction<Item extends string | number>(spec: ReactionSpec<Item>): Reaction;
```

`DeckSpec` gains:

```ts
  /**
   * What the deck does by itself on entering a state, read in this order.
   * Left out, nothing. `mountDeck` throws when one is listed twice, or when
   * one's `read` throws as the deck mounts.
   */
  readonly reactions?: readonly Reaction[];
```

`MountOptions.log` gains these forms:

- a reaction's effects refused, its `read` throwing after mount, or what an
  effect threw: `the reaction <name>: <why>`, worded as a run's follow-on
  effects are;
- a reaction entered again by effects in the same event:
  `the reaction <name>: entered again within one event; not performed`;
- a fresh baseline on push because a reading/name changed or history was
  unavailable: `the reaction <name>: starting fresh on push: <reason>`, with
  the reasons in §4.

`MountedDeck.nextDue`'s doc gains "the next beat, for a reaction that read the
clock". `MountedDeck.advanceTo`'s doc says reactions are read where the walk
ends. The `MountedDeck` doc's list of what a press can refuse says a reaction
logs those refusals instead of throwing them.

### `@liquideck/testing`

No new type member. The changed meanings:

- `fired` lists actions performed by a reaction, as it lists those of a press
  or `perform`.
- `startDeck` takes each reaction's starting point from the data it serves.
- `advance` is one walk: reactions are read where it ends.
- `checkPlaces` learns that `reaction` is made in `src/keys/`, and the
  `src/keys/` place's wording names reactions.

### `@liquideck/plugin`, `@liquideck/simulator` and `@liquideck/stream-deck-app`

The internal worker protocol implements the [hand-over
dependencies](due-work.md#hand-over-dependencies), including unchanged provenance forwarding
through unloaded intermediates. Its version excludes a shell that cannot carry that
contract. Generation-bound late replies cannot replace a committed baseline. Standalone
commit without a predecessor uses fresh baselines. Due work shares commitment and waits for
post-retirement kept reads; the simulator uses the same core entry rules. No authored
hand-over member is added.

### Elsewhere, when it lands

- **BRIEF.md, "The model"**: "A press returns things to do" gains "and so does
  a reaction, which the deck makes itself when what it reads enters a state".
  "UI state never owes the world anything" stays true and needs no change.
- **Deck-kit**: `the-model` and the designer role teach reactions: one path
  for every entry (the tap does not repeat the reaction's work), choosing the
  item, fresh-mount baselines, and push comparison against matched predecessor
  readings on the shared clock. Changed readings and unavailable replies start
  fresh with their named lines. A reaction changes the world; §5's question
  distinguishes due work. The line at `the-model/SKILL.md:99-100` gains that a reaction may
  read UI state and act. This changes the instrument: the scenario's
  instrument log needs updating before the next baseline, and later scores are
  not comparable with those before it.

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
   deck never answers an unserved fetch (`testing/src/index.ts:461-469`), and
   would swallow a tap made before the first report. *Recommendation:* a
   a fresh mount's first source report is a starting point for its readers;
   later changes can enter. A matched push instead uses the transferred point
   and later observations (§4). The fresh-mount cost is in [Limits](#limits).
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
The push contract uses item/time plus kept revisions, with the bounded recovery
and named fresh fallbacks described in §4. Retirement/save-drain timing and
writes from already-dispatched bodies compose with that comparison; they are
not additional open questions about the reaction API.

## Limits

- **One deck's evidence.** The case is whole-deck run 032's meeting lights,
  written by one agent from one ask. Follow the sun is a second use, and an
  optional one. A feed reaction, such as one for each session that newly
  needs attention, is untried: if a feed's reconnection delivered old events again with new
  stamps, an item built on the stamp would enter again. That needs checking
  against the feed's rules before a deck relies on it.
- **A fresh mount cannot tell first-report learning from change.** A calendar that
  fails from the start and first answers at 11:35, during a meeting the deck
  saw begin, gives a starting point: meeting mode comes on, the lights do not.
  The case needs a source failing at the start and recovering during the
  state.
- **Push continuity depends on matching readings and a detach reply.** The
  transferred point and strict shared-clock comparison need the 30-second
  fake-clock cases above and emulated-app coverage. A changed reader or failed
  reply starts fresh, with no continuity guarantee. No mechanism can act on a
  state that neither build ever observed. These are prospective assertions,
  not a live hand-over measurement. A loading evaluation cannot classify a
  carried source as unread. A complete omission resolves it, but its fresh
  baseline follows every proven-older hold. The distinct unread-source reason
  covers a branch change; unknown provenance has its separate reason.
  Required failed reads follow the exact retry rule above, never clock beats.
  Unread rebasing can absorb the entry that drops a read, a press's
  included, while its body/save proceed. Async writes after the rebase can
  repeat an entry. Real proven-older holds need B's receipts; isolated
  comparator tests use constructed provenance.
- **Builds on unbuilt designs.** Kept sources and due work are designed but
  not yet on `main`. The kept-source load, the commitment signal and the walk
  rule (§5) must be checked again against what they become.
- **Not built, not measured.** Nothing here was implemented or run. The tests
  in §6 are written against the proposed API and do not compile today. They
  are not a forecast of any score.
- No hardware, live app, real account or OmniFocus was touched, and no
  evaluation or model call was made.
