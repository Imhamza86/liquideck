# Due work: reaching the moment without holding a press

**Proposal, 2026-11-12; design only.** This answers #359, including on-time
performance: #353 closed unmerged, and `KeptSourceSpec.due` is absent at
`d4fa280`. No behaviour below is implemented or accepted. The
[proposed public API](#8-proposed-public-api) needs API review before construction;
the [implementation slices](#9-implementation-slices) are proposals, not filed tickets.

**Due work may wait, but waiting owns no place in input order.** A pending
moment, an action waiting for data, a continuation waiting for its group and
a run's waiting write live outside the input queue. They reserve no source
and no exclusive group. Presses and ordinary writes never follow them.
Only an admitted action owns its actual run and ordinary expected changes.
A press may supersede that run; due work never supersedes a press.

Keep `due(data)` returning `{ at, perform }`, but make `perform()` a pure
description with no clock argument. A description can wait. Each action's
existing `RunContext.now` is the time it actually starts, including waits
and the save gate. That is where an action decides what is still right to do
late. This deliberately replaces `perform(now)` in [owed work](owed-work.md).
Keeping its argument would either freeze time before a wait or require calling
it again and changing the work while it waits.

On restart, perform what the kept data still owes, late and logged. Load every
listed kept source with `due` at mount, independently of pictures. This requires
explicit deck membership. A failed attempt is not retried in the same mount;
another mount derives an obligation from the data it actually finds, with no
promise that a failure left that obligation there.

## Evidence

Code references below are frozen: **main** means `d4fa280049ac4e2283a3d2af339740e1cb51bb33`;
**attempt** means `1e7e1abbb05b156b66c3cd28c1ee825108624ea4`. A reference
`path:line` names that revision, not a future implementation.

| Evidence                                                                                                          | What it establishes                                                                                                                                                                                                      |
| ----------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Main `packages/core/src/source.ts:285`, `:316`, `:357`; `packages/core/src/layout.ts:177`                         | Kept sources exist; neither `due` nor a deck's list of kept sources exists. Definitions are in a `WeakMap` (`source.ts:58`), not an enumerable inventory of one deck.                                                    |
| Main `packages/core/src/runtime.ts:586`, `:604`, `:1564`, `:1600`                                                 | Waiting presses and held writes share an ordered walk. Entries propagate blocked groups and kept sources. A background entry here can delay unrelated input transitively.                                                |
| Main `packages/core/src/runtime.ts:1645`, `:1655`, `:1862`                                                        | A run's write waits behind an earlier press of its exclusive group, a press changing its source, or a held write of its source. Excluding only due actions from the queue is insufficient.                               |
| Main `packages/core/src/runtime.ts:1679`, `:1691`, `:1997`                                                        | Admission plans supersession take-backs and all expected kept values before applying them. `takeBackWrites` uses whole-source write ownership, not field ownership.                                                      |
| Main `packages/core/src/runtime.ts:1757`, `:1951`, `:2023`, `:2195`                                               | Loads and saves settle asynchronously; action contexts are created at world dispatch; effects are checked together. Logging currently occurs inside settlement paths, so new background reports need containment.        |
| Main `packages/core/src/runtime.ts:1141`, `:1175`, `:1200`; `packages/stream-deck-app/src/surface.ts:213`, `:240` | One clock walk and `nextDue` drive surface wake-ups. Ready-at-current-clock work needs an event-end dispatch, since `nextDue` considers only future times.                                                               |
| Main `packages/core/src/runtime.ts:2398`, `:2228`                                                                 | Initial drawing reaches keys on all pages, dials and strip; it does not enumerate closed container content or sources read by no control.                                                                                |
| Main `packages/plugin/src/live/protocol.ts:18`; `packages/plugin/src/live/shell.ts:950`                           | `hold`/`release` already transfer kept-file ownership after commitment. A candidate's kept reads wait for ownership; it does not read twice.                                                                             |
| Attempt `packages/core/src/runtime.ts:1652`, `:1716`, `:1942`, `:2187`                                            | Data-ready callbacks can resume obsolete due work; waiting presses are absent from the busy predicate; due held writes still propagate a blocked source. These are structural problems, not merely a missing busy check. |
| Attempt `packages/core/src/runtime.ts:1901`, `:2193`, `:2209`, `:2367`; `packages/core/src/source.ts:319`         | A logger can interrupt read settlement; reaching the world is mistaken for a permanent change; equal-clock dispatch needs coalescing; partial sets and continuations need explicit outcomes.                             |
| [Kept sources](kept-sources.md), §§3–5, 7                                                                         | Persistence, whole-value take-back, save ordering and testing vocabulary. Its built hand-over paragraph supersedes its earlier read-twice proposal.                                                                      |
| [Owed work](owed-work.md), §§4, 8–9                                                                               | The earlier `{ at, perform(now) }`, late restart, per-write reckoning and no-registration proposals. They are inputs, not accepted due-work behaviour.                                                                   |
| [Reacting to data](reacting-to-data.md), §§4–5                                                                    | Reactions use the ordinary press path, event-end evaluation, `nextDue` and commitment. #301 is separate work; older claims there that kept sources are absent are historical.                                            |

#359, the twelve numbered inputs in its comment, and #361 supply the cases
below. #353's branch, at `0624f02`, `dc5b049`, `7644639` and `1e7e1ab`,
supplies reproduced scenarios, restated here so this proposal stands on its
own. The earlier commits show undone presses, per-write staleness,
self-deadlock and stale `now`; the last two add transitive write blocking,
obsolete data-ready starts, false partial-work claims and interrupted read
settlement. These scenarios were reproduced against that branch; this note
does not run it again.

## 1. Options and reasons

### Waiting

| Choice                                                                       | Consequence                                                                                                                                                                                                               | Decision                                                                                                            |
| ---------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------- |
| Skip whenever a group, data or an earlier press prevents immediate admission | Smallest scheduler. No waiting due entry or due write is allowed: a run's write that would wait must reject and end the piece. Busy and unreadable work can remain owed indefinitely, even though the deck keeps running. | Main alternative. Coherent only if the no-wait rule covers writes and continuations too.                            |
| Join ordinary input order                                                    | Reuses the press machinery, including its precedence and take-back. A due continuation can hold its predecessor's write; a held due write can block another group through a source.                                       | Rejected by the reproduced deadlock and held-press cases.                                                           |
| Wait outside input order; yield to ordinary work                             | Keeps an obligation live across a busy interval. Requires explicit due admission, cancellation and waiting-write rules. Waiting can starve due work but cannot reserve priority over input.                               | **Recommended.** A timer should end when its group becomes free, rather than silently remaining on until a restart. |

There is no deadline increase, polling retry or fairness guarantee hidden in
this choice. A permanently busy group or unresolved load can prevent due work
forever. The wait is visible, and the user can change or cancel the obligation.

### Restart

| Choice                                                                 | Consequence                                                                                                                                                             | Decision                                                                                           |
| ---------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------- |
| Load and log past moments without acting, as #361 originally described | Simple, and no delayed chime. Also leaves the deck's promised undo undone: Do Not Disturb can stay on.                                                                  | Rejected as the complete answer to #359. Keep #361's eager loading, replace its past-moment rule.  |
| Derive owed work from loaded data; admit it late                       | No separate durable action queue. The ending decides which late effects remain appropriate. A crash can lose an end after its expected change was saved.                | **Recommended**, with the crash limit stated in §10.                                               |
| Persist attempts, acknowledgements and retries separately              | Could distinguish more crash phases, but still cannot atomically acknowledge an external effect and a kept file. Adds a durable execution protocol and recovery policy. | Deferred; not needed to fix discovery or waiting, and does not give exactly-once external effects. |

### Where lateness is decided

Preserving `perform(now)` while allowing waits would need either repeated
pure description calls, with explicit identity rules, or an additional public
declaration of every group and kept dependency before calling it. Both make the
small `{ at, perform }` shape more complicated. Instead, call `perform()` once
and use the already existing action context for actual execution time. Pass the
original due time in an action payload. A late end still turns Do Not Disturb
off; its run omits sound and flash when `now - scheduledAt` exceeds a minute.
A run that waits again inside its own body owns the timing of that later work;
`RunContext.now` is a start-time snapshot, not a live clock accessor.

## 2. What waits, and what it may hold

One source has at most one open piece, identified by the source object and the
validated, scheduled millisecond of `at`. Ordinary dates snap forward to the
beat; `exact` opts out, as on main `packages/core/src/clock.ts:88`. Retain the
original requested date for payloads; use the scheduled date for identity and
logs. Different descriptions at the same scheduled moment are the same piece.
Changing the work without changing that moment does not create a second attempt.

The lifecycle is: future description → ready description → admitted actions
and continuations → finished or cancelled. Materialising `perform()` is pure;
it is not evidence that an action reached the world. No phase enters
`waitingPresses` or ordinary `heldWrites`.

| Wait                                  | What holds it                                                                                                                                             | What it owns while waiting                                                                                               | What releases or cancels it                                                                               |
| ------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------- |
| Future moment                         | Deck clock                                                                                                                                                | One description                                                                                                          | Clock reaches it; a complete ordinary change moves or removes it                                          |
| Ready piece / action                  | An unsettled execution in its exclusive group, a waiting ordinary press of that group, or ordinary input/write precedence on a kept source it will change | Description and dependency subscriptions only; no expected changes, overlays, source reservation or input-order position | Ordinary work settles, input walk progresses, or data changes; recheck all conditions                     |
| Action's expected kept data loading   | Shared source load                                                                                                                                        | Same description, never a callback entitled to start                                                                     | Load settles, then input walk and staleness reconciliation run before another admission check             |
| Admitted action before world dispatch | Saves covering its expected kept changes and the source obligation                                                                                        | Actual run, its ordinary expected changes and take-backs                                                                 | Successful saves plus fresh cancellation check; failure or supersession ends it                           |
| Due run's `read`                      | Its ordinary source load                                                                                                                                  | Its run only                                                                                                             | Read outcome or abort; abort must release that run's waiter even if the shared load never settles         |
| Due run's `write` that cannot apply   | Source load, an earlier ordinary press/write, or an unfinished ordinary change scope (§4)                                                                 | A separate cancellable write request; no blocked-source or blocked-group entry                                           | Ordinary precedence clears; a newer ordinary write to that source, supersession, failure or stop drops it |
| Due continuation                      | Earlier action's outcome, then the conditions above                                                                                                       | Description only                                                                                                         | Re-admission, or a terminal outcome of its piece                                                          |

An admitted due run can delay **other due actions** of its exclusive group.
It cannot delay a press: the ordinary press path may supersede it immediately,
including while its save or write is waiting. An aborted execution can remain
unsettled; new due work waits for that real execution to settle, but a press
retains today's supersession behaviour. Non-exclusive groups impose no wait.

A waiting due write is invisible to `contested`, `mustHold`, `blockedGroups`
and `blockedKept` for ordinary work. It observes ordinary precedence without
becoming precedence for anyone else. If a later ordinary press or run writes
that source before the request applies, drop the request, reject its promise
and cancel its remaining due piece; never apply an old background request over
that newer input. A due write applied immediately retains ordinary write and
take-back ownership. Due writes within one piece keep their own call order;
across pieces use scheduled moment, then the deck's kept-list order. None can
hold an ordinary write.

This **changes the documented ordering of a due-origin `RunContext.write`**:
ordinary runs still use main's input ordering; due writes may be overtaken and
dropped. It needs API review and explicit TSDoc. Removing only a blocked-group
entry, as in the attempt, leaves the blocked-source and held-write paths intact.

Physical saves remain serial per source. An ordinary write can still await a
save already in flight, including one initiated by due work. The guarantee is
about admission and input ordering, not preempting filesystem I/O. Due waiting
must never add another prerequisite to an ordinary press or write. Saves that
never settle remain the existing storage liveness limit.

## 3. Admission, timing, outcomes and restart

The following are proposed rules, each pinned by the cases in §6.

1. **Describe without acting.** `due(data)` is pure and returns one valid
   `DueWork` or `undefined`. Validate an object, a finite valid `Date` and a
   function. Preserve the returned object's method receiver. A throw or invalid
   description disables it for that unchanged data and reports once per data
   version and reason; a later change can heal it.
2. **Discover before visibility.** The deck lists its kept sources. Mount
   starts a read for every listed source having `due`, including one only read
   inside closed content and one no control reads. Non-due sources retain lazy
   loading. Registration does not draw content, fetch unrelated sources, write
   data or call `perform`. Duplicate objects, duplicate source names and non-kept
   entries are refused before starting those loads. Reading an unlisted due
   source later is a deck error, not a second discovery mechanism.
3. **Reach now.** A future scheduled moment enters `nextDue`; a moment equal
   to the current clock is ready at event end, without another clock move.
   Earlier moments are ready and late. At the end of an `advanceTo` walk,
   dispatch due work against the endpoint, never an intermediate stepped time.
   Repeated calls with the same or a backward time do not repeat a piece.
4. **Materialise once.** Once reached and outside an unfinished source change
   scope, call `perform()` at most once for that source/moment in the mount.
   Hold its returned effects through a wait. A re-description at the same moment
   preserves the piece and callback result. A changed future moment replaces it;
   a removed moment cancels it. A completed, failed, refused or cancelled reached
   moment is remembered in memory, including if data later restores it. A
   pre-due replacement does not consume a future moment never reached.
5. **Input goes first.** Before each due admission, drain currently startable
   ordinary input and writes; reconcile completed source change scopes; then
   recheck the description, ownership, stop state, expected source readiness,
   source precedence and exclusive group. A waiting ordinary press counts, even
   before it starts, and even when it waits on a different source. There is no
   special data-ready callback that can bypass this check.
6. **Check the set, then admit in order.** Use the existing page/name/effect
   validation and source-shape rules. No action or message of an initially
   refused set runs. A temporary group or data wait is not refusal. Initial
   effects proceed in list order; a blocked part holds later parts of that piece
   only. Two actions in one exclusive group run serially, including within the
   same piece. Different non-exclusive actions may overlap. Resolved effects
   and `whenWorked` follow-ons retain their order and inherit the piece identity.
   Each continuation is validated again when its predecessor works.
7. **Save before the world.** Admission computes all expected kept changes
   before applying them; it never supersedes another run. Save the source's
   obligation and changed kept sources before dispatching its action. A save
   failure ends that attempt without calling the world; use ordinary ownership
   to take back eligible changes. Recheck cancellation after the saves, and
   create `RunContext.now` at actual world dispatch. This gate is internal to
   due work and does not change #301's ordinary press admission.
8. **Use actual start time.** A run starting twenty minutes after its due
   moment gets the current beat in `RunContext.now`, not the due moment. Log
   lateness against the exact deck clock at each action's world dispatch; use
   that time in the line. `perform()` has no `now` to go stale. A sub-beat
   difference caused by `exact` is visible in the log; author cutoffs using the
   beat clock have up to one beat's resolution.
9. **Do not retry during the mount.** Failures, refusal, supersession, stale
   cancellation, save failure and overtaken waiting writes end a piece. Abort
   other open runs of that piece, drop all pending parts and reject waiting
   writes/reads owned by those runs. Previously worked parts keep their normal
   ownership; open or failed parts follow ordinary take-back. Log each omitted
   part and each actual action outcome. A synchronous world throw is a failed
   run, with the same cleanup as a rejected promise.
10. **Derive again after restart.** Attempt memory is not persisted. A new
    mount reads current kept data and can perform an old moment once, late,
    only if `due` still describes it. A successful end must change the data so
    `due` returns `undefined` or a later moment. Otherwise log still-due and
    suppress it for this mount. There is no promise to retry a failed end:
    its own write, another run's write, or a press may have ended its take-back
    and left the end marker kept. Log that fact when the failure is settled.
11. **One active piece per source.** A piece's own changes do not invalidate
    it. While it is active, changes that advance recurrence are held for
    reconsideration when all its runs settle. Then derive the next moment from
    current data, not from a list of elapsed periods. Overdue recurrence does
    not replay a history: the author computes the next wanted moment using the
    actual start time. Refuse a newly derived reached moment again in the same
    event, log it and defer any further attempt to a later ordinary event or
    clock beat; this bounds immediate recurrence without spinning a microtask.
12. **Stop releases ownership.** Stop or detachment cancels descriptions,
    subscriptions and pending due writes, aborts runs and prevents all later
    due callbacks, effects and due log lines. It does not take back saved data
    merely because the process stopped. A late promise outcome only completes
    cleanup. Replug within one mount retains attempted-moment memory.

At load, apply the same rule whether the moment was past before mount, equals
mount, or passed while the read was in flight. Future moments remain scheduled;
equal and past moments become ready after input reconciliation and commitment.
A read failure leaves no obligation inferable: emit the ordinary source failure,
not a fabricated due-time line. Do not spin reads to discover it. Retry the load
only at the existing kept-source recovery events; if it later succeeds, any
moment it then describes is handled late. An unresolved read holds only that
source's due work and the ordinary operations already dependent on that source.

This replaces #361's past-at-load skip with late performance. Eager loading
still changes no data on its own; successful loading may enable a **separate**
due admission that changes data. #361's discovery tests must therefore assert a
late end instead of no end for past records. Listing belongs to the deck:
importing every source in the process globally would mix independent mounted
decks and still miss modules never imported.

## 4. Staleness is a complete ordinary change

A pending or open piece becomes semantically stale when a complete ordinary
change moves or removes what its source has due. Identity is the scheduled
moment, not object identity, incidental fields or `perform` function identity.
A group's ordinary supersession is separate: a press may supersede an already
admitted due run in that group even if its net data leaves the moment unchanged.

The comparison has two boundaries, neither a call to `keepValue`:

- Admission is one synchronous batch: planned supersession take-backs and all
  of the press's expected writes are observed together. A temporary `undefined`
  between taking back `start` and applying `restart` is invisible to due work.
  If this starts a run, retain the pre-batch description until that operation
  settles; admission is not an early final staleness decision.
- Run writes belong to the ordinary operation that started the run, including
  resolved effects and follow-ons. For a source touched by that operation,
  keep its pre-change description and postpone semantic reconciliation until
  the operation's runs and outstanding writes settle, including failure
  take-backs. Thus `write(noMoment); await write(sameMoment)` does not cancel
  the old piece, recall `perform` or log a replacement in between.

A source with such an unfinished operation has an **unfinished change scope**.
It is a scheduling boundary only: pictures still show each write immediately,
and every press and ordinary write remains free to proceed by today's rules.
Pending due actions and due writes touching that source wait without holding
anything. Open due runs may already have affected the world; do not send their
new continuations or apply their further writes while the scope is unfinished.
The runtime cannot pause arbitrary external code already executing.

When ordinary operations overlap on one source, merge their comparison scopes
until all contributing runs and ordinary writes settle. Compare the description
before the first ordinary change with the final description after the last.
Due writes are parked during that span, so they cannot contaminate this net
comparison. This is a net ordinary-change boundary, not field-level transaction
isolation or delayed publication. A cancelled due run's take-back joins the
synchronous ordinary change that cancelled it. Its piece's own expected changes
and own run writes never count as a new ordinary scope.

If the net description is unchanged, keep the waiting or open piece and its
materialised effects. If moved or removed, cancel the old piece, abort open
runs, drop their waiting writes and parts, and derive the replacement. An older
moment newly introduced by an ordinary change is also a replacement, not silently
ignored by a high-water mark. If that exact moment was already reached in this
mount, its attempt memory suppresses another call.

The cost is explicit: an ordinary run that writes this source and never settles
can postpone that source's due work forever. Do not retain a whole timer in its
start run; write its end time and finish. Work that must cancel in-flight world
effects belongs in the same exclusive group as the controls that cancel it.
Net source comparison does not undo an external call already made.

## 5. Reactions, commitment and diagnostics

Reactions keep #301's press path. Share the clock's event-end wake and the
plugin's commitment state, effect validation, source-shape validation and action
outcome reporting. Due work has its own non-reserving admission, not a new mode
inside the ordinary press queue. The source change-scope observation above can
wrap existing boundaries; it must not defer a reaction or change what a reaction
reads after each event.

Order one event as follows: its ordinary changes and startable input/write walk;
#301's reaction evaluation and its ordinary effects; due reconciliation and ready
admission; then observe any due-produced change using #301's existing event
rules. Do not re-enter reaction evaluation for every internal take-back or save.
Within-event reaction loop protection remains #301's. A reaction's runs and writes
are ordinary operations for due precedence. This may postpone due work but grants
it no authority to undo a reaction's press.

Both concepts require **committed** execution. Due work additionally requires
kept-file ownership. Reuse the commitment signal #301 introduces; do not add a
second competing activation message. Main's existing `hold` is the additional
kept-data gate. At detachment disable due starts before allowing the successor
to take the files. A refused candidate never calls `perform` or the world. A
moment in the hand-over gap is admitted late by the successor from the value it
actually loads. Reaction first-report baselines stay as specified by #301.
No change to reaction payloads, press supersession or ordinary write ordering is
proposed. The event-end ordering and shared internal commitment hook must be
reconciled with #301 before the scheduler slice is built.

### Log lines

These forms are part of the proposed contract. Use scheduled ISO UTC moments,
source names and action names; reasons never include kept values or payloads.
On-time success is silent. `part` is the action name, or `a message` or
`showing <page>` for a non-action effect. Do not assert that an earlier change
stays merely because its run reached the world.

```text
<source>: what was due at <at> is waiting: <reason>
<source>: what was due at <at>: <action> began late, at <now>
<source>: what was due at <at> was not performed: <reason>
<source>: what was due at <at>: <part> was not performed: <reason>
<source>: what was due at <at>: <action> failed: <reason>; its expected change was taken back
<source>: what was due at <at>: <action> failed: <reason>; its expected change was not taken back because the source was written later
<source>: what was due at <at> is still due after its actions settled; not repeated in this mount
<source>: what is due could not be worked out: <reason>
<source>: due work reporting failed: <reason>
```

- Waiting reasons: `its exclusive group is busy`, `a press of its exclusive
group is waiting`, `the kept data of <name> is loading`, `an earlier ordinary
change of <name> is pending`, `an ordinary change of <name> has not settled`,
  or `its kept changes are being saved`. Emit once per piece/reason, not per
  beat or load callback; after an action begins, a continuation may report its
  own wait once with `<source>: what was due at <at>: <part> is waiting: <reason>`.
- Whole-piece not-performed applies only if no part has begun. Reasons include
  `a complete ordinary change moved or removed its moment`, `its effects were
refused: <why>`, `its kept changes could not be saved: <why>`,
  `perform failed: <why>`, `the next recurring moment is not in the future`,
  and `<name> could not be read: <why>`.
- Once any part has begun, use named-part lines. Supersession says
  `a press superseded its run`; an overtaken write says
  `its waiting write of <name> was overtaken by an ordinary write`.
  Every unstarted remaining part gets `the remaining work was cancelled after
<part>'s <failure|refusal|supersession|stale change|overtaken write>`.
  A whole-piece cancellation reason is shared but does not replace these lines.
- Each failed action still has its ordinary `<action> failed: <why>` line.
  The due failure line reports the **observed** take-back outcome for the
  obligation's source. If that action had no expected change to it, use
  `<source>: what was due at <at>: <action> failed: <why>; no expected change to this source`.
  Other changed sources keep their ordinary failure reports and ownership.
  A save failure before dispatch is reported as not-performed, with the same
  take-back outcome appended. Never claim that a future restart will retry.
- A successful earlier part and a failed later part get the later part's
  outcome, not a statement about the whole work never running. An earlier open
  part that subsequently fails gets its own line when it settles. A refused
  continuation is named even if no new action reached the world.
- Logging must not control progress. Resolve/reject read and write waiters,
  settle saves, release admission state and attempt later sources in `finally`
  paths. Contain a throwing host logger; make one best-effort reporting-failed
  call to the default error sink without recursively calling the host logger.
  A failure of that sink is contained too. This applies to the shared load/save
  settlement paths new due reports use, not just the due dispatch microtask.

For the twenty-minute wait, the observable lines are, for example:

```text
focus: what was due at 2026-11-12T18:30:00.000Z is waiting: its exclusive group is busy
focus: what was due at 2026-11-12T18:30:00.000Z: endFocus began late, at 2026-11-12T18:50:00.000Z
```

These report that execution began. They do not claim an external effect succeeded.

## 6. How a test shows it

These are prospective assertions from this proposal, not tests executed here.
Use a fixed deck clock and deferred loads, saves and world outcomes; never sleep
or call a real service. The test deck records actions without running them.
Use mounted-core tests with a recording world for actual context, promise and
abort behaviour; use the emulated app for plugin hand-over.

| #359 case / numbered input               | Proving assertion and why the bad outcome cannot occur                                                                                                                                                                                                                                                                                                                                                                              |
| ---------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| On time, equality and clock jump         | Start before 18:30; no action before it, one at it. Start or write a moment equal to the clock; flush one event and see one action without advancing. Jump to 18:50; one action with `context.now` at 18:50 and a late line, never 18:30. Stop before flushing: none.                                                                                                                                                               |
| Deadlock; input 3                        | `[chime(), end()]` share an exclusive group. `end` waits outside input order. Let `chime` await a kept write: it applies and its promise settles, then `end` starts. Repeat with an open press and a due follow-on. No waiting due description can hold that run's write. Assert at most one due execution in the group.                                                                                                            |
| Held press then lost work; input 2       | Open `chime`; leave `end` pending. A press of their group starts before `chime` settles and supersedes the due piece visibly. In the control where the press leaves pending work's moment unchanged and no due run is open, the waiting description survives and runs after the press. It was never an earlier input blocking that press.                                                                                           |
| Undone press; input 1                    | Leave a press open with `note = 1`, due action in its group. No due world call or expected change until the press settles; `note` stays 1. Repeat when the press is waiting on a different kept load: it still has priority.                                                                                                                                                                                                        |
| Held due write blocks its group; input 4 | Ordinary press waits on `slow`, due run awaits a write of `note`. Press of the due run's group starts immediately, aborts it and rejects its pending write before `slow` resolves. Repeat with `slow` never resolving.                                                                                                                                                                                                              |
| Transitive held-source block; input 5    | An ordinary press of H waits on `slow`: due H does not start. Also create a due run already open before that press arrived and let it request `write(note)`. An unrelated press changing `note`, and an ordinary run's `write(note)`, both apply without releasing `slow`; the pending due write rejects as overtaken. Neither blocked-source propagation nor `mustHold` may see it.                                                |
| Obsolete load callback; input 6          | Due `end` needs unloaded `history`. Press `snooze` changes 18:30 to 18:40 and settles before `history`. Resolve `history`: no old end or expected change, one stale not-performed line, and a future 18:40 end. Repeat with snooze still open at load completion and with the two reads different.                                                                                                                                  |
| Net staleness; input 7                   | Supersede a start whose take-back temporarily removes the moment, then restore the same moment in the press's expected writes. No stale line; `perform` called once. Repeat with an ordinary run writing no moment and then the same moment, including an `await` between writes. No stale decision until that run and writes settle. A genuinely different final moment cancels once. Repeat for overlapping source change scopes. |
| Waiting description reset                | While busy, make the net-unchanged press above. One materialisation and one wait line; no reset of its clock or captured effects. Removal, an earlier moment and a later moment each cancel the old description visibly. Restoring an already reached moment does not call `perform` again.                                                                                                                                         |
| Twenty-minute wait                       | Release the group at 18:50. Its action sees 18:50 in `context.now`; `perform()` was called once, with no timestamp argument. Assert the exact wait and began-late lines above. An action guard omits an old chime while still recording the required end.                                                                                                                                                                           |
| Failure and later writes; input 8        | Fail an end and assert ordinary take-back plus due failure line and no same-mount repeat. Mount again from the rolled-back record: one late end. Repeat after the run's own write, another run's write and a later press ended take-back: no retry is promised; restart acts only if the resulting record still describes work. Assert the no-take-back reason when applicable.                                                     |
| Discovery; #354 and #361                 | Register five due sources: read only by a hidden-page key, a dial, the strip layer, closed container content, and no control. All loads begin at mount. Future moments all fire; past/equal moments fire once after load and commitment. Closed content is never drawn to discover it. A non-due listed source stays lazy. Separate decks never load each other's sources.                                                          |
| Moment passes during load; input 9       | Mount at 18:29, settle the source load at 18:31 with an 18:30 record. One late end and one began-late line. Repeat with 18:30 equal to first-read time, past before first-read, and after failed-read recovery. No silent gap or read-time cutoff.                                                                                                                                                                                  |
| Refused continuation; input 10           | Let the initial end work; make its returned or `whenWorked` action's `expect` throw. Named not-performed line, every remaining part named, no call to that action. Also refuse the initial set: no message, page change or action from the set occurs.                                                                                                                                                                              |
| False permanent partial change; input 11 | Start A, refuse B, then fail A. First line names B without promising A's change stays; A's later line reports actual rollback. Repeat with A already worked, and failure/supersession instead of B's refusal.                                                                                                                                                                                                                       |
| Logger throws; input 12                  | Throw on due wait, read-ready, invalid-description, failure and save lines. All independent read/write promises settle, later sources progress, presses start and no unhandled rejection escapes. A throwing fallback sink still cannot interrupt cleanup.                                                                                                                                                                          |
| Validation and one-attempt memory        | Non-Date, invalid Date, null, missing function and throwing `due` log once per unchanged version; a later valid change heals. A method using `this` works. Failure take-back, same-time restoration, replug and backward advance do not repeat reached work. A distinct earlier unattempted moment is not lost to a high-water mark.                                                                                                |
| Recurrence, siblings and stop            | A successful tick derives its next future time only after its piece settles. A past recurring chain is refused with the explicit next-recurring-moment reason and cannot replay within or across clock beats. Refusal/failure/supersession cancels remaining actions, messages and page effects with named lines. Stop rejects parked promises and produces no later due effects or lines after deferred outcomes arrive.           |
| Saves and hand-over                      | Defer the covering save: no due world dispatch. Supersede during it: press starts and late save cannot start the old end. A failed save produces no world call. Refuse a candidate: no due materialisation or world calls. Transfer ownership across the due time: the successor acts only from the final loaded record. Test an interrupted predecessor save as a permitted replay/loss boundary, not exactly-once proof.          |
| Reactions                                | A reaction keeps ordinary ordering and first-report baselines. A due-produced change can cause one ordinary reaction under #301's rules. A reaction press in the same group precedes due admission. Both stay inactive before commitment; a reaction without kept data does not wait for unrelated due-source loads.                                                                                                                |

These cover every case in the issue's case list and numbered inputs 1–12.
An implementation must first demonstrate failing counterexamples for its slice,
then pass them. Passing prose-format or declaration-string checks cannot establish
these scheduling behaviours.

## 7. How deck-kit teaches it

The model page teaches: keep the promised end as data; `due` describes the end;
`after` belongs to a live run. The start writes the moment and finishes. The end
clears or marks the obligation in its expected change and performs the required
undo. A restart derives it again, and late optional effects are the ending
run's decision using `scheduledAt` and `RunContext.now`.

The curator page teaches one concern and one moment per source, the kept-source
list, no assumption that a picture discovers an obligation, and the requirement
to include the actual future moment in the action payload. Conflicting start,
snooze, pause and end actions share an exclusive group. A run that writes a due
source and remains open keeps its ordinary change unfinished; long-lived loops
must not be used as timer starts.

Build-a-key teaches three tests together: reach the end, restart past it, and
snooze while its action's data loads. Add a blocked-write counterexample for a
run that writes kept data. The designer page distinguishes a reaction on entering
a state from work still owed after restart, and puts the complete source list
in the deck declaration even for closed content and invisible sources.

Examples must show a late end without a late chime, a press that can supersede
an open end, and a failed end whose record can remain consumed. Explain due
write overtaking alongside ordinary write ordering. Update these pages, executable
examples and the dated whole-deck instrument entry together after the API is
accepted. No teaching edits or evaluation are part of this design change.

## 8. Proposed public API

**For API review, not approval to implement.** Hard additions/changes only;
there is no alternate spelling, compatibility path or deprecated signature.
The signatures below illustrate the proposed shape and are not executable code.

```ts
/** Work derived from one kept source, with one identity at its scheduled moment. */
export interface DueWork {
  /** When the obligation is reached; snapped forward unless made exact. */
  readonly at: Date;
  /** Pure effects description, called once after reaching the moment; may wait before admission. */
  perform(): Effects;
}

// Addition to KeptSourceSpec<Shape>:
/** Pure description from the source's kept data; undefined means no obligation. */
due?(data: DataOf<Shape>): DueWork | undefined;

// Addition to DeckSpec:
/** This deck's kept-source membership; every source with due must be listed. Only due entries load eagerly. */
readonly kept?: readonly KeptSource<unknown>[];
```

Example declaration fragment: `kept: [focus, lightsTimer]`. A focus description
returns `{ at: endsAt, perform: () => endFocus({ scheduledAt: endsAt }) }`.
The end uses its ordinary run context for lateness and returns sound/flash only
when appropriate. If the entire end is wrong late, it still needs an action
whose expected change consumes the obligation while its run does no external
work. Omitting everything leaves it still due and causes the diagnostic.

Collect the accompanying semantic changes in the same API review:

- `KeptSourceSpec.due`, `DueWork` and `DeckSpec.kept` document mount loading,
  at-most-one piece, pure description, staleness scopes, late restart and
  failure limits. Same scheduled moment means same identity. A declaration
  returning an action on its own source may need an explicit
  `DueWork | undefined` return annotation to break inference cycles.
- `ActionGroupOptions.exclusive` retains ordinary press supersession. Due
  starts wait; two due actions of that group never overlap. Press supersession
  aborts all affected due continuations; it does not wait for cancellation.
- `RunContext.write` gains the due-origin overtaking/drop rule in §2. Normal
  writes keep their current contract. `RunContext.now` retains its existing
  meaning; creating the due context after the save gate is essential.
- `MountedDeck.nextDue` includes future due moments. `advanceTo` dispatches them
  at the endpoint; equal-clock ready work dispatches after the event even
  without another advance. Read-only frame/wake queries never call `perform`.
- `MountOptions.log` documents all §5 lines and callback containment. No new
  public logger type, retry policy, acknowledgement store or transaction API.
- `@liquideck/testing`: no new member. `startDeck` with served kept data is the
  restart path; `fired` records due actions; `logged` records the lines;
  `advance` is one endpoint walk. A recording world covers actual run-time
  context and save gating that the test deck does not execute.
- Plugin, simulator and stream-deck-app need no new public members. The plugin
  shares #301's internal commitment signal plus existing kept ownership;
  protocol changes, if #301 has not supplied them yet, are coordinated once.
  Simulator reload starts from its in-memory initial data; it does not claim
  the plugin's file persistence. Tests can serve restart data explicitly.

The name `kept` is proposed for explicit ownership, not a separate scheduler
registration call. A source with due that is never imported/listed cannot be
found by the runtime; authoring tests must include every obligation. Rejecting
an encountered unlisted due source catches a partial declaration, not an
unimported module. API review must assess this cost (§10, question 2).

## 9. Implementation slices

These are candidate one-PR boundaries to write as tickets **after design
acceptance**. Every slice starts with its proving test; public API work waits
for API approval. An incomplete scheduler must remain internal until all
behavioural dependencies needed for public due execution are present.

| Slice                                    | Outcome and proving test                                                                                                                                                                                                                                                               | Waits on                                               |
| ---------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------ |
| A. Validate descriptions and membership  | Add accepted declaration shape and mount discovery. Closed-container and no-reader sources load without drawing; non-due sources remain lazy; independent decks do not share membership. Invalid descriptions and method receivers are pinned. No automatic execution yet.             | Questions 1–3; API review                              |
| B. Observe complete ordinary changes     | Internal source change scopes cover admission, take-backs, run writes and continuations without changing press results. No-moment then same-moment across awaited writes compares unchanged; overlapping scopes finish once.                                                           | Question 4; A                                          |
| C. Isolate waiting due writes            | Separate cancellable requests observe ordinary order but create no ordinary barrier. Tests prove unrelated press/write progress with `slow` never settling, and overtaken writes reject.                                                                     | Questions 1, 5; API review                             |
| D. Admit ready due actions               | Internal scheduler waits without reservation, serialises same-group due actions, rechecks data-ready callbacks and honours ordinary input. `[chime, end]` write settles; snooze survives a delayed history load.                                                                       | B, C; questions 1, 4–5                                 |
| E. Gate dispatch and preserve outcomes   | Save before world, refresh context time, fail/abort/reject and name every omitted part. Deferred save prevents calls; superseding press starts; synchronous world throw and refused follow-on clean up; earlier open part's later failure is reported accurately.                      | D; question 5                                          |
| F. Reach moments and restart             | Public execution connects future wakes, event-end equality, endpoint clock jumps and served late restart data. Attempt memory survives restoration/replug; immediate recurrence is bounded. Clock tests show one call at equality and correct actual start after a twenty-minute wait. | A–E; questions 1, 3, 6; #301 event ordering            |
| G. Share commitment and ownership        | Wire public due execution into plugin/simulator hosts. Emulated app refuses a candidate without effects and transfers a due moment across push; stopped and detached callbacks cannot restart it. Use the hook from #301 if already built.                                             | F; question 6; #301 commitment contract                |
| H. Contain settlement diagnostics        | Make the newly exercised load/save and outcome paths settle even when reporting throws. Throwing host/fallback loggers cannot strand reads, saves, writes or later sources.                                                                                                            | Accepted §5 log forms; may precede D, must precede F   |
| I. Teach and expose the complete feature | TSDoc, API reports, package changesets, deck-kit examples/pages and the dated instrument entry agree. Executable examples show on-time, restart, late suppression, snooze and conditional retry; package checks and emulated-host tests pass.                                          | A–H, API review, design acceptance and teaching review |

A and the internal seams in B–E must not advertise working due execution on their
own. F waits for H even if H is built earlier. No slice changes the ordinary
reaction press path; G reconciles one shared commitment mechanism rather than
requiring a second version of #301.

## 10. Open questions and limits

These questions request acceptance or a replacement of the recommendations;
none is silently settled by drafting this note.

1. **Wait or skip?** Recommend non-reserving waits, accepting possible
   starvation and the due-write ordering exception. A skip-only decision
   requires replacing the waiting and cancellation rules, not deleting one
   queue insertion. A, C–F and their API approval wait on this choice.
2. **Explicit membership and its name.** Recommend `DeckSpec.kept`, with every
   due source listed, lazy non-due entries and refusal on an encountered
   omission. Automatic module-global enumeration is not deck membership.
   A and I wait on API review of this addition; later slices depend on A.
3. **Clock at description or execution?** Recommend `perform()` without
   arguments and late guards in action runs using the existing context. This
   replaces the earlier API, not an overload. A, F and I wait on API acceptance.
4. **Whole-change boundary.** Recommend admission batching plus complete
   ordinary-run scopes, merging overlapping scopes per source. It costs
   liveness for a never-ending writer. Comparing each `write` separately cannot
   meet input 7; if this cost is unacceptable, an explicit author-visible
   transaction boundary needs a separate design and API review. B and D–F
   wait on this decision, not an implementation guess about when writes end.
5. **Save gate and overtaking.** Recommend persistence before a due world call,
   cancellable due writes that later ordinary writes can overtake, and ordinary
   whole-source take-back. This cannot preempt filesystem operations. C–E and
   the public semantics wait on acceptance; it is not today's write contract.
6. **Restart and shared event order.** Recommend late admission whenever a
   loaded record still owes work, replacing #361's past skip. Agree the event-end
   order and commitment hook with #301 before F–G. Reaction baselines and press
   admission need no policy change. Rejecting late admission would require
   revising the restart tests and the promise this concept makes.

Limits that remain even if all recommendations are accepted:

- At-most-once description/attempt **within a mount** is not exactly-once work
  in the world. A crash after a saved end marker but before the external call
  can lose the end. A crash after the external call but before durable progress
  can repeat it after restart. The existing hand-over save bound has the same
  uncertainty. No success log or kept bit makes the two systems atomic.
- Waiting due work can starve; in-flight external code may ignore abort.
  A net-staleness decision cannot undo an effect already sent. Authors must
  choose idempotent endings where possible and use exclusive groups for
  conflicting world effects. No automatic retries, backoff or durable run queue.
- One source exposes one current moment. No timer history, cron semantics or
  replay of every missed recurrence. Remember reached moments for the mount's
  lifetime; an unbounded series has an unbounded identity-memory cost. A bounded
  alternative needs a new constraint on reintroducing older moments, not a
  silent high-water mark that drops legitimate earlier replacements.
- Loading can fail before a moment is knowable. The source failure is the
  available evidence until its data loads; no invented deadline or promise of
  eventual execution. A declaration omitted from the entire deck cannot be
  discovered without changing how membership is declared.
- This is a design from fixed source and supplied failure evidence. No product
  implementation, regression execution, hardware validation or external-service
  validation is claimed. Review of this proposal does not approve its API or
  authorise the implementation slices.
