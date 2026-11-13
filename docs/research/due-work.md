# Due work: reaching the moment without holding a press

**Proposal, 2026-11-12; design only.** This answers #359, including on-time
performance: #353 closed unmerged, and `KeptSourceSpec.due` is absent at
`d4fa280`. No due-work behaviour below is implemented or accepted. The
[proposed public API](#8-proposed-public-api) needs API review before construction;
the [implementation slices](#9-implementation-slices) are proposed boundaries,
not filed tickets.

**Due work may wait, but waiting owns no place in input order.** Descriptions,
data waits, continuations and waiting due writes reserve no source, group or
input-order position. A due action never supersedes an ordinary run. A press
can supersede an admitted due run without waiting for its execution to settle.
That is a direct admission rule: reactions caused by due changes still use the
ordinary press path, and field take-back has its own documented limit (§5).
It is not a guarantee that every downstream effect preserves every press.

Keep `due(data)` returning `{ at, perform(now) }`. Re-evaluate that pure callback
at a fresh admission attempt; only admitted effects count as an attempt.
Use `now` to select what is still right to do late. Dispatch an admitted action
in the same synchronous turn as applying its expected changes, without waiting
for their saves. On restart, perform what the loaded data still owes, late and
logged. A complete `DeckSpec.keptSources` list makes discovery independent of
pictures, including closed content and sources no control reads.

### Changes from the earlier proposal

The save-before-dispatch gate is removed because it could persist a consumed
obligation without ever calling the world. Pure `perform(now)` evaluation is
restored because deck-author tests can observe its late choices. Waiting alone
no longer consumes a moment, so a never-started obligation can be restored.
The source list now means complete kept membership. Failure diagnostics report
field restoration rather than inferring ownership from a later source write.
Interrupted dispatched work remains explicitly uncertain; stopping does not
restore it merely to arrange another attempt. The reasons and alternatives
are below, including the resulting push and quit limit.

## Evidence

References are frozen: **base** is `d4fa280049ac4e2283a3d2af339740e1cb51bb33`;
**attempt** is `1e7e1abbb05b156b66c3cd28c1ee825108624ea4`;
**fields** is #347 / PR 363 at `f8a263f8638c766af68528777dfb4cb936bb1786`;
**reactions** is #301 / PR 365 at `8b071e271e86f181f086e019ded765d3beb5d18a`.
A `path:line` citation names that revision, not a future implementation.
Fields and reactions are compatibility inputs here, not claims that this
worktree contains their implementations.

| Evidence                                                                                                                | What it establishes                                                                                                                                                                                                                                                        |
| ----------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Base `packages/core/src/source.ts:58`, `:285`, `:357`; `packages/core/src/layout.ts:177`                                | Kept definitions are in a `WeakMap`; there is no due API or enumerable deck membership.                                                                                                                                                                                    |
| Base `packages/core/src/runtime.ts:586`, `:604`, `:1564`, `:1600`, `:1645`, `:1655`, `:1862`                            | Waiting presses and held writes share input order and propagate blocked groups and sources. A due write in that walk can block unrelated input transitively.                                                                                                               |
| Base `packages/core/src/runtime.ts:1679`, `:1691`, `:1711`, `:1726`, `:1951`, `:1997`                                   | Expected writes and world dispatch share a synchronous admission turn; saves are asynchronous. Base take-back is whole-source, but the proposed rules below use the fields contract instead.                                                                               |
| Fields `packages/core/src/runtime.ts:1997`, `:2015`, `:2025`; `packages/core/src/types.ts:266`                          | Changed top-level fields restore only while their current value deeply equals the expected value. Nested values are indivisible. An equal later write can still be restored. The run's own source write ends its take-back; non-plain data retains whole-source ownership. |
| Base `packages/core/src/runtime.ts:1141`, `:1175`, `:1200`; `packages/stream-deck-app/src/surface.ts:213`, `:240`       | `nextDue` drives wakes and considers future times; equal-clock work needs event-end dispatch.                                                                                                                                                                              |
| Base `packages/core/src/runtime.ts:1757`, `:1951`, `:2398`, `:2228`                                                     | Load/save callbacks need containment; initial drawing does not discover closed content or invisible sources.                                                                                                                                                               |
| Base `packages/testing/src/index.ts:16`, `:127`, `:428`, `:453`                                                         | The test deck runs no action. A recorded run stays open until explicitly settled; `workRun` resolves its body to nothing and performs only declared follow-ons. Its recording world is not a deck-author API.                                                              |
| Reactions `packages/core/src/runtime.ts:98`, `:279`, `:1280`, `:1305`, `:1345`, `:1355`                                 | A held mount performs no autonomous effects; `commit()` establishes reaction baselines. Source learning differs from a change; reaction entries use ordinary presses.                                                                                                      |
| Reactions `packages/plugin/src/live/deck-worker.ts:72`, `:76`, `:79`; `packages/plugin/src/live/protocol.ts:18`         | `hold` gives file ownership and commits; `release` stops the predecessor before draining existing saves. Reuse this boundary, without another activation signal.                                                                                                           |
| Base `packages/plugin/src/live/shell.ts:950`; reactions `packages/plugin/src/live/shell.ts:961`                         | Handover waits for saves within bounded lifecycle cleanup. It does not guarantee an external effect completed.                                                                                                                                                             |
| Attempt `packages/core/src/runtime.ts:1652`, `:1716`, `:1901`, `:2187`, `:2193`, `:2367`                                | Obsolete data-ready starts, blocked-source propagation, interrupted settlement and false partial-work claims explain the required counterexamples.                                                                                                                         |
| [Kept sources](kept-sources.md), §§3–5, 7; [owed work](owed-work.md), §§4, 8–9; [reactions](reacting-to-data.md), §§4–5 | Persistence and restart rationale, the earlier due API, ordinary reaction admission and the distinctions this note must preserve. Historical whole-source take-back descriptions yield to the fields contract above.                                                       |

#359's case list and twelve numbered inputs, plus #361, are restated as proving
cases in §6. #353 at `0624f02`, `dc5b049`, `7644639` and `1e7e1ab` supplies
previously reproduced undone presses, per-write staleness, self-deadlock, stale
time, transitive blocking and settlement failures. This design does not execute
that branch again.

## 1. Options and reasons

### Waiting and restart

| Choice                                                | Consequence                                                                                                                                        | Decision                                                                                                                                            |
| ----------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------- |
| Skip whenever group, data or input prevents admission | Smallest design only if it also rejects every due-origin write that would wait. An otherwise healthy timer can remain owed indefinitely.           | Main waiting alternative.                                                                                                                           |
| Queue due work as ordinary input                      | A waiting continuation can hold its predecessor's write; a due write can block unrelated presses through a source.                                 | Rejected.                                                                                                                                           |
| Wait outside input order                              | Keeps an obligation live while giving ordinary input precedence. Requires separate cancellable due write requests and whole-change reconciliation. | Recommended. This explicitly overturns the busy-skip behaviour listed as worth keeping in #359: an end should run when the group becomes available. |
| Log past-at-load moments without acting               | Prevents a delayed chime, but also leaves a promised undo undone.                                                                                  | Rejected as the complete restart rule; replaces #361's past-at-load skip.                                                                           |
| Derive from current kept data after restart           | No durable action queue. A late end can suppress optional effects. It cannot infer whether an interrupted external call completed.                 | Recommended, with §5's interruption policy.                                                                                                         |
| Persist a separate execution/acknowledgement journal  | More recovery phases, but no atomic transaction with an external service.                                                                          | Deferred.                                                                                                                                           |

No fairness, timeout or retry cadence is implied. A busy group, unresolved read
or never-ending source writer can starve due work. A wait is observable; a press
can still change or cancel the obligation.

### Dispatch and stopping

| Choice                                                                                             | Benefit and cost                                                                                                                                                                                                                                                                                            | Decision                                                                                                        |
| -------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------- |
| Save the consumed obligation, then dispatch                                                        | Makes durable consumption precede the call. A push can detach after the save and before the call, losing an end with no call at all. Requires new save-failure plumbing, since base `save()` does not reject.                                                                                               | Rejected.                                                                                                       |
| Save first; restore due expectations on stop/detach and drain that restoration before file release | Can recover undispatched and interrupted work when restoration makes it owed. Must distinguish begun effects, support partial field restoration, and extend teardown to drain runtime-coalesced saves before file release. Equal later writes can be undone; already-completed external effects can repeat. | Rejected for this proposal. It changes stop semantics to retry uncertain work.                                  |
| Dispatch synchronously with expected changes, save asynchronously, keep ordinary stop semantics    | Removes the scheduled save-to-dispatch cancellation window and its wait state. An interrupted dispatched action can still leave its consumed marker kept even if the external effect did not finish.                                                                                                        | Recommended. Report that uncertainty explicitly; do not promise completion or automatic retry across push/quit. |

The third choice preserves the premise of ordinary kept writes: once their
expected change is applied, the world is asked in the same turn. It is **not**
an at-least-once completion guarantee. If an ending must survive interruption
after dispatch, the world should hold the end, or a separate acknowledged-work
design is needed. Whether this interruption limit is acceptable is an explicit
acceptance question, not a successful recovery claim.

### Lateness and deck-author tests

| Choice                                                       | Cost                                                                                                                                                                                                                                                              | Decision                                                          |
| ------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------- |
| `perform()` once; guard inside the run with `RunContext.now` | Fewer pure evaluations, but the test deck never executes the guard. A deck author needs a separately exported pure helper/unit test or another public testing capability. Threading `scheduledAt`, or adding it to due-origin contexts, also needs justification. | Rejected as the default authoring model.                          |
| Pure `perform(now)` at fresh admission attempts              | Effects, groups and data dependencies can change while waiting, so plans must be discarded and checked again. Identity remains source plus moment, not callback result. The test deck sees the chosen effects and payloads.                                       | Recommended. No new testing member or due-specific clock context. |

`now` is the current deck beat at the **first admission of a piece**, or at an
unsuccessful attempt to make that admission. Re-evaluate after time or relevant
readiness changes; never retain a timestamped plan across a wait. After the
first effect begins, freeze the selected effects and admit each part at most
once. A delayed continuation's existing `RunContext.now` is its own start time;
its actual late start is logged. `perform(now)` cannot predict another wait
inside a started piece or a run body. Timing decisions for those later stages
need a pure helper tested separately, or a separate due obligation. The teaching
must not claim the test deck executes run-body guards.

## 2. What may wait

Identity is the source object and the validated scheduled millisecond of `at`.
Dates snap forward to the beat; `exact` opts out (base
`packages/core/src/clock.ts:88`). Logs use the scheduled ISO UTC moment.
Different descriptions at that moment are the same piece. Callback evaluation
is pure planning, not evidence that anything ran.

| Wait                              | What holds it                                                                                                                                                        | What it owns                                                                                                                                    |
| --------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------- |
| Future or ready description       | Clock; an unsettled execution or waiting ordinary press in a required exclusive group; ordinary precedence on a required source; an unfinished external change scope | Description and dependency subscriptions only; no expected values, group/source reservation or input-order position                             |
| Expected data loading             | The shared kept-source read                                                                                                                                          | A cancellable subscription. Read completion schedules a new full admission check after ordinary input; it cannot directly start the old action. |
| Continuation / later initial part | Its predecessor's required outcome, then group/data/source readiness                                                                                                 | Pending effects of this piece only; no place ahead of input                                                                                     |
| Due run's read                    | Its ordinary shared source load                                                                                                                                      | Its run's waiter; abort releases this waiter without waiting for the shared read                                                                |
| Due run's write                   | Load or earlier ordinary precedence; an unfinished ordinary change of that source                                                                                    | Separate cancellable request invisible to ordinary input ordering                                                                               |

Only an admitted action owns a run and its usual expected changes. Same-group
due actions are serial, even within one piece. An unsettled aborted execution
still delays another due action of that group; it cannot delay a press's
existing supersession behaviour. Non-exclusive groups impose no group wait.

A due waiting write is absent from ordinary `heldWrites`, `contested`,
`mustHold`, `blockedGroups` and `blockedKept`. It observes ordinary precedence
without becoming precedence. A newer ordinary write to its source can overtake
it: reject the due request, cancel its remaining piece and log the reason,
rather than later overwriting newer input. Ready due requests keep call order
within a piece; across pieces use scheduled moment then kept-list order.

This changes the **due-origin** `RunContext.write` ordering contract and needs
API approval. Ordinary runs retain their input-order contract. Serial physical
saves remain serial: an ordinary write can await storage I/O already in flight,
including I/O initiated by due work. The guarantee concerns admission and input
ordering, not preemption of filesystem operations.

## 3. Proposed operational rules

1. **Complete membership.** `DeckSpec.keptSources` lists every kept source the
   deck can use. At mount load only listed sources having `due`; listed non-due
   sources retain lazy loading. Encountering any unlisted kept source is an
   error, whether through a control read, run/fetch read, expected change,
   `RunContext.write`, reaction read or test serving. An encountered omission
   is refused before that operation changes data. An entirely unimported source
   cannot be detected; restart tests must include every intended obligation.
   Refuse duplicate objects, names and non-kept entries before starting loads.
2. **Validate without effects.** `due(data)` and `perform(now)` are pure.
   Validate an object, a valid finite `Date` and a function, preserving its
   receiver. An invalid/throwing `due` logs once per unchanged data version and
   reason, and may heal on later data. Calling it or planning effects does not
   save, supersede, claim action names permanently or mark an attempt.
3. **One clock.** Future moments enter `nextDue`. Equal or past moments become
   ready after the current event, without another clock move. A clock jump
   considers due work at its endpoint, not intermediate walked times. Backward
   or repeated advances do not repeat an admitted piece. A source read settling
   after its moment makes it ready late, whether it was future at mount or
   already past; there is no first-read-time cutoff. Unreadable data yields only
   the ordinary source failure until an obligation becomes knowable.
4. **Fresh admission.** After startable ordinary input/writes and ordinary
   reactions have run, reconcile complete external changes (§4). If committed,
   with ownership and stable source data, call `perform(currentBeat)` and plan
   its full initial set using existing page/name/effect/shape validation.
   If any external group/source/data prerequisite is unavailable, perform
   nothing, retain no expected values or stale effects, and wait for a relevant
   event. On retry derive the current groups and dependencies again. A waiting
   press counts even if its own data is not loaded or it waits on another read.
5. **Begin atomically with dispatch.** Once that initial set is ready, keep
   the chosen plan and apply parts in order. Applying an action's expected
   kept changes and calling `world.perform` are one synchronous admission turn,
   as on base; there is no save gate. Catch a synchronous world throw as a
   failed action. A save failure marks data stale and logs as it already does;
   it does not retroactively cancel an action or invent a successful save.
   Create the action context at its dispatch, with the current beat as `now`.
   A later external scope can begin only after that call: there is no admitted
   action parked at a save gate awaiting a staleness decision. Its subsequent
   writes and continuations still respect unfinished scopes.
6. **Attempt memory tracks attempts.** Mark a moment attempted immediately
   before its first effect is committed, or on a terminal planning failure:
   invalid effects, throwing `perform`, or an empty result. Never mark it merely
   because its clock was reached or its group/data was unavailable. A stale
   cancellation before the first part admits leaves it eligible if restored.
   Admission, failure, refusal, supersession or a no-op result suppress another
   attempt for that moment in this mount. Restoring an already-attempted moment
   explicitly logs suppression once for that reappearance. A failed action's
   own take-back is explained by its failure line instead of a duplicate
   suppression line.
7. **Each part once.** Validate the initial set before any part runs. A
   temporarily blocked initial set runs nothing, including its messages/page
   changes. Once it begins, do not rerun `perform` or replay its prefix. Same-group
   actions wait for each other's real execution settlement; other groups may
   overlap. Resolved effects precede declared `whenWorked` follow-ons. Each
   continuation is admitted afresh, retaining origin identity and actual start
   time. A refusal/failure/supersession/stale cancellation/overtaken write drops
   remaining parts visibly and aborts other open runs of that piece.
8. **Own progression only.** One piece is active per source. Its **own changes
   to its owning source** do not invalidate it; derive its own next moment only
   after all its runs settle. If that next moment is already reached, log it as
   not performed and consume that skipped recurrence for this mount. Do not
   defer it to another beat or replay elapsed history. An ordinary operation
   can still introduce a distinct unattempted earlier moment. Changes by other
   operations, including another due piece, follow §4 and can cancel an open
   piece. There is no exemption for an external snooze.
9. **Failure and restart.** Apply the fields contract in §5 to failed or
   superseded runs; do not infer restoration from source write counts. A run's
   own write may already have ended its take-back. There is no same-mount retry.
   Restart discards attempt memory and derives only from current kept data:
   retry is possible only if that data still describes an obligation. After
   successful actions settle, an unchanged obligation logs still-due and stays
   suppressed in this mount. The end should clear or mark it in expected data.
10. **Stopping has one boundary.** Before file release, disable due admission,
    cancel descriptions/subscriptions/pending writes and abort open runs. A
    never-begun piece changes no data and logs stopped-before-begin. A dispatched
    open action retains its kept changes and logs interrupted/completion-unknown.
    Completed actions retain their changes. No due stop take-back is added.
    No later outcome starts a continuation or produces another due line. Stop
    is idempotent. Replug is not stop and retains all in-memory attempt history.

Pure reevaluation can call `perform` more than once for one waiting moment;
this deliberately replaces the earlier materialise-once rule. It cannot repeat
an action. A net-unchanged press does not destroy and recreate a piece or duplicate
its wait line. Once begun, that piece's effects do not change under its feet.

## 4. A complete external change decides staleness

Staleness compares scheduled moments, not incidental fields, callback objects
or individual `keepValue` calls. For its own piece only, its own source changes
are progression. Every other operation touching that source is external:
user input, reactions, ordinary runs, and another due piece's writes or take-backs.

Batch synchronous admission's planned supersession take-backs and all expected
writes. If it starts runs, retain the pre-change description until that
operation's runs, resolved effects, declared follow-ons and outstanding writes
settle, including failure take-backs. A run that writes no moment, awaits, then
restores the same moment creates one comparison, not two cancellations. Visible
data still changes at each write; only due reconciliation waits.

Overlapping external operations merge comparison scopes per source. Compare
before the first external change with the value after all contributors settle.
Pending due actions and continuations touching that source cannot admit during
the unfinished scope. Open due runs can already have affected the world, but
their new source writes park and their later parts wait. Their own changes do
not contaminate that comparison. A cancelled run's immediate take-back joins
the synchronous external batch that cancelled it.

**Cross-source due work is external to the other piece.** If the focus end
writes `lightsTimer`, its expected writes, later writes and take-backs belong
to one external scope for the lights piece. A final cleared timer cancels that
piece; a temporary clear restored before settlement does not. Its own focus
progression remains exempt only from focus's self-invalidation.

Avoid cycles between admitted due operations: a due run's new write that would
wait on another due operation's unfinished scope is rejected, and its piece is
cancelled with the cross-piece-conflict reason. It may not park while retaining
an operation the other piece needs to finish. Pending descriptions hold no
operation; they can wait safely. Ordinary operations always retain precedence
and can settle without waiting for a due request. This is a necessary extension
of the due-write drop policy, not a new ordinary-input wait.

If the final moment is unchanged, preserve the piece. If moved or removed,
cancel pending parts, abort open runs, drop their waiting writes and derive the
replacement. If no part began, restoring that old moment is eligible again.
If already attempted, log suppression. A press in the same exclusive group can
still supersede an admitted due run immediately regardless of the net moment;
that is ordinary group supersession, separate from semantic staleness.

An external writer that never settles can postpone a source forever. The start
of a timer should write its end and finish, not retain a looping run. Net
comparison cannot undo an external call already sent. Conflicting actions need
an exclusive group, including when their expected fields are equal.

## 5. Field take-back, downstream effects and lifecycle authority

### Field take-back is retained

Use #347 as decided: restore each changed top-level field still deeply equal
to what the run expected, preserving other fields. Nested values restore whole;
absence restores as absence; non-plain values retain their documented fallback.
The run's own write ends its take-back of that source. These rules apply to due
runs just as to other runs. Taking back a subset does not mean the whole expected
change was taken back, and a later source write does not prove that none was.

An equal later write is the documented limit: D sets `ended: true`; an unrelated
press also sets `ended: true`; D fails; D can restore `ended: false`. This can
undo that later field value. The direct no-supersession rule does not strengthen
field ownership. Put D and that press in the same exclusive group: the press
supersedes D and takes back its eligible fields **before** applying its own
change, so D's later rejection cannot take it back again. Do not change #347's
policy or add per-field versions in this feature.

Failure logs report all/some/none of the source's changed fields actually
restored, or no expected change. An own write ending take-back is one possible
reason for none. Do not say another source write necessarily preserved the end,
or promise a retry. Observe the final `due(data)` after complete scopes settle.

### Reactions remain ordinary presses

Reuse #301's event boundaries and ordinary reaction path. After an event's own
ordinary changes and input/write walk, evaluate reactions with their existing
entry rules, then reconcile and admit ready due work. Due-produced changes are
subsequent complete events under those rules, not an entry for each internal
write or take-back. Keep #301's within-event loop guard and first-report baselines.

A reaction caused by due work **may supersede a press**. For example, an open
`warmLights` press in `lights` can be superseded by an ordinary reaction to
`focus.ended` that fires `setLight(cool)` in `lights`. The no-supersession rule
applies to direct due-origin admission and its own continuations, not this new
ordinary reaction operation. Preserving #301's path requires stating that
boundary rather than claiming causal no-supersession.

Likewise, after restart the source load is a baseline, but a late end's later
expected change is a real reaction entry. An unconditional `on ended → chime`
reaction can play the chime the late guard omitted. Put optional end feedback
in `perform(now)`/its selected follow-on, or make the reaction's read include
its own clock/lateness condition. Deck-kit must teach and test both situations;
there is no inherited late flag or due authority on a reaction.

`[chime(), end()]` also has different admission semantics: on ordinary press
and reaction paths, the second action of the same exclusive group supersedes
the first; due work serialises them. Shared validation and `fired` do not imply
shared queueing. This distinction is reflected in [reacting to data](reacting-to-data.md#5-due-work-and-reactions-two-concepts).

### Commit once; stop before release

Use PR 365's held mount and `MountedDeck.commit()` (subject to its final API
name). While held, do not call due `perform` or admit autonomous effects.
Commit takes fresh reaction baselines and enables due reconciliation; kept
loads additionally require file ownership. The worker already performs
`kept.hold(); hosted.commit()` on `hold`, and `hosted.stop()` before
`kept.release()` on `release`. Extend those boundaries for due work; do not
invent another activation message or keep autonomous dispatch alive in the
predecessor's disposal grace. A refused candidate never began due work.

**What an open admitted piece leaves:** if dispatch already occurred, retain
its expected data, including a consumed `ended` marker, and its successful
mid-run writes. Report interruption while stopping, before authority is released.
The successor loads exactly that record. If it owes nothing, it makes no new
call; this does not establish that the old external effect finished. If only
waiting work existed, no consumed marker was written and the successor can
perform it late. Stops cannot interleave between applying due expected changes
and the synchronous world call; a synchronous throw follows failure take-back.

On graceful quit use the same synchronous stop report before teardown. Existing
storage shutdown can still cut a save short; no new deadline or flush guarantee
is proposed. If an in-flight save completes before release, the successor sees
it; if bounded disposal interrupts it, the successor can see the previous value
and repeat the dispatched end. Crashes can have the same uncertainty without
any interruption log. A routine push/quit may instead retain a consumed marker
for an externally incomplete call. This is an explicit limit of the chosen
interruption policy, not a case claimed to recover automatically.

### Log contract

Use source names, scheduled ISO UTC moments and action names, without data
values. `part` is an action name, `a message`, or `showing <page>`. On-time
successful dispatch is silent. The following are distinct, testable outcomes:

```text
<source>: what was due at <at> is waiting: <reason>
<source>: what was due at <at>: <part> is waiting: <reason>
<source>: what was due at <at>: <action> began late, at <now>
<source>: what was due at <at> was not performed: <reason>
<source>: what was due at <at>: <part> was not performed: <reason>
<source>: what was due at <at>: <action> failed: <why>; take-back of <name>: <disposition>
<source>: what was due at <at>: <action> was interrupted after dispatch; completion is unknown; its kept changes were retained
<source>: what was due at <at> is still due after its actions settled; not repeated in this mount
<source>: what is due could not be worked out: <why>
<source>: due work reporting failed: <why>
```

- Wait reasons: `its exclusive group is busy`, `a press of its exclusive group
is waiting`, `the kept data of <name> is loading`, `an earlier ordinary change
of <name> is pending`, or `an external change of <name> has not settled`.
  Emit once per piece/reason; after a part begins, pending parts have their
  own deduplicated wait lines. Reevaluating a pure callback is not a new wait.
- Whole-piece not-performed applies only before a part begins. Reasons include
  `a complete external change moved or removed its moment`, `its effects were
refused: <why>`, `perform failed: <why>`, `<name> could not be read: <why>`,
  `the deck stopped before it began`, `this moment was already attempted in
this mount`, and `the next recurring moment is not in the future`.
- After a part begins use named-part reports: `a press superseded its run`,
  `its waiting write of <name> was overtaken by an ordinary write`, or
  `its write of <name> conflicts with another unfinished due operation`.
  Every known unstarted remaining part gets `the remaining work was cancelled
after <part>'s <failure|refusal|supersession|stale change|overtaken write|cross-piece conflict|stop>`.
  Do not evaluate pending run bodies to invent future parts for a log.
- A failed action keeps its ordinary `<action> failed: <why>` line and gets one
  due take-back line per expected kept source. Dispositions are `all changed
fields restored`, `some changed fields restored`, `no changed fields restored`,
  `take-back ended by this run's own write`, or `no expected change` for the
  obligation's source when applicable. Non-plain data says `value restored` or
  `value not restored`. Report the observed result, not just whether the source
  was written later. Do not print field values or claim a restart will retry.
- A worked earlier part and a failed/refused later part get separate outcomes,
  never a promise that an earlier open part's change stays. That part may later
  fail and restore some fields. No save-before-dispatch failure line remains:
  storage failures use existing `<name>: could not be kept: <why>` diagnostics.
- Lifecycle interruption lines are emitted synchronously during stop, once per
  dispatched open due action. Later abort/rejection callbacks clean up silently;
  no effects or due lines occur after the stop boundary. No retry is promised
  whether data was retained, rolled back before stop, or not yet persisted.
- Resolve/reject waiters, settle saves, release admission state and try later
  sources in contained/finally paths. A throwing host logger makes one
  best-effort reporting-failed call to the default error sink, never recursively
  back to the host. A throwing fallback cannot interrupt progress either.
  Cover load-settlement paths and save queues, not only the due microtask.

A group released twenty minutes late produces:

```text
focus: what was due at 2026-11-12T18:30:00.000Z is waiting: its exclusive group is busy
focus: what was due at 2026-11-12T18:30:00.000Z: endFocus began late, at 2026-11-12T18:50:00.000Z
```

Fresh `perform(now)` sees 18:50 at admission. The second line says the action
began; it says nothing about whether its external effect completed.

## 6. How a test shows it

These are prospective assertions, not executed regressions. Use a fixed clock
and deferred reads/world outcomes, never live services. Mounted-core tests cover
promise settlement and action contexts; deck-author tests use only the public
test deck. Plugin lifecycle tests use an emulated app, file-backed kept storage
under a temporary home, and recording world calls.

### The deck author's late guard and start run

A proposal example keeps the mandatory undo first and selects its feedback
before admission. Names below are the example deck's exports; no new testing
helper is implied. The feedback actions use separate non-exclusive groups;
if they shared an exclusive group, the test would settle each before the next
could fire.

```ts
// On the focus source: no optional feedback when more than a minute late.
due: ({ endsAt, ended }) => endsAt === undefined || ended
  ? undefined
  : {
      at: endsAt,
      perform: (now) => endFocus().whenWorked(
        now.getTime() - endsAt.getTime() > 60_000 ? undefined : [flashDesk(), chime()],
      ),
    },
```

```ts
// An ordinary recorded start remains open until the test settles it.
await live.key(3, 5).tap();
await live.workRun(startFocus);
await live.advance(25 * 60_000);
expect(live.fired.at(-1)).toEqual({ action: "endFocus" });
await live.workRun(endFocus);
// For an on-time end, the selected flash/chime follow-on now appears.
```

The late test starts with `serving(focus, { endsAt: END, ended: false })` at
`END + 20 minutes`, asserts `endFocus` fired, then calls `workRun(endFocus)` and
asserts no flash/chime fired. This exercises the pure late guard and declared
follow-on without running an action body. A second test intentionally leaves
`startFocus` open, advances past END, and sees a wait with no end. Settling the
start at that later clock admits one late end with no feedback. `serve` can
also settle an expected run, but use `workRun` when the test wants to settle
without replacing the kept record. Neither `tap` nor `advance` implies run
completion. A unit test of a run-body helper is still required if a later stage
makes additional lateness decisions; `workRun` cannot exercise that body.

### Case-to-assertion map

| Case / #359 input                | Proving assertion                                                                                                                                                                                                                                                                                                                                                                             |
| -------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| On time, equality and clock jump | No effect before 18:30; one at 18:30. Equal-clock loaded or written moment dispatches at event end without another advance. Jump to 18:50 calls fresh `perform` and records one late end with 18:50 context, never an intermediate walk time. Stop before event-end dispatch: no call.                                                                                                        |
| Deadlock / 3                     | `[chime(), end()]` in one exclusive group runs serially. Chime's awaited kept write settles while end waits outside input order; end then begins. Repeat with an open ordinary press and a due follow-on.                                                                                                                                                                                     |
| Held press then lost work / 2    | A press starts while due continuation waits and can supersede its open predecessor, with named cancellation. Control: a never-begun piece survives a net-unchanged press and starts once it settles; it never holds that press.                                                                                                                                                               |
| Undone press / 1                 | Open a press with `note = 1`. Due action in its group applies no expected change and makes no call until it settles. A waiting ordinary press of that group also counts as busy, even on a different read.                                                                                                                                                                                    |
| Held write / 4                   | While ordinary input waits on `slow`, park a due run's `write(note)`. A press of the due run's group starts, aborts it and rejects its write without releasing `slow`. Repeat with a never-settling read.                                                                                                                                                                                     |
| Transitive source block / 5      | Due work does not start ahead of a waiting press of its group. Also start due first, then create that waiting press and due write: an unrelated press and ordinary run's write of `note` both apply, overtake and reject the due write. No ordinary barrier derives from that request.                                                                                                        |
| Obsolete load callback / 6       | End waits for `history`; snooze changes 18:30 to 18:40 and settles. Resolve history: no old end or expected change, one stale line, future 18:40 end. Repeat while snooze remains open and with two different reads.                                                                                                                                                                          |
| Whole change / 7                 | Admission take-back briefly removes a moment then restores it; no stale cancellation or duplicate wait line. Repeat with awaited run writes no-moment then same-moment, plus overlapping scopes. Only final net change cancels. Pure reevaluation may occur; world admission never duplicates.                                                                                                |
| Restored never-begun moment      | Reach 18:30 behind a busy group; move to 18:35, then restore 18:30 in separate settled presses. Old cancellation logs once; after release, restored moment admits one late end. No attempted-memory suppression. Control: restore a moment with an admitted or refused set and assert one explicit already-attempted line with no second admission.                                           |
| Wait crosses time                | Release group at 18:50; `perform(now)` re-evaluates at 18:50 and omits old feedback. One late line, one end, correct action context. No stale timestamped plan survives.                                                                                                                                                                                                                      |
| Failure / 8                      | Fail due end, observe fields actually restored and no same-mount retry. New mount retries only if resulting data still owes work. Own write ending take-back is logged as such. Later different fields preserve themselves; an equal later write can be restored under #347. Same-group control takes back due before applying the press and preserves that press afterward.                  |
| Discovery / #354 / #361          | Hidden-page, dial, strip, closed-content and invisible due sources all load from complete membership at mount; no content drawing is needed. Future, equal and past records all behave. Listed non-due sources remain lazy; every kind of unlisted kept encounter refuses. Separate decks do not share membership.                                                                            |
| Load spans moment / 9            | Mount 18:29; source answers 18:31 with 18:30 obligation: one late end. Also past before first read, equal first read and read-error recovery; no first-read cutoff or silent drop.                                                                                                                                                                                                            |
| Refused continuation / 10        | Initial end works, returned or declared continuation's `expect` throws: named not-performed and remaining-part lines, no call. Initially invalid set performs no messages/page effects. Busy continuation waits rather than being refused.                                                                                                                                                    |
| False partial-work claim / 11    | A begins, B is refused, A then fails: B's line says nothing about A's future ownership; A later reports partial/all/none field restoration as observed. Repeat with A already worked and B superseded.                                                                                                                                                                                        |
| Logger / 12                      | Throw on due wait/read-ready/validation/failure/stop lines and at fallback. All independent reads and writes settle, source queues progress, later sources admit and presses start; no unhandled rejection or half-applied press.                                                                                                                                                             |
| Recurrence and scopes            | Own tick progression derives only after settlement. An already-past next recurrence logs terminal skip and never replays on later beats. External snooze cancels an open end after its complete scope. Focus's writes to lightsTimer stale its piece on final removal, not an intermediate removal/restoration. A cross-piece write conflict rejects rather than creating a scope wait cycle. |
| Validation and memory            | Null, invalid Date, non-Date, non-function and thrown descriptions log deduplicated reasons and heal on later data. Preserve `this`. No repeated admitted moment after failure take-back, replug or backward advance. A distinct earlier unattempted replacement remains eligible.                                                                                                            |
| Downstream reactions             | Open warmLights; due ends focus; ordinary cool-light reaction supersedes warmLights, documenting the direct-rule boundary. Restart late then end: unconditional ended reaction can chime; the taught clock-guarded alternative does not. Reaction supersession follows ordinary #347 field restoration.                                                                                       |

### Lifecycle walk

Let `T = 2026-11-12T18:30:00.000Z`, and let file record
`{ endsAt: T, ended: false }` describe `endFocus`. Each row is a separate
emulated-app test with recording calls, except replug, which also has a public
test-deck test. No real installation or hardware is required to prove storage
and generation ownership.

| Event                                     | Starting record, clock and execution                                                                         | Event and expected action / line                                                                                                                                                                                                                                                                                                                             |
| ----------------------------------------- | ------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Replug before due                         | Loaded record above at 18:29; no action                                                                      | Replug same worker; do not reload a successfully held record or reset attempt memory. Advance to T: one end. No interrupted line.                                                                                                                                                                                                                            |
| Replug while waiting / open               | At T the piece waits behind an ordinary group run, or its end has already dispatched with `ended: true` held | Replug keeps that wait/run. The wait line is not repeated; release the blocker for one end, or settle the existing end with no second call.                                                                                                                                                                                                                  |
| Plugin restart with file-backed kept data | Write the unended record at 18:29, stop the shell with no due admission                                      | Restart shell through the emulated app at 18:31 using the same temporary kept directory/profile: commit/load then one end and `endFocus began late, at 18:31...` in the full ISO form. Settle and persist `ended: true`; a second shell restart at 18:32 fires nothing. This exercises file loading, not just `startDeck` seeding.                           |
| Reinstall                                 | Persist unended record at 18:29; old runs gone                                                               | Replace the temporary installable/bundle fixture, preserve the profile's kept directory, then mount through the emulated app at 18:31. Same late end as restart. Reinstall with persisted `ended: true`: no end. A renamed profile is a different storage identity and is not this case.                                                                     |
| Push while only waiting                   | Unended record at T; ordinary group run keeps due unadmitted                                                 | Commit successor at 18:31. Predecessor logs `the deck stopped before it began` and changes no due data. Successor's fresh group and loaded unended record allow one late end. No old data-ready callback can start afterward.                                                                                                                                |
| Push with an admitted open end            | At T, dispatch end, apply `ended: true`, hold its world result; let save complete                            | Push at 18:31. Predecessor logs `endFocus was interrupted after dispatch; completion is unknown; its kept changes were retained` with source/moment prefix. Successor loads ended marker and makes no call. If old execution obeys abort before external completion, the undo can remain incomplete: this is the explicit interruption limit.                |
| Push during save                          | At T, defer end-marker save while recording that world dispatch already occurred                             | Commit successor. No cancellation after a completed save can prevent that earlier world call: it is already recorded. If save finishes before release, successor loads ended marker. If bounded disposal interrupts the save, previous unended data may cause a second late call; assert the storage warning and permit replay, not exactly-once completion. |
| Refused push / held mount                 | Predecessor unended at 18:29; candidate has held mount and queued kept loads                                 | Refuse candidate before commit: no candidate `perform` or world call; predecessor can end at T. Independently call `commit()` on a held core mount: ready due work becomes eligible exactly once, while reaction baselines remain baselines.                                                                                                                 |
| Graceful quit before admission            | Unended record at 18:29, or a never-begun piece waiting at T                                                 | Quit: no consuming due write; known waiting piece logs stopped-before-begin. Restart at 18:31 admits one late end.                                                                                                                                                                                                                                           |
| Graceful quit after dispatch              | End dispatched at T, saved ended marker, external outcome unresolved                                         | Quit emits the interruption line once and aborts; later rejection makes no new due line or follow-on. Restart at 18:31 loads ended marker and does not retry. Ordinary actions retain ordinary stop semantics.                                                                                                                                               |

The removed save-gate scenario has a specific negative assertion: there is no
observable admitted state with a consuming expected write and **no** recorded
world dispatch, except a synchronous call failure whose take-back is processed
as failure. Before the first admission, a stopped piece has no expected change.
After dispatch, lifecycle tests assert the interruption policy rather than
claiming the external effect happened. Unexpected process termination and
storage failure cannot satisfy graceful-stop reporting guarantees.

These cases cover all twelve numbered inputs and each case in #359. Each
implementation slice starts with a failing behavioural counterexample. String
checks of a declaration or prose are not evidence of scheduling behaviour.

## 7. How deck-kit teaches it

The model page teaches: keep the promised end as data; start writes it and
finishes; `due` plus the clock supplies the end. An `after` belongs to a live
run. Put every kept source in `keptSources`; pictures never establish ownership.
The curator teaches pure `perform(now)` reevaluation, same-moment identity,
field take-back, conditional recovery and due writes that may be overtaken.

Build-a-key teaches four tests: tap/start, explicitly `workRun(startFocus)`,
advance and end; restart past the moment; an intentionally unsettled start that
keeps due waiting; and snooze while another expected source loads. The late
feedback test chooses declared `whenWorked` effects in `perform(now)`, then
settles the end and inspects `fired`. Do not put the only observable late guard
inside a body the test deck never runs. Test any necessary run-body helper
separately without pretending `workRun` executes it.

The designer teaches two consequential distinctions. A reaction caused by a due
change is still an ordinary press and can supersede another press. Its late
feedback needs its own guard: a late restart end is a real subsequent entry,
not part of the load baseline. Also, same-group arrays on ordinary presses and
reactions supersede, whereas same-group due actions are serial; use this
intentionally rather than assuming `Effects` implies one admission policy.

Examples put mandatory idempotent undo before optional feedback. They state that
an open end interrupted by push/quit can leave its ended marker kept with unknown
external completion. Where that is unacceptable, prefer a timed world capability
that owns the end itself; this proposal is not an external acknowledgement
protocol. Keep conflicting end/mark-done controls in one exclusive group to avoid
#347's equal-later-write limit. Teach these tests, TSDoc and a dated whole-deck
instrument entry together after API acceptance. No teaching changes are built here.

## 8. Proposed public API

**Proposed, not accepted.** No aliases or alternate spellings. These fragments
are design signatures, not runnable declarations.

```ts
/** One kept source's obligation at one scheduled moment. */
export interface DueWork {
  /** Due moment, snapped forward unless made exact. */
  readonly at: Date;
  /** Pure plan at the current beat; may be called again before any effect begins. */
  perform(now: Date): Effects;
}

// Addition to KeptSourceSpec<Shape>:
/** Pure obligation derived from kept data; undefined means none. */
due?(data: DataOf<Shape>): DueWork | undefined;

// Addition to DeckSpec:
/** Complete kept-source membership; only members with due load eagerly. */
readonly keptSources?: readonly KeptSource<unknown>[];
```

`keptSources` absent means this deck uses no kept sources. Reads, expected
changes and writes all enforce membership. This is intentionally a hard change
for kept-source decks, not optional registration for the same behaviour.
Non-due membership still has a job: it authorises use and detects omissions
while retaining lazy loads. Sources not imported anywhere remain undiscoverable.

| Name          | Meaning and cost                                                                                                               | Decision                                                                                        |
| ------------- | ------------------------------------------------------------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------- |
| `kept`        | Short, but an adjective that can read as stored values; complete membership is not obvious.                                    | Rejected.                                                                                       |
| `keptSources` | Uses the established noun, matches the list of source definitions, and can mean all kept membership without a second mode.     | Recommended for complete membership.                                                            |
| `dueSources`  | Clear for a list limited to due sources, but establishes only scheduling discovery, leaving ordinary kept membership implicit. | Viable alternative only with a due-only contract; rejected with the complete-membership choice. |
| `due`         | Too easily confused with the source's own obligation callback.                                                                 | Rejected as a deck list name.                                                                   |

The accompanying semantic contracts go to the same API review:

- `KeptSourceSpec.due`, `DueWork` and `DeckSpec.keptSources` specify eager due
  loads, pure repeated planning, source/moment identity, complete-change scopes,
  attempt memory and lifecycle limits. No `scheduledAt` run-context addition:
  the guard has the source's captured due time and `perform(now)` directly.
  Annotating the callback return `DueWork | undefined` can resolve an inference
  cycle when its actions expect this source.
- `ActionGroupOptions.exclusive` documents ordinary supersession versus due
  serial admission. `RunContext.write` documents overtaking/drop and cross-piece
  conflict rules for due-origin runs; ordinary input order is unchanged.
- `MountedDeck.nextDue` includes future due moments; equal/past moments dispatch
  at event end. `advanceTo` plans due work at its endpoint. Wake/frame queries
  do not execute `perform`. No save gate or public save-success API is added.
- `MountedDeck.stop` retains its signature and non-restoring semantics. Its due
  interruption diagnostics are synchronous; it prevents later callbacks.
  `MountOptions.log` adds the §5 forms, including partial field take-back.
- Use PR 365's held mount and `MountedDeck.commit()` exactly at its commitment
  boundary, following any API-approved rename. Add no competing commit signal.
  Plugin file ownership remains an additional prerequisite.
- `@liquideck/testing` needs no new member. `fired` exposes pure late selection;
  `workRun` settles recorded starts/ends but never executes bodies. `startDeck`
  served records model restart data; separate plugin tests prove file-backed
  restart. Simulator reload uses its in-memory initial data, not plugin files.

## 9. Implementation slices

These are proposed one-PR outcomes after design/API acceptance, not filed
issues. Retain a visible behaviour and its counterexample in each; no slice
lands as unreachable due execution behind a later public trigger.

| Slice                                        | Visible outcome and proving test                                                                                                                                                                                                                                                                              | Depends on                                                   |
| -------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------ |
| A. Contain settlement diagnostics            | A throwing logger cannot strand a kept load/save or a waiting press. Existing public mounted-deck tests fail before containment and pass after it, including a throwing fallback. This is useful independently of due work.                                                                                   | Acceptance of diagnostic containment; no due API             |
| B. Declare complete kept membership          | Add the complete list and enforce control/run/fetch reads, expected writes and run writes. Public tests refuse each omitted encounter and preserve lazy loading. Introduce no due API or dormant execution path in this slice.                                                                                | API approval of keptSources                                  |
| C. Perform a due end without blocking input  | Add due declarations/validation/eager discovery with the vertical runtime path: fresh planning, complete scopes, separate due writes, outcomes and clock equality/jumps. Public mounted-deck/World tests prove closed-content discovery, no deadlock, snooze and overtaken writes with a never-settling read. | A, B; due API approval; accepted waiting and field contracts |
| D. Resume due work across mounted lifecycles | Connect the complete feature to held/commit and ownership; file-backed emulated-app restart, push, quit, reinstall and replug walks in §6 prove actual generation boundaries and interruption reports.                                                                                                        | C; PR 365 commitment boundary; accepted interruption limit   |
| E. Teach and release the complete contract   | Executable deck-author on-time/late/start-settlement tests, API reports, TSDoc, package changesets, deck-kit pages and dated instrument entry agree; no run-body guard is claimed covered by the test deck.                                                                                                   | B–D; API, design and teaching acceptance                     |

C is intentionally one vertical change because separating its write policy from
its admission path hides the very interactions #359 must prove. If it is too
large for one PR, first accept a smaller **publicly testable** scope with its
own visible outcome; do not invent temporary internal triggers or expose an
incomplete no-blocking guarantee. Synchronous dispatch removes the gate and
its separate slice. Whole-change observation is part of C, not an unrelated
change to how ordinary reactions run.

## 10. Open questions and limits

Each question has a recommendation; the affected slices wait for acceptance
rather than treating this document as approval.

1. **Wait versus skip.** Recommend non-reserving waits, accepting possible
   starvation and due-write overtaking. This reverses #359's earlier busy-skip
   preference. C–E wait on the policy and API semantics.
2. **Complete membership.** Recommend `keptSources`, mandatory for every kept
   encounter, with lazy non-due members. A due-only `dueSources` list is the
   alternative, not another supported spelling. B–E wait on this API choice.
3. **Planning clock.** Recommend pure repeated `perform(now)` before first
   admission; freeze the chosen piece only after it begins. It restores direct
   deck-author late tests and avoids a new run-context member. C and E wait on
   this contract and its later-stage timing limit.
4. **Complete-change scopes.** Recommend merging overlapping external scopes
   per source through run/continuation settlement, including cross-source due
   writers. It trades liveness for net correctness; reject due-to-due write
   conflicts rather than making cycles. C–E wait on these boundaries. If an
   author-visible transaction is preferred, design and approve that separately.
5. **Interruption policy.** Recommend synchronous dispatch, asynchronous saving,
   no stop take-back, and explicit completion-unknown reports. An interrupted
   dispatched end may remain consumed after a routine push/quit. Taking back
   due expectations to retry unknown work is rejected here for the field and
   duplicate-effect costs in §1. C–E require acceptance of this limit; it is not
   solved by removing the save gate alone. If stronger recovery is required,
   the design must change before execution is built.
6. **Composition boundaries.** Retain #347, including equal-later-field
   restoration and its exclusive-group remedy. Retain ordinary reaction
   supersession even when a due change caused it; teach guarded feedback on
   late restart. Use PR 365's commitment boundary. C–E require agreement on
   these documented boundaries; no causal no-undo guarantee is proposed.

Limits that remain under those choices:

- No exactly-once external completion. A crash, interrupted persistence or
  forced disposal can replay a dispatched end; a saved consumed record plus an
  interrupted external call can instead lose completion, including on routine
  push/quit. No interruption report proves the world changed. Idempotent ends
  reduce replay cost but do not make lost completion acceptable for every deck.
- No ordinary action or reaction behaviour is changed to enforce due policy.
  A reaction can supersede a press, and field take-back can restore an equal
  later write. These are explicit limits to the direct-admission guarantee.
- No durable run queue, retry cadence, fairness or timer history. One source
  exposes one current moment. A newly derived already-past recurrence is
  skipped, not deferred to a later beat. A never-ending external writer can
  postpone its source forever. In-flight external code may ignore abort.
- Attempt history lasts for the mount and can grow with an unbounded series.
  Replacing it with a high-water mark would silently discard legitimate earlier
  replacements; that needs a new ordering constraint. Pure callback counts are
  not attempt counts.
- Whole-change comparison cannot reverse an effect already sent. Initial pure
  late guards are testable on the test deck; timing inside a run or after
  additional staged waits needs its own helper tests. A held source never loaded
  successfully cannot supply an invented obligation time.
- The work is a proposal grounded in fixed source and supplied counterexamples.
  No product implementation, regression execution, live installation, hardware
  use or external-service validation is claimed. Acceptance of this note does
  not approve its future public API.
