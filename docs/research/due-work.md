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
at a fresh admission check; first admission or a terminal planning outcome
consumes the attempt, while waiting does not.
Use `now` to select what is still right to do late. Dispatch an admitted action
in the same synchronous turn as applying its expected changes, without waiting
for their saves. On restart, perform what the loaded data still owes, late and
logged. `DeckSpec.dueSources` lists the kept sources with due work to load at
mount, including closed content and sources no control reads. Other kept sources
retain ordinary lazy discovery.

## Evidence

The code references are frozen: **base** is
`d4fa280049ac4e2283a3d2af339740e1cb51bb33`, and **attempt** is
`1e7e1abbb05b156b66c3cd28c1ee825108624ea4`. A `path:line` names that
revision, not a future implementation. Two contracts govern composition:
**#301 / PR 365** supplies detach-first reaction history transfer before commit,
narrow detach, a shared host clock and separate file hand-over; **#347 / PR 363** supplies
field take-back for plain kept data, including the equal-value limit. These
contracts are the governing dependencies below. This note states the contracts
that PR 363 and PR 365 adopt; it does not assert that a particular published
head already implements them. Implementation evidence must name the revision
that delivers each contract.

| Evidence                                                                                                          | What it establishes                                                                                                                                                                                                                                                                                                               |
| ----------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Base `packages/core/src/source.ts:58`, `:285`, `:357`; `packages/core/src/layout.ts:177`                          | Kept definitions are in a `WeakMap`; there is no due API or enumerable deck membership.                                                                                                                                                                                                                                           |
| Base `packages/core/src/runtime.ts:586`, `:604`, `:1564`, `:1600`, `:1645`, `:1655`, `:1862`                      | Presses and run writes share input order and propagate blocked groups and sources. A due request in that walk can block unrelated input transitively.                                                                                                                                                                             |
| Base `packages/core/src/runtime.ts:1679`, `:1691`, `:1711`, `:1726`, `:1951`                                      | Expected writes and world dispatch share a synchronous turn; saves are asynchronous, with a coalesced runtime queue.                                                                                                                                                                                                              |
| PR 363's decided field contract                                                                                   | Kept values are plain data. Changed top-level fields restore while their current values deeply equal the expected values; nested values are indivisible. An equal later write can still be restored. There is no separate whole-value fallback.                                                                                   |
| Base `packages/core/src/runtime.ts:1141`, `:1175`, `:1200`; `packages/stream-deck-app/src/surface.ts:213`, `:240` | `nextDue` drives wakes and considers future times; equal-clock work needs event-end dispatch.                                                                                                                                                                                                                                     |
| Base `packages/core/src/runtime.ts:1757`, `:1951`, `:2398`, `:2228`                                               | Load/save callbacks need containment; drawing does not discover closed content or invisible sources.                                                                                                                                                                                                                              |
| Base `packages/testing/src/index.ts:16`, `:127`, `:428`, `:453`                                                   | The test deck runs no body. `workRun` resolves a recorded body to nothing and performs its declared follow-on. Its recording world is not a deck-author API.                                                                                                                                                                      |
| PR 365's commitment contract                                                                                      | Candidates mount uncommitted. Detach returns reaction items and read times before candidate commit. A matching reader compares only newer candidate readings; changed readers or missing replies start fresh, logged. Due work separately waits for kept reads and predecessor settlement. Accepted work keeps its bounded grace. |
| Base `packages/plugin/src/live/shell.ts:70`, `:845`, `:950`; `packages/plugin/src/live/kept-files.ts:137`, `:159` | Grace is bounded. Predecessor writes are refused from commitment. File hand-over waits for saves already issued to storage, not open runs or every runtime-queued save.                                                                                                                                                           |
| Base `packages/core/src/runtime.ts:1938`, `:1951`; `packages/plugin/src/live/kept-files.ts:140`                   | A save queued in core behind another save can first reach storage after commitment and be refused. This differs from an already-issued file save completing or being cut short.                                                                                                                                                   |
| `findings/02-slot-and-device-discovery.md:36`; [kept sources](kept-sources.md), §3                                | App quit produced key disappearances followed by process termination; no graceful stop was established. App quit is a plugin restart event like a crash.                                                                                                                                                                          |
| Attempt `packages/core/src/runtime.ts:1652`, `:1716`, `:1901`, `:2187`, `:2193`, `:2367`                          | Obsolete data-ready starts, blocked-source propagation, interrupted settlement and false partial-work claims explain the required counterexamples.                                                                                                                                                                                |
| [Owed work](owed-work.md), §§4, 8–9; [reactions](reacting-to-data.md), §§4–5                                      | Due work is a kept obligation at a moment; reactions are ordinary presses on entries. Both share validation and clock/commitment boundaries without sharing input priority.                                                                                                                                                       |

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

| Choice                                                                                             | Benefit and cost                                                                                                                                                                                                                                                                                            | Decision                                                                                                                                                                         |
| -------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Save the consumed obligation, then dispatch                                                        | Makes durable consumption precede the call. A push can detach after the save and before the call, losing an end with no call at all. It also makes a failed save a prerequisite for an external action.                                                                                                     | Rejected.                                                                                                                                                                        |
| Save first; restore due expectations on stop/detach and drain that restoration before file release | Can recover undispatched and interrupted work when restoration makes it owed. Must distinguish begun effects, support partial field restoration, and extend teardown to drain runtime-coalesced saves before file release. Equal later writes can be undone; already-completed external effects can repeat. | Rejected for this proposal. It changes stop semantics to retry uncertain work and cannot persist new predecessor restorations after commitment under the decided ownership rule. |
| Dispatch synchronously with expected changes, save asynchronously, keep ordinary stop semantics    | Removes the scheduled save-to-dispatch cancellation window and its wait state. An interrupted dispatched action can still leave its consumed marker kept even if the external effect did not finish.                                                                                                        | Recommended. Report that uncertainty explicitly; do not promise completion or automatic retry across push/quit.                                                                  |

### When the files change hands

Commitment acknowledges the replacement and moves input/output authority. File
access is a separate step. At base, release starts at commitment
(`packages/plugin/src/live/shell.ts:845-851`), the successor holds after release
(`:955-957`), and retirement runs alongside it (`:967-970`). Storage refuses
writes after release (`packages/plugin/src/live/kept-files.ts:140`). Core can
still have a later save queued (`packages/core/src/runtime.ts:1951`). Thus
finishing the storage operations already issued does not finish every accepted
change in the predecessor.

| File access policy                                                                             | What it preserves or loses                                                                                                                                                                                                                                                                                                                                                                                                                  | Author and user experience                                                                                                                                                                                                                                                                |
| ---------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Release at commitment, then wait for already-issued saves                                      | Current policy in this proposal. A queued snooze, a failure's take-back, a post-success acknowledgement, or a core-queued save can be refused. The successor needs a separate settlement latch because loading can finish while predecessor work remains open.                                                                                                                                                                              | Kept controls usually leave loading after the outstanding storage operations finish. Successor ordinary input can proceed then; due work can still wait for predecessor settlement. Authors must allow refused persistence and late replay or lost undo.                                  |
| Keep the predecessor's file access until its accepted work settles or is aborted at retirement | Recommended change, pending a kept-sources decision. Within the existing grace, ordinary accepted snoozes and take-backs can be saved; an E save queued in core can reach storage. Post-success acknowledgement also needs the due-write refinement below. Drain covering core saves as well as issued storage operations before releasing, within existing bounds. If all needed saves succeed, this closes those four persistence losses. | Commitment still acknowledges the push and gives the successor input/output. Its kept controls stay loading and kept-dependent presses stay expected through retirement and the bounded save drain. Available non-kept reactions/input continue. No author-supplied delay or new timeout. |

Retirement-time hand-over makes the successor's kept read imply that predecessor
accepted work has reached its retirement boundary. Under that option a separate
due settlement receipt/latch adds no readiness information and should be removed,
including its wait diagnostic. Retirement must mean settled or aborted work and
the bounded ownership hand-over, not proof that an external effect obeyed abort.
No build can write after the successor takes the files.

Moving release alone does **not** preserve every acknowledgement: the current
narrow-detach rule rejects new due-origin writes before application, even when
storage would still accept them. To close the post-success loss as well, allow
an already-dispatched body's own completion write during grace, while still
refusing parked requests and new follow-ons. That changes the due-write boundary
and needs a separate decision. Without it, later release closes the snooze,
take-back and queued-save cases, but the acknowledgement can still be refused.

Neither option recovers an aborted external call, an omitted required follow-on,
a failed save, a save cut short by the existing bound, or an abrupt quit. Later
release also does not prove that a reaction point already reflects saved data;
§5 describes that separate problem. Kept sources §3 describes roughly one
second of grace and a two-second release bound for a blocked worker; base
`shell.ts:845-850` separately describes the failed-worker retirement/join path.
Those are existing distinct bounds, not additive new grace periods. Tests must
exercise the actual path, with no deadline restart.

The current rules below retain release at commitment, refused new predecessor
writes and the due settlement latch. The retirement-time alternative and the
completion-write refinement remain open in §10; neither is silently adopted.

Synchronous dispatch prevents a consuming expected write from being deliberately
parked ahead of a world call. Persistence and external completion are still not
atomic. The author chooses when the obligation is consumed:

| Authoring shape                                                  | What restart can infer                                                                                                                                                          | Appropriate use                                                                              |
| ---------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------- |
| Consume in `expect` before the call                              | A durable consumed marker suppresses another mount's call, even if the open call later fails after commitment and its take-back cannot be saved.                                | Optional feedback such as a chime, when avoiding a repeat matters more than a missed effect. |
| Mark ended with the run's own `write` **after** external success | An absent acknowledgement still owes the end. Failure or an unsaved/refused acknowledgement leaves a later mount free to repeat it. Attempt memory prevents same-mount looping. | Required idempotent undo, such as turning Do Not Disturb off. Recommended for that example.  |
| World owns the timed end                                         | The world can finish even while the plugin is absent.                                                                                                                           | Prefer this where the world supplies the capability.                                         |

Mark-after-success uses existing run writes, not a durable execution journal or
a stop-time take-back. It trades a possible repeated successful end for fewer
lost ends. A push can refuse the acknowledgement even after success; a crash
between success and its save can do the same. Concurrent old/new executions are
possible across hand-over. It is a retryable record, not a promise that mounts,
I/O and external calls will eventually succeed. An unstarted `whenWorked`
acknowledgement is also dropped on detach, so placing the write in the run body
after success permits it to be attempted during the grace; ownership still
refuses a new predecessor write from commitment.

The interruption limit in §5 is consequently conditional on the chosen data
shape. No stop-time restoration policy is needed merely to support the
mark-after-success form. Its implementation starts once due-origin writes are
available in C2; C1's explicit write refusal is documented in §9.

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
| Predecessor settlement            | Host receipt after replaced accepted work settles or reaches its existing abort boundary                                                                             | Replacement due eligibility only; no reservation and no ordinary input dependency                                                               |
| Continuation / later initial part | Its predecessor's required outcome, then group/data/source readiness                                                                                                 | Pending effects of this piece only; no place ahead of input                                                                                     |
| Due run's read                    | Its ordinary shared source load                                                                                                                                      | Its run's waiter; abort releases this waiter without waiting for the shared read                                                                |
| Due run's write                   | Load or earlier ordinary precedence; an unfinished ordinary change of that source                                                                                    | Separate cancellable request invisible to ordinary input ordering                                                                               |

Only an admitted action owns a run and its usual expected changes. Before a
piece starts, an external open execution or waiting press in a required
exclusive group prevents admission. Once admitted, `exclusive` has its ordinary
meaning: a later same-group action supersedes an earlier action of that set.
An unsettled aborted execution from another operation still delays a new due
piece; it cannot delay a press's supersession. Non-exclusive groups impose no
group wait. Use separate groups for overlap or `whenWorked` for sequencing.

A due waiting write is absent from ordinary `heldWrites`, `contested`,
`mustHold`, `blockedGroups` and `blockedKept`. It observes ordinary precedence
without becoming precedence. A newer ordinary write to its source can overtake
it: reject the due request, cancel its remaining piece and log the reason,
rather than later overwriting newer input. Ready due requests keep call order
within a piece; across pieces use scheduled moment then due-list order.

This changes the **due-origin** `RunContext.write` ordering contract and needs
API approval. Ordinary runs retain their input-order contract. Serial physical
saves remain serial: an ordinary write can await storage I/O already in flight,
including I/O initiated by due work. The guarantee concerns admission and input
ordering, not preemption of filesystem operations.

## 3. Proposed operational rules

1. **Due-source discovery.** `DeckSpec.dueSources` lists every kept source in
   this deck whose definition has `due`. Load every entry at mount, regardless
   of readers. Refuse duplicate objects/names, non-kept entries, and kept entries
   without `due` before starting those loads. A source with `due` encountered
   unlisted is refused on a control/run/fetch/reaction read, expected change,
   run write or test serving, before that operation changes data. Sources
   without `due` keep today's discovery and require no list. An entirely
   unimported source cannot be detected. A missing due member may first be
   discovered during use: conditional reads and closed content need explicit
   authoring coverage, not a claim that mount validates every possible path.
2. **Validate without effects.** `due(data)` and `perform(now)` are pure.
   Validate an object, a valid finite `Date` and a function, preserving its
   receiver. An invalid/throwing `due` logs once per unchanged data version and
   reason, and may heal on later data. Calling `due`, or a planning attempt
   that waits, does not save, supersede, claim action names permanently or mark
   an attempt. Terminal invalid effects or a throwing `perform` do count under
   rule 6; a valid empty result has the explicit outcome below.
3. **One clock.** Future moments enter `nextDue`. Equal or past moments become
   ready after the current event, without another clock move. A clock jump
   considers due work at its endpoint, not intermediate walked times. Backward
   or repeated advances do not repeat an admitted piece. A source read settling
   after its moment makes it ready late, whether it was future at mount or
   already past; there is no first-read-time cutoff. Unreadable data yields only
   the ordinary source failure until an obligation becomes knowable.
4. **Fresh admission.** After startable ordinary input/writes and ordinary
   reactions have run, reconcile complete external changes (§4). This includes
   explicit results deferred to `commit()`: perform them or admit them to the
   ordinary queue first, so their source changes or pending operations precede
   the first due check. If committed, not detached, with ready kept data and
   the predecessor-settlement permit in §5, call `perform(currentBeat)` and plan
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
   before its first effect is committed, or on terminal invalid effects or a
   throwing `perform`. A valid `undefined` or empty list is a deliberate no-op:
   consume the attempt and emit the selected-no-effects line in §5, including
   when late. The record is unchanged, so another restart can select nothing
   and log the same line once again. Never mark it merely
   because its clock was reached or its group/data was unavailable. A stale
   cancellation before the first part admits leaves it eligible if restored.
   Admission, failure, refusal, supersession or a no-op result suppress another
   attempt for that moment in this mount. Restoring an already-attempted moment
   explicitly logs suppression once for that reappearance. A failed action's
   own take-back is explained by its failure line instead of a duplicate
   suppression line.
7. **Each part once.** Validate the initial set before any part runs. A
   temporarily blocked initial set runs nothing, including its messages/page
   changes. Once it begins, do not rerun `perform` or replay its prefix. A later
   action of the same exclusive group supersedes the earlier action exactly
   as on a press; it does not wait on its sibling. This intentional in-set
   supersession drops the earlier action's continuations, with a named line,
   but does not cancel the later action or the rest of the set. Resolved
   effects precede declared `whenWorked` follow-ons. Every continuation checks
   authority and readiness afresh. External supersession, failure, refusal,
   stale cancellation or an overtaken write cancels remaining work visibly.
8. **Own progression only.** One piece is active per source. Its **own changes
   to its owning source** do not invalidate it; derive its own next moment only
   after all its runs settle. If that next moment is already reached, log it as
   not performed and consume that skipped recurrence for this mount. Do not
   defer it to another beat or replay elapsed history. An ordinary operation
   can still introduce a distinct unattempted earlier moment. Changes by other
   operations, including another due piece, follow §4 and can cancel an open
   piece. There is no exemption for an external snooze. A skipped past
   recurrence stays in the record; a restart treats it as an initial past
   obligation and can attempt it once. This asymmetry is intentional: memory
   prevents replay in one mount, while a new mount derives what it actually
   finds. It is not a recurring scheduler that remains live without new input.
   Derive the next moment from the run's `now`, not from the old scheduled
   moment; a body lasting longer than its period can still produce a past
   next moment and hit this bound.
9. **Failure and restart.** Apply the fields contract in §5 to failed or
   superseded runs; do not infer restoration from source write counts. A run's
   own write may already have ended its take-back. There is no same-mount retry.
   Restart discards attempt memory and derives only from current kept data:
   retry is possible only if that data still describes an obligation. After
   successful actions settle, an unchanged obligation logs still-due and stays
   suppressed in this mount. Choose expectation-time consumption or
   post-success acknowledgement according to §1; required undo should normally
   use the latter. A still-due failure gets its failure outcome and one
   still-due diagnostic after settlement, with no same-mount retry.
10. **Detach and final stop differ.** On the reply path, the predecessor
    processes detach before candidate commitment: disable its due admission
    and reactions, cancel never-begun pieces and drop pending due writes.
    Merely requesting detach does not disable a blocked worker. Missing-reply
    fallback needs the host retirement boundary described in §5. Do not abort already-
    dispatched due runs merely for detachment.
    They settle within the existing grace; no new due continuation starts.
    Successor due admission waits for those accepted operations to settle or
    reach their existing retirement abort boundary, as well as for its kept
    reads. Reactions and ordinary input do not wait on this due-only permit.
    Already accepted ordinary presses, including queued serial input, retain
    #301's right to settle and its logged result handling. New predecessor kept
    writes are refused from commitment. At the grace deadline, abort remaining
    executions and log interruption then, not at commitment. An explicit final
    stop immediately cancels/aborts and logs what is still open; later callbacks
    only clean up. App quit is unannounced termination, with no promised grace
    or final log. Replug is none of these and retains attempt history.

Pure reevaluation may call `perform` repeatedly before a piece begins. It
cannot repeat an admitted action. A net-unchanged press preserves its piece and
wait deduplication; once begun, the selected set does not change under its feet.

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

Use a conservative conflict rule between admitted due operations: a new write
that would wait on another due operation's unfinished scope is rejected and
cancels its piece, even if those particular operations could not form a cycle.
For example, focus's unfinished change of lightsTimer can cause the lights
piece's own write to be rejected even when focus needs nothing from lights.
This is deliberate over-rejection to avoid a dependency graph and cycle
inference; log the exact conflict. Pending descriptions hold no operation and
can wait safely. Ordinary operations always retain precedence and can settle
without waiting for a due request. This is a necessary extension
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
absence restores as absence. All written values are plain kept data; no
whole-value fallback or source-write-count rule is added. The run's own write
ends its take-back of that source. These rules apply to due runs just as to
other runs. Taking back a subset does not mean the whole expected change was
taken back, and a later source write does not prove that none was.

An equal later write is the documented limit: D sets `ended: true`; an unrelated
press also sets `ended: true`; D fails; D can restore `ended: false`. This can
undo that later field value. The direct no-supersession rule does not strengthen
field ownership. Put D and that press in the same exclusive group: the press
supersedes D and takes back its eligible fields **before** applying its own
change, so D's later rejection cannot take it back again. Do not change #347's
policy or add per-field versions in this feature.

Failure logs report all/some/none of the source's changed fields actually
restored **in memory**, or no expected change. An own write ending take-back
is one possible reason for none. Memory restoration is not evidence that its
save succeeded. After commitment, the predecessor's restoration cannot be kept;
its due failure line says so, alongside the ordinary storage failure. Do not
infer persistence from a field disposition or promise a retry. Observe the
current record on the next mount, not a detached predecessor's memory.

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

`[chime(), end()]` in one exclusive group means end supersedes chime on
all origins. An admitted due set follows that meaning too, with named reports
for its intentionally superseded parts. Use `chime().whenWorked(end())` for a
sequence, or separate groups for overlap. External group contention still makes
the due piece wait before admission; no due set can supersede an ordinary run.
[Reacting to data](reacting-to-data.md#5-due-work-and-reactions-two-concepts)
distinguishes shared validation from that external admission priority.

### Commitment, detach and file ownership

Use PR 365's `{ committed: false }` and `MountedDeck.commit()` contract.
`committed` defaults to `true`. The predecessor first detaches, stopping new
reactions, due admissions and follow-ons while accepted work can settle. It
returns its last reaction items and their reading times; only then does the
candidate commit against those starting points. Matching requires the same
name and reading contract. Only the candidate's genuinely later observations
can count, on the single host clock described in
[reactions' push walk](reacting-to-data.md#replug-restart-push).
Changed or renamed readers start fresh, with a named log. A failed predecessor
or missing reply at the existing grace bound also commits fresh, logged; a late
reply cannot modify an already committed or replaced candidate.

A requested detach is not yet a processed detach. If synchronous user code
blocks the worker across T, an already-ready clock callback can run before the
detach message when it unblocks; the predecessor may still admit that moment.
The candidate remains uncommitted while waiting. A normal reply certifies that
detach was processed. A timeout cannot certify it: the host must revoke the old
worker's authority through retirement/termination before enabling candidate
reactions. If termination cannot be confirmed, the existing bounded retirement
path must fence that worker from the candidate's inputs, output and files. Core
and host evidence must show no pair enabled to react; fallback alone is no fence.

A successful hand-over enables the candidate only after the predecessor has
stopped entering reactions. It may bridge an interval with neither enabled;
transferred observations, not simultaneous reacting or aligned polls, preserve
the entry. Detach/reply waiting and accepted-work settlement use the existing
retirement deadline; receiving the reply or committing does not restart it.
Kept-file hand-over is later and separate. Due admission still needs ready kept
reads and a predecessor-settlement permit. Fresh fallback after a missing reply
is not evidence that the old executions or saves have settled. A candidate
refused before replacement starts never commits or performs due work.

The host keeps a due-only readiness latch closed for a replacement until every
replaced generation's accepted work is accounted for. It opens when those runs
and already accepted queues have settled, or their existing retirement deadline
has caused the remaining work to be aborted and reported. When the worker cannot
process detach or answer, use host-owned termination or the existing bounded
termination-join outcome, not a fabricated worker settlement report. Reaching
that bound is reported as unconfirmed cleanup, not successful settlement. A fresh
ordered report must include accepted serial input, not just an earlier zero
count of open runs.
It is ordered after the last input routed to the predecessor before candidate
commitment, including input accepted while the detach reply was pending. The
reaction-history reply alone is not a settlement receipt. The latch neither
delays reactions nor blocks a successor press, read or write.
It does not reserve a group or source. The wait uses the existing grace and
retirement bounds, with no deadline restart or new timeout. Unresponsive external
code can still ignore abort; the permit is a runtime retirement boundary, not
proof that an external effect ceased.

A coarse gate over all replaced accepted work avoids requiring stable exclusive-
group identities across builds. The host passes a generation-scoped settlement
receipt to core's internal runtime control; standalone mounts start ready. This
is a due admission prerequisite, not another commitment signal or an authored
deck option. A replacement starts with the latch closed. Late receipts for a
superseded candidate cannot reopen it. The plugin serializes activations: base
`shell.ts:1046` chains scans, and `:967-970` awaits retirement and hand-over before
another activation. A second push therefore cannot commit before the preceding
activation's hand-over. Keep that host ordering; no inherited barrier chain is
needed. Delivery of the permit is a host
event: first synchronise the deck clock and drain ordinary effects, then recheck
due work. It does not dispatch using the old moment as now. A detached mount
cannot regain eligibility through commit, a load callback or a late receipt.

Core does not infer file ownership from `committed`. In the plugin, the kept
store normally resolves a read only after `hold` makes the files ready (base
`packages/plugin/src/live/kept-files.ts:132`). There is an important exception:
`release` also releases pending reads for a store that never received the files
(`:159-162`). A successful read alone therefore cannot authorise due work. Every
read-ready callback checks committed, not detached, and the settlement latch
before admitting. A lower-level host-control test can release and detach a
never-held candidate while its reads complete: it must neither plan nor dispatch.
This tests a runtime guard, not a rapid-push sequence through the serialized
plugin. Any future host that overlaps activations would need its own proof that
all replaced work is fenced; this proposal does not add that host behaviour.

At `commit()`, install #301's transferred reaction points, or its logged fresh
baselines on a mismatch/fallback. Reconcile eligible candidate observations and
process deferred explicit results in their accepted order under the ordinary
event rules. No cached reading is retimestamped as a commit-time observation.
Effects that need loading enter the ordinary queue and retain ordinary precedence.
Only after that drain and reaction processing may the first due check run; it
also checks the settlement latch. A transferred reaction entry or an explicit
result that changes a due source must precede admission from the initial record.

The predecessor stops **new** due admissions and follow-ons when it detaches,
before the candidate commits on the reply path. The disablement takes effect
when the predecessor processes detach, not when the host requests it. A
never-begun piece logs `this build detached before it began` and writes no
consumed marker. Due requests parked before application are rejected
and logged; a detached due run's new `write` is refused before application too.
An already-applied write/save can settle, but no parked request may wake later
and apply itself. Ordinary accepted presses and queued serial input remain
owned by the predecessor within the existing grace; due cancellation must not
set a global stop flag that silently discards those explicit requests.

Already-dispatched due runs have three outcomes within this authority split:

- **Works in the grace:** finish the run without an interruption line. Do not
  start resolved effects or declared follow-ons; name known unstarted parts as
  not performed because this build detached. Log those parts when settlement
  makes them ready to start. A post-success write attempted inside the body is
  still subject to refused predecessor writes and may make the body reject.
- **Fails in the grace:** report ordinary failure and eligible PR 363 field
  take-back in memory. The take-back's save is refused after commitment, even
  if the successor has not yet received the files. Emit the failure line with
  `all changed fields restored in memory` when that is the observed disposition,
  followed by the separate take-back-not-kept line specified below. The successor
  can load the consumed marker, not that unsaved restoration. A failing body
  whose acknowledgement was never kept instead leaves an unconsumed record.
- **Outlasts the grace:** abort at the deadline and emit the interruption line
  at that time. Do not restore expectations merely to arrange a retry. A world
  effect may have completed despite the missing result; the final record is
  determined by saves, not the abort report.

The file hand-over waits for storage operations already issued before release,
not the predecessor's action bodies. A core save queued behind an earlier save in
flight can first reach storage after commitment and be refused. Distinguish it
from a file save already in flight, which can finish before hand-over or be cut
short by bounded disposal. Either may leave a pre-consumption record and cause
replay; only the already-issued save has permission to finish. No predecessor
write may race a later successor write back onto the files.

**Completion limits after detach:** an expectation-consumed marker that was
persisted before commitment can suppress all recovery in three cases: its open
call fails in the grace; the call is aborted at the retirement deadline; or a
successful prefix has an unstarted required resolved effect or follow-on that
detach prevents from beginning. For example, endFocus may work while its required
restoreLights follow-on is dropped. The successful prefix does not establish
that the whole undo completed. The successor loads the consumed marker and
cannot reconstruct that missing step.

Keep the no-new-continuations rule at detach. Allowing selected continuations
to start would change #301's authority boundary while still leaving their new
kept writes refused. Instead, include omitted required steps in this explicit
loss limit. For the example the exact diagnostic is:

```text
focus: what was due at 2026-11-12T18:30:00.000Z: restoreLights was not performed: this build detached before the continuation began
```

Do not consume a multi-step required undo before its first step and assume
whenWorked makes the rest durable. Put the steps in one run and acknowledge only
after all succeed; give each step its own due obligation; or persist independent
post-success step markers while keeping every unfinished step owed. A marker for
a completed prefix must not clear the remaining obligation. Optional feedback
can remain a declared follow-on and accept its logged omission.

A mark-after-success end leaves an unended record when its call fails or its
acknowledgement is refused, allowing a late successor attempt after the settlement
barrier. A successful old effect may then repeat. Waiting for retirement prevents
new due admission during the predecessor's grace; it cannot recover an unsaved
acknowledgement or prove external completion.

**Accepted input whose persistence is refused:** narrow detach still runs an
already accepted snooze, including queued serial input, but refuses its new kept
save from commitment. If the old runtime moves endsAt to 18:40 only in memory,
the successor can still load the persisted 18:30 obligation. It waits for the
accepted snooze to settle, then can perform that older end late. The signal is
`focus: could not be kept: another build of the deck holds its kept data now`
in the predecessor plus the successor's began-late line. This is not direct
supersession of the old run, but it can counteract the user's unpersisted intent.
Preserving that intent across replacement would require a different accepted-
input or persistence hand-over contract; the settlement latch alone does not do
it. The same limit applies to a snooze save queued in core before commitment
but first issued to storage afterwards.

### Reaction history can be ahead of kept storage

A last reaction item describes the predecessor's view, including expected
changes. It is not a storage receipt. Suppose `focus` owes U, the end applies E
in memory at T and its reaction enters `idle`. If E is queued behind a save or
an issued save is cut short, the files can still hold U. The matching successor
then loads `focusing` after the transferred `idle` reading. Under the current
strictly-later-reading rule it enters `focusing`, although no new focus began.
Its late replay of the due end changes the item to `idle` again: two idle
entries across the push for one intended end. The settlement latch prevents
overlapping due calls, but does not prevent either reaction entry.

This is an **open hand-over defect**, not an accepted one-entry guarantee.
The queued-save and cut-short-save walks below pin the counterexample.
[Reactions' kept-data hand-over](reacting-to-data.md#kept-data-and-unsaved-starting-points)
states the same limit and alternatives. C1's composed reaction/kept-data hand-over
must wait for that contract; it cannot claim that timestamp comparison alone
prevents repeated entries. No diagnostic in the present contract identifies an
unsaved starting point; ordinary storage warnings describe persistence only.

Waiting for all covering saves before trusting a point would close the
successful-save cases. Releasing at retirement can make those saves possible,
but a failed or cut-short save still needs a defined fallback. Sending only a
saved item, or starting fresh from U, suppresses the initial false `focusing`
entry. It does **not** suppress `idle` when due work later replays: the first
idle entry already happened in the predecessor. Treating this as a fresh start
must explicitly give up that continuity guarantee, with a named reason.

For continuity even after rollback, a possible additional rule is to carry the
last item/time unchanged together with the kept revision it read. The ownership
receipt would identify the saved revision loaded by the successor. A load from
an older revision would not replace or enter from the carried point, and later
reads derived from that same rolled-back value would remain ineligible. A real
successor write would advance the source; replaying E would then equal the
carried `idle` and enter nothing. For several kept dependencies, eligibility
would require each to catch up or change; that can postpone unrelated clock or
fetched-data entries while a dependency remains behind. Failed/missing revision
evidence would need a logged fresh fallback, with the same loss of continuity.
This adds persistence provenance to the comparison rule and needs acceptance;
it is not supplied by the current time-only contract or by ordinary save errors.
It would also need tests for a real new focus and for multiple dependencies,
so it cannot silently suppress legitimate later entries.

Until a prevention rule is accepted, the walk records the current extra entries
rather than claiming them absent. Required end feedback can stay with the due
run, using its own idempotence/lateness policy, rather than relying on reaction
continuity through a refused save.

### Due obligations do not transfer reading history

The reaction snapshot is needed because independently polled builds can observe
entries in different orders. Due work has a different source of authority: the
kept record loaded after file hand-over. Its callback is derived from that data,
not from the transition between two remembered readings. The successor already
waits for predecessor settlement before admitting. It needs the detach receipt
and retirement permit, but no map of old due moments, read times or attempts.

Seeing or planning a moment does not mean it was performed. Even an actual
attempt need not mean its ending succeeded or was kept. Copying that moment into
the successor's suppression memory could lose required work: a mark-after-success
end can fail, or its acknowledgement can be refused, leaving the same moment owed
on disk. The successor must be allowed to attempt it after the settlement gate.
Conversely, a saved consumed record owes nothing even if the predecessor once
read that moment. A timestamped old description cannot replace either result.

Thus attempt history remains mount-local. Reusing a source name and unchanged
`due` does not suppress an obligation that its loaded data still describes.
Changing `due` under the same kept-source name applies the candidate's callback
to the loaded record and its existing shape rules; it does not trigger a
reaction-style fresh baseline that discards the end. Renaming a kept source has
the existing file-identity consequence, not a moment-history match. Persisted
consumption or post-success acknowledgement remains the only cross-build
completion evidence this design uses, with the failure/replay limits above.

Both builds use the host's clock for read times, clock advancement and actual
admission. Due work uses that shared time for `at` and lateness, not to decide
which build's remembered description is newer. This transfers no extra due
history and promises no exactly-once external completion.

### App quit is unannounced termination

The observation at `findings/02-slot-and-device-discovery.md:36` is key
`willDisappear` events followed by the process being killed. It establishes no
callback that can complete a stop, no run grace and no completed-save guarantee.
Treat app quit like a crash: no promised interruption line or follow-on cleanup.
A relaunch loads whichever record reached disk. The emulated app's
`restartPlugin` and a test-induced abrupt process exit test recovery from that
record, not whether a real app quit is graceful.

The observation that could refine this assumption is to quit the app once with
a due piece waiting and once with a dispatched end open, then inspect both the
plugin log and the kept file. It would establish whether a final callback/log
and pending save actually complete. No slice is gated on that observation, and
this design performs no hardware experiment.

### Log contract

Use source names, scheduled ISO UTC moments and action names, without data
values. `part` is an action name, `a message`, or `showing <page>`. On-time
successful dispatch is silent; failure and authority loss are separate outcomes.

```text
<source>: what was due at <at> is waiting: <reason>
<source>: what was due at <at>: <part> is waiting: <reason>
<source>: what was due at <at>: <action> began late, at <now>
<source>: what was due at <at> was not performed: <reason>
<source>: what was due at <at>: <part> was not performed: <reason>
<source>: what was due at <at>: <action> was superseded by <later action> in the same set
<source>: what was due at <at>: <action> failed: <why>; take-back of <name>: <disposition>
<source>: what was due at <at>: take-back of <name> was not kept: <why>
<source>: what was due at <at>: <action> was interrupted after dispatch at the grace deadline; completion is unknown
<source>: what was due at <at> selected no effects; not repeated in this mount
<source>: what was due at <at> is still due after its actions settled; not repeated in this mount
<source>: what is due could not be worked out: <why>
<source>: due work reporting failed: <why>
```

- Wait reasons: `its exclusive group is busy`, `a press of its exclusive group
is waiting`, `the kept data of <name> is loading`, `an earlier ordinary change
of <name> is pending`, `an external change of <name> has not settled`,
  `this build does not yet own its kept data`, or `a replaced build still has
accepted work settling`. Emit once per piece/reason;
  continuation waits have their own deduplication. Before a source loads no
  moment is knowable: do not fabricate a source/moment line for the ownership
  wait. Pure re-planning is not a new wait.
- Before the first part begins, whole-piece reasons include `a complete
external change moved or removed its moment`, `its effects were refused:
<why>`, `perform failed: <why>`, `<name> could not be read: <why>`,
  `this build detached before it began`, `the deck stopped before it began`,
  `this moment was already attempted in this mount`, and
  `the next recurring moment is not in the future`.
- After a part begins, name external supersession, stale cancellation,
  overtaking, cross-piece conflict or detach. Each known pending part gets
  `this build detached before the continuation began`, or `the remaining work
was cancelled after <part>'s <failure|refusal|supersession|stale change|overtaken
write|cross-piece conflict|stop>`. On detach, known unstarted initial parts are
  logged then; resolved effects and declared follow-ons get their drop line
  when the open run settles. Do not execute a body to invent parts for a log.
- Intentional in-set exclusive supersession gets the superseded line and drops
  that run's continuations. It does not fail the successor or cancel its set.
  A later rejection from its abort does not create a second failure.
- Failure retains ordinary `<action> failed: <why>` and reports each expected
  kept source's observed disposition: `all changed fields restored`, `some
changed fields restored`, `no changed fields restored`, or `take-back ended
by this run's own write`. Use `no expected change` for the obligation's source
  when applicable. Every restoration statement explicitly says **in memory**.
  The runtime must attribute the covering save's outcome to that due take-back,
  including coalesced saves; a fulfilled `save()` promise does not prove success.
  C1 supplies this internal attribution without changing the public write result.
  If its covering save fails/refuses, also emit the due-qualified not-kept line
  and ordinary `<name>: could not be kept: <why>`. Do not infer persistence or
  promise retry from restored fields.
- Failure after commitment can therefore produce:

  ```text
  endFocus failed: end refused
  focus: what was due at 2026-11-12T18:30:00.000Z: endFocus failed: end refused; take-back of focus: all changed fields restored in memory
  focus: what was due at 2026-11-12T18:30:00.000Z: take-back of focus was not kept: another build of the deck holds its kept data now
  focus: could not be kept: another build of the deck holds its kept data now
  ```

  Keep the last line's ordinary storage deduplication. A source still owed
  after failure also gets one still-due line at piece settlement; that describes
  this mount's memory, not what a successor will read.

- A worked earlier part and a refused later part get separate outcomes, never
  a promise that an earlier open part's change stays. Valid `undefined` or an
  empty effects list emits selected-no-effects once, consumes this mount's
  attempt, and emits neither late-began nor extra still-due. Every restart
  where the unchanged record selects nothing again emits that one line again.
  Use a data-changing action to consume the record durably instead.
- Do not log interruption at commitment for an open run. Success in the grace
  has no interruption line; failure uses failure/restoration diagnostics; only
  a run open at the deadline gets the grace interruption line. Explicit final
  stop before a deadline uses `was interrupted after dispatch because the deck
stopped; completion is unknown`. After final stop, late outcomes only clean
  up; no new due effects/lines. Unannounced termination promises no final line.
- Parked/new due writes refused by detach log `its write of <name> was refused:
this build detached` and reject before application. A core save operation first
  issued after commitment instead gets the storage could-not-be-kept warning;
  it does not mean its action was never dispatched.
- Contain reporting failures on all load/save and action-settlement paths.
  Resolve/reject waiters and settle queues in finally paths. A throwing host
  logger gets one best-effort reporting-failed call to the default error sink;
  a throwing fallback cannot interrupt progress either.

A group released twenty minutes late produces:

```text
focus: what was due at 2026-11-12T18:30:00.000Z is waiting: its exclusive group is busy
focus: what was due at 2026-11-12T18:30:00.000Z: endFocus began late, at 2026-11-12T18:50:00.000Z
```

Fresh `perform(now)` sees 18:50 at admission. Began-late is not a success report.

## 6. How a test shows it

These are prospective assertions, not executed regressions. Use a fixed clock
and deferred reads/world outcomes, never live services. Mounted-core tests cover
promise settlement and contexts; deck-author tests use the public test deck.
Plugin tests use an emulated app, file-backed storage under a temporary home,
and recording calls. Abrupt-termination tests model quit-like recovery without
claiming a real app quit is graceful.

### The deck author's late guard and completion strategy

For the example deck, pure selection keeps required undo first and omits old
feedback. The two feedback actions below use separate non-exclusive groups;
a same-group array would supersede its earlier action, not sequence it.

```ts
// Select optional feedback from the actual first-admission time.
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
// A recorded start remains open until the test supplies its outcome.
await live.key(3, 5).tap();
await live.workRun(startFocus);
await live.advance(25 * 60_000);
expect(live.fired.at(-1)).toEqual({ action: "endFocus" });
await live.workRun(endFocus);
// The on-time selected feedback is now visible in fired.
```

Start the late test with `serving(focus, { endsAt: END, ended: false })` at
`END + 20 minutes`; assert endFocus fires, then `workRun(endFocus)` and assert
no flash/chime fires. A second test leaves startFocus open, advances past END
and sees a wait with no end. Settling the start then admits one late end without
feedback. `serve` can settle a run that expects its source, but `workRun` is the
clear choice when only the outcome should change. Neither tap nor advance
implies completion, and workRun never executes a body or its acknowledgement.

For required undo, the body's authoring shape is:

```ts
// A missing acknowledgement leaves the idempotent end retryable after restart.
async function endFocusRun(_payload, { write }) {
  await turnDndOff();
  await write(focus, (data) => ({ ...data, ended: true }));
}
```

This is a design fragment, not a live call or a new API. Keep the actual run's
existing payload/context types. It has no consuming `expect`. Test that body
through an exported helper with sentinel world/write stand-ins: no write before
success, no acknowledgement on world failure, one write after success. Core
and host tests execute a recording version to prove the runtime-owned write.
A public test deck's workRun cannot prove that body; with no simulated body
write it intentionally leaves the record due and may log still-due. Starting a
new test deck from served `ended: true` proves the acknowledged-record contract,
not that a body produced it. An external serve while an end is open is not a
substitute for an attributed own write and can make the piece stale.

### Case-to-assertion map

| Case / #359 input                | Proving assertion                                                                                                                                                                                                                                                                                                                                                                                                                         |
| -------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| On time, equality and clock jump | No call before 18:30, one at it. Equal-clock data dispatches at event end without another advance. Jump to 18:50 re-plans at the endpoint with one late end and 18:50 context, not an intermediate time. Final stop before event-end dispatch makes no call.                                                                                                                                                                              |
| Deadlock / 3                     | Same-group `[chime(), end()]` dispatches chime then supersedes it with end; no sibling queues a barrier. A later chime write rejects. For sequencing use `chime().whenWorked(end())`: its awaited write settles before end begins. Repeat a due follow-on waiting behind an ordinary press: the press's writes and later input still progress.                                                                                            |
| Held press then lost work / 2    | A press starts while a due continuation waits and may supersede its open predecessor, with named cancellation. A never-begun piece survives a net-unchanged press and starts once it settles; it never holds that press.                                                                                                                                                                                                                  |
| Undone press / 1                 | Open a press with note=1. Due in its group applies no expectation and makes no call until it settles. A waiting ordinary press counts too, even on another read.                                                                                                                                                                                                                                                                          |
| Held write / 4                   | While ordinary input waits on slow, park a due write of note. A press of its group starts, aborts it and rejects the request without releasing slow. Repeat with slow never resolving.                                                                                                                                                                                                                                                    |
| Transitive source block / 5      | Due does not start ahead of its group's waiting press. Also start due first, then create a waiting press and due write: an unrelated press and ordinary run's write of note apply, overtake and reject that request. It creates no ordinary barrier.                                                                                                                                                                                      |
| Obsolete load callback / 6       | End needs history; snooze changes 18:30 to 18:40 and settles. Resolve history: no old end or expectation, one stale line, future 18:40 end. Repeat with snooze still open and with two different reads.                                                                                                                                                                                                                                   |
| Whole change / 7                 | Admission take-back briefly removes then restores the same moment: no stale cancellation or repeated wait. Repeat with awaited no-moment/same-moment writes and overlapping scopes. Only final net change cancels. Pure planning can repeat; actual admission cannot.                                                                                                                                                                     |
| Restored never-begun moment      | Reach 18:30 behind a busy group, move to 18:35, then restore 18:30 in separate settled presses. One old cancellation; after release, one late end and no attempted suppression. Restore an admitted/refused moment instead: one already-attempted line, no second call.                                                                                                                                                                   |
| Wait crosses time                | Release the group at 18:50; fresh perform(now) omits old feedback. One late line, one end, correct context.                                                                                                                                                                                                                                                                                                                               |
| Failure / 8                      | Fail an end and report actual fields restored in memory plus failed persistence if applicable. No same-mount retry. New mount retries only if its loaded record owes work. Own writes can end take-back. An equal later write can restore under PR 363; same-group supersession control preserves the later press after taking due back first.                                                                                            |
| Discovery / #354 / #361          | dueSources includes hidden-page, dial, strip, closed-content and invisible sources; all load at mount with no content drawing. Future/equal/past records behave. Non-due sources stay lazy without a list. Reject non-due entries and encountered unlisted due sources. Exercise conditional reads, relevant containers and dial/strip paths to catch omissions that may otherwise appear during use.                                     |
| Load spans moment / 9            | Mount 18:29, source answers 18:31 with 18:30 obligation: one late end. Also past before first read, equality and read-error recovery; no silent first-read cutoff.                                                                                                                                                                                                                                                                        |
| Refused continuation / 10        | End works, returned/declared continuation's expect throws: named not-performed and pending-part lines, no call. Invalid initial set performs no message/page effects. An externally busy continuation waits rather than being refused.                                                                                                                                                                                                    |
| False partial work / 11          | A begins, B is refused, A then fails: B's line predicts nothing about A's ownership; A later reports observed field restoration and persistence. Repeat with A already worked and B externally superseded.                                                                                                                                                                                                                                |
| Logger / 12                      | Throw on due wait/read-ready/validation/failure/detach/deadline lines and fallback. Independent reads/writes settle, later sources admit, presses start and no unhandled rejection escapes.                                                                                                                                                                                                                                               |
| Recurrence and scopes            | Own progression derives after settlement. Already-past next recurrence logs skip and never replays on later beats of this mount; restart may admit the same record once. External snooze cancels after its whole scope. Cross-source due removal/restoration is net-compared. Conservative cross-piece rejection is tested even for an acyclic wait and logs the conflict.                                                                |
| Validation and memory            | Null, invalid/non-Date, non-function and throwing due descriptions deduplicate and heal. Preserve `this`. Waiting plans do not consume attempts; terminal planning failures do. Late undefined/empty logs selected-no-effects once, later beats are quiet, each restart from unchanged data logs once again. No repeats after admitted failure take-back, replug or backward advance; distinct earlier unattempted moments stay eligible. |
| Downstream reactions             | Open warmLights; due ends focus; ordinary cool-light reaction may supersede the press. Late restart then end is an entry, so an unconditional ended reaction may chime; the taught clock-guarded alternative does not.                                                                                                                                                                                                                    |

### Lifecycle walk

Let `T = 2026-11-12T18:30:00.000Z`. `U` is the stored record
`{ endsAt: T, ended: false }`; `E` is `{ endsAt: T, ended: true }`.
The authoring consumption point is explicit in each case. Every host test uses
temporary files and recording calls; software restart models no real install.
In every push row, detach and its history reply precede the stated candidate
commit; unless a reply is explicitly delayed, the fake clock need not advance
between those ordered operations. Only fallback commits without a history
reply, with its named fresh-baseline log. File reads and the settlement gate
remain later, independent requirements. Reaction-cadence rows use seconds
within `2026-11-13T11:00:00Z` on the same fake host clock and a 30-second source.

| Event                                | Starting data and clock                                                                      | Event and expected action / line                                                                                                                                                                                                                                          |
| ------------------------------------ | -------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Replug before due                    | U loaded at 18:29; no run                                                                    | Replug same worker, retaining data and attempts. Advance to T: one end, no interruption line.                                                                                                                                                                             |
| Replug while waiting / open          | At T, piece waits on an ordinary group run, or end already dispatched with E in memory       | Preserve wait/run; no repeated wait line. Resolve blocker for one end, or settle existing end with no second call.                                                                                                                                                        |
| Plugin restart                       | Persist U at 18:29; no due admission                                                         | Restart shell through emulated app at 18:31 with same profile/files. After commit, ownership and load: one end, began-late at 18:31 in full ISO form. Persist E; second restart at 18:32 makes no call.                                                                   |
| Reinstall                            | Persist U at 18:29; old runs gone                                                            | Replace bundle fixture, retain profile files and mount at 18:31: one late end. Starting from E instead: none. A renamed profile is a different storage identity.                                                                                                          |
| Push: waiting piece                  | U at T; ordinary run prevents first admission                                                | Detach before commit at T+300 ms: log detached-before-begin and write no due marker. Successor commits against reaction history but waits for kept reads and predecessor settlement before admitting from U.                                                              |
| Push: reaction newer read            | A none at :00; B meeting at :20; detach/reply then commit :22                                | Meeting begins :10. B compares :20 against A's :00 and enters once; A enters zero. B's :50 and 11:01:20 polls add nothing. Due still waits for reads/settlement; no fresh-baseline warning.                                                                               |
| Push: reaction stale read            | B none at :25; A enters meeting :30; detach/reply then commit :32                            | Meeting begins :27. Ignore B's :25 against A's :30. B polls :55 and 11:01:25 with the same meeting: no entry. Total one, in A. Do not retimestamp B's cached item at commit.                                                                                              |
| Push: changed reaction read          | Same name, different source or derivation; B reads :20, commits :22                          | After detach reply, changed reading starts fresh and logs its name/reason. No reaction entry at baseline, even when the observed values equal. Due derives from its own kept record after gates, not the reaction reset.                                                  |
| Push: renamed reaction               | New name, same reader; B reads meeting :20, commits :22                                      | Detach reply has no matching name. Start that reaction fresh with its named log, no baseline entry. Later real changes enter normally. Due source/file identity is unchanged by a reaction rename.                                                                        |
| Push: detach reply missing           | B meeting :20; detach requested :22, reply unavailable                                       | Keep B uncommitted until failure or the existing deadline. Commit fresh with the named warning; ignore late history. Due still waits for retirement and kept reads. Fallback does not claim the old call settled.                                                         |
| Push: blocker at file hand-over      | U at T; same-group ordinary run still open when successor reads finish                       | At ownership there is no successor due call; log its settling-work wait once. Let the old run settle at T+600 ms: permit then admits one late end. Repeat at its retirement abort boundary with the required interruption report.                                         |
| Push: queued snooze loses its save   | U due at T; serial snooze accepted before commitment                                         | Run snooze in predecessor grace: memory moves to 18:40, save refuses. After settlement, successor loads old U and admits the 18:30 end late. Assert could-not-be-kept and began-late; this is the unsaved accepted-input limit.                                           |
| Commit: deferred result before due   | U ready at 18:31; uncommitted run result changes endsAt to 18:40                             | Commit drains the deferred explicit result before the first due check. No 18:30 end starts; 18:40 stays scheduled. Repeat with the result queued on the kept read until file access arrives.                                                                              |
| Control: never-held mount released   | B has pending reads; host detaches/releases it without granting file access                  | Released reads may resolve, but B never plans or dispatches. Late readiness cannot reactivate B. This is a mounted-core/control test; serialized plugin pushes cannot commit C before B's hand-over completes.                                                            |
| Push: worker blocked before detach   | U due at T; synchronous predecessor code blocks across T; detach only requested              | Candidate stays uncommitted. On unblocking, let the T wake precede processed detach: old end may dispatch once. Successor due waits for reads/settlement. With no processed detach, fallback needs host fencing and termination/join evidence, not a worker receipt.      |
| Push: two serialized replacements    | B commits while A is settling; C's push notification arrives                                 | C's activation waits until A retirement and B file hand-over complete. C then detaches B and waits for B's history reply before commitment. No inherited A latch is needed.                                                                                               |
| Push: end works in grace             | Expect-consumed E saved before commitment; end dispatched at T and still open at T+300 ms    | Commit, then let end work at T+600 ms. No interruption line. Known feedback follow-ons get detached-before-continuation lines at settlement and do not start. Successor loads E and makes no call; hand-over need not await this result.                                  |
| Push: required follow-on dropped     | E saved; endFocus open with required restoreLights follow-on                                 | Commit at T+300 ms; endFocus works at T+600 ms. No interruption line. Assert restoreLights's exact detached-before-continuation line and no restoreLights call. Successor loads E and cannot recover that step.                                                           |
| Push: end fails in grace             | Same durable E and open end                                                                  | Commit at T+300 ms, reject at T+600 ms. Eligible fields restore only in predecessor memory. Assert failure plus take-back-not-kept and could-not-be-kept. Successor loads E, not restored U, and makes no call. This is expectation-time consumption's loss limit.        |
| Push: end outlasts grace             | Same durable E and open end                                                                  | Abort at existing deadline, logging grace interruption then rather than at commitment. Successor loads E and makes no call. Later outcomes start no effect/log.                                                                                                           |
| Push: mark after success, fails      | Persisted U; no consuming expect; end dispatched at T                                        | Detach/reply then commit at T+300 ms; old end fails in grace. U remains stored. After kept reads and settlement, successor attempts T once despite the old attempt. No due history is copied; failure logs no expected change.                                            |
| Push: mark after success, succeeds   | U persisted; external call open; no acknowledgement yet                                      | Commit then external success in grace attempts body's ended write. Refuse it before application, log refused write/failure as applicable. Successor loads U and repeats once, possibly repeating a successful undo. An acknowledgement follow-on is dropped, not started. |
| Push: parked due write               | Dispatched due awaits an unapplied request at T                                              | At detach, before commit at T+300 ms, reject/drop the request. It cannot apply when its old blocker clears; new due writes refuse too. Process the old run within the existing grace, with no premature interruption line.                                                |
| Push: file save already issued       | End dispatch at T; E save issued and unresolved; A's reaction entered idle at T              | Commit against idle. Saved E gives B no entry or replay. Bounded disposal leaving U gives B focusing on load and idle on replay. Assert storage/lifecycle warning, A idle once, B focusing once and idle once: the open continuity defect.                                |
| Push: save queued only in core       | Storage save with U in flight; consumed E core-queued; A's reaction entered idle at T        | Commit before E reaches storage; finish U save, refuse E with could-not-be-kept. B loads U, enters focusing, replays the end and enters idle. A idle once, B focusing once and idle once. No unsaved-point log exists in the current rule.                                |
| Proposed retirement hand-over        | Snooze, failed end/take-back and queued E; covering saves succeed within existing bounds     | If accepted, retain A file access through settlement/save drain. B loads 18:40 for snooze, U after take-back, E after queued consumption: no old end, lost recovery or replay respectively. Completion writes need the separate due-write decision.                       |
| Proposed rollback comparison         | Repeat both unsaved-E cases with the additional revision rule accepted                       | If accepted, carry idle/T. Older U load and unchanged beats enter nothing; replay E equals carried idle: A idle once, B zero. A genuine new focus must enter focusing once, then idle on its end. These are targets pending acceptance of provenance.                     |
| Refused push / uncommitted candidate | Predecessor U at 18:29; candidate committed:false                                            | A candidate refused before detach performs nothing. A successful replacement waits for detach/history reply, then commits reactions. Due additionally waits for kept reads and predecessor settlement. Failed-reply fallback starts fresh, logged.                        |
| Accepted serial input at push        | Ordinary press accepted before commitment, queued behind its predecessor; due piece pending  | Detach must not discard this explicit request or its result. In grace it starts/settles or is aborted with #301's log. Predecessor due remains disabled; ordinary refused persistence remains reported.                                                                   |
| Explicit final stop                  | U and never-begun piece, or dispatched end at T                                              | Waiting piece logs stopped-before-begin. Open dispatch gets final-stop interruption and abort. No later due effect/line. This is not evidence of app-quit notification.                                                                                                   |
| App quit: waiting                    | U persisted; at T group prevents admission                                                   | Abrupt loss at T+300 ms requires no final line. Relaunch 18:31: U gives one late end. Live behaviour beyond §5's observation remains unknown.                                                                                                                             |
| App quit: dispatched                 | Durable expect-consumed E, or post-success U not yet acknowledged; call open at T            | Abrupt loss promises no grace/interruption line. Relaunch 18:31: E makes no call despite unknown completion; U permits one late end. For an unsettled acknowledgement save, allow either stored record and assert its corresponding outcome.                              |
| Restart after skipped recurrence     | Tick due T with 15-minute period starts 18:50, wrongly writes nextAt=18:45 from old schedule | Own next moment is past: one recurrence-skip line, no replay on later beats. Restart 18:51 from 18:45 permits one initial late tick. Control derives 19:05 from run's 18:50 now and stays live without restart.                                                           |
| Restart after late no-op             | Optional feedback's U selects undefined at 18:50                                             | One selected-no-effects line, no call/late-began; later beats quiet. Restart from same U at 18:51: one no-effects line again. A durable data-only consume action prevents repeated diagnostics.                                                                           |

Applying expected changes and synchronous world dispatch share one admission
turn. Before admission a detached pending piece changed no due data; a call
that throws synchronously gets failure handling. The push cases independently
assert detach-reply ordering, reaction starting points, execution outcome,
memory restoration, the file loaded and the predecessor-settlement permit.
Repeat the changed-reader row with the same source but a changed projection,
and the same name but another source. Use fake clock ticks for the full
30-second cadence; inspect both builds after the later polls, not a first match.
Repeat the queued-snooze case with a save queued in core before commitment,
not just a queued press starting afterwards. Repeat
the dropped-required-follow-on case with restoreLights returned by the run,
rather than declared with whenWorked; both must have the same named omission.
Quit-like process loss supplies no invented grace or guaranteed final diagnostic.

## 7. How deck-kit teaches it

The model teaches a kept obligation and one clock. A timer's start writes the
moment and finishes; an after belongs to a live run. List **due sources only**
in dueSources, including invisible and closed-content sources. Adding due to
an existing source requires adding that source to the list in the same change.
Test the intended restart behaviour and exercise conditional container/dial/strip
paths; a missing member can first surface as a refused operation during use.
Decks using only ordinary kept data need no list change.

The curator teaches both consumption points: expect-time consumption for
repeat-sensitive optional feedback; post-success own writes for required
idempotent undo. Mark-after-success needs no new acknowledgement API. Teach its
possible duplicate after success/refused persistence, and test its body helper
with sentinel stand-ins. An admitted piece's attempt memory prevents repeated
work while its record still owes the end in this mount. Do not claim workRun
executes that body or simulates its attributed own write.

Build-a-key teaches tap/start, explicit workRun(startFocus), advance and end;
restart past the moment; an unsettled start that keeps due waiting; and snooze
while another source loads. A late-feedback test chooses declared follow-ons
in perform(now), settles the end, and inspects fired. A valid late undefined
logs one no-effects line per mount and leaves its record unchanged. A data-only
action can deliberately consume optional work instead. For recurrence, derive
the next moment from the run's now rather than the old scheduled time; a body
lasting beyond its period can still trigger the documented past-next bound.
Explain that a skipped recurrence is eligible again on a new mount, not on later
beats in the same mount.

The designer teaches that due-caused reactions retain ordinary supersession and
need their own late-feedback guard. Exclusive has one meaning: a later admitted
same-group action supersedes an earlier one. Separate groups allow overlap;
whenWorked expresses a runtime sequence, not durable completion across a push.
Required multi-step undo belongs in one run with acknowledgement after all steps,
in separate due obligations, or behind independent post-success step markers
that leave the remaining steps owed. A detached successful prefix can lose even
a required follow-on, with its named drop line and no recovery from a consumed
marker. Optional feedback may accept that loss. Ordinary accepted input follows
#301's separate result contract; its failed persistence can still leave an old
obligation in the successor despite the settling wait.
Retain PR 363's equal-later-field limit and exclusive-group remedy. No field
versioning or causal no-undo guarantee is added. Each implementation slice
updates its own TSDoc/examples/teaching and dated instrument entry; there is no
period where public behaviour contradicts teaching deferred to another PR.

## 8. Proposed public API

**Proposed, not accepted.** No alternate spellings or compatibility modes.
These are design signatures, not runnable declarations.

```ts
/** One kept source's obligation at one scheduled moment. */
export interface DueWork {
  /** Due moment, snapped forward unless made exact. */
  readonly at: Date;
  /** Pure plan at the current beat; repeatable before any effect begins. */
  perform(now: Date): Effects;
}

// Addition to KeptSourceSpec<Shape>:
/** Pure obligation from kept data; undefined means none. */
due?(data: DataOf<Shape>): DueWork | undefined;

// Addition to DeckSpec:
/** All this deck's kept sources with due; every entry loads at mount. */
readonly dueSources?: readonly KeptSource<unknown>[];
```

An absent dueSources means no due definitions belong to this deck. Non-due kept
sources require no list and keep current lazy use. Validate entries at mount;
refuse an unlisted due source on any encounter. An unimported or never-encountered
omission is not detectable, so registration/restart teaching is substantive.

| Name / contract                  | Benefit and cost                                                                                                                                                                                                                                                                                             | Decision                                                                      |
| -------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ----------------------------------------------------------------------------- |
| kept: complete membership        | Short, but can mean stored values and makes every ordinary kept deck register sources with no scheduling need.                                                                                                                                                                                               | Rejected.                                                                     |
| keptSources: complete membership | Names source definitions clearly. If a source is already listed, adding due later needs no list edit, reducing one omission risk for closed content. But every kept deck must migrate, and omissions can refuse unrelated ordinary reads/presses only during use. It still cannot find an unimported source. | Rejected: the scheduling benefit does not justify that cost to non-due decks. |
| dueSources: due-only discovery   | Directly names the mount-loading responsibility and leaves non-due decks unchanged. Adding due requires one list edit and a restart test, including closed content.                                                                                                                                          | Recommended.                                                                  |
| due: due-only discovery          | Short but too easily confused with the source's obligation callback.                                                                                                                                                                                                                                         | Rejected for the deck member.                                                 |

The same API acceptance must cover:

- due descriptions, pure reevaluation, source/moment identity and terminal/no-op
  attempt memory. An explicit DueWork-or-undefined return can break an inference
  cycle when the description's actions expect that source.
- RunContext.write's due-origin ordering, overtaking/drop, cross-piece conflicts
  and authority refusal. Normal write ordering is unchanged. C1 temporarily
  refuses all due-origin writes explicitly; C2 enables the documented requests.
- Exclusive keeps existing supersession. Due admission waits for external
  contention rather than changing its meaning inside a set. The own-set
  supersession diagnostic and non-cancellation of its successor are explicit.
- nextDue includes future due moments; equality/past dispatch at event end;
  advanceTo uses the endpoint. Wake/frame queries do not execute perform.
- PR 365's MountOptions.committed defaults true; candidates use false and
  commit after the predecessor's detach/history reply or logged bounded
  fallback, separately from file ownership. Extend the same early detach
  boundary for due work; transfer no due-moment observation map. Internal runtime
  control also carries
  the generation-scoped predecessor-settlement permit, initially closed for a
  replacement. It gates due admission only, not reactions, explicit input or
  commit itself, and exposes no authored deck member. The C1 host protocol must
  deliver it without allowing late receipts to reactivate detached builds.
  Explicit stop still ends work and changes no public stop signature.
- MountOptions.log adds §5's forms and memory-versus-persistence qualification.
  No new public save-success API or automatic retry mechanism is proposed.
- The test deck adds no member. Fired exposes pure late choice; workRun settles
  recorded bodies but does not execute them. Served restart data tests the
  record contract, while plugin tests prove file-backed ownership and recovery.
  Simulator reload uses its memory initial data, not plugin storage.

## 9. Implementation slices

Each row is one proposed PR with a public behavioural counterexample, after
its stated acceptance. Do not file them before design acceptance. Every row
ships matching TSDoc, package changeset where needed, relevant examples and
teaching; later teaching work is integration coverage, not permission to leave
an intermediate contract undocumented. No hidden execution trigger is needed.

| Slice                                     | Outcome and proving test                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 | Depends on                                                                   |
| ----------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------- |
| A. Contain settlement reporting           | Throwing logger/fallback cannot strand a kept load/save, queued press or independent source. Existing public mounted-deck tests demonstrate failure before and progress after. Useful without due work.                                                                                                                                                                                                                                                                                                                                                                                                                  | Diagnostic containment acceptance                                            |
| C1. Discover and dispatch due work        | Add due API/discovery, fresh planning, attempts, clock/late-load dispatch, non-reserving waits and same-set exclusivity. Refuse due run writes; conservatively wait for ordinary source operations. Public mount/World and test-deck tests pin discovery, late choice, settlement and groups. Change plugin worker protocol/PROTOCOL for detach disablement and settlement receipts; mounted-core/host-control tests pin detach, fallback, read and receipt order. Publish write/interruption limits. Load sources at mount. Pin equality and clock jumps; report planning failures and no-op attempts without dispatch. | A; due API/admission, discovery; PR 363/365; kept-reaction continuity choice |
| C2. Permit non-blocking due writes        | Replace C1's explicit refusal with separate cancellable requests observing ordinary precedence and allowing overtaking. HW/HC-shaped never-settling-read tests show ordinary presses/writes progress; detach rejects parked requests. Add the post-success acknowledgement helper/example and prove no write before world success, with replay on refused acknowledgement. Keep conservative source-operation waits.                                                                                                                                                                                                     | C1; due-write ordering acceptance                                            |
| C3. Compare complete external changes     | Attribute and merge per-source scopes through runs, own writes and continuations; include cross-source due changes and conservative conflict rejection. Tests pin no-moment/same-moment across awaited writes, overlapping operations, obsolete load callbacks, external snooze, acyclic conflict rejection and past-next recurrence/restart. This delivers the full scope policy in §4; until then C1/C2 may wait more conservatively but must never cancel per intermediate write or block ordinary input.                                                                                                             | C2; net-scope and conflict-policy acceptance                                 |
| D. Prove generation and storage hand-over | Add file-backed host evidence for C1/C2 readiness and detach controls. Cover grace outcomes, refused persistence, dropped required continuations, serialized successive pushes, accepted serial snooze, restart/reinstall/replug and abrupt termination. No new runtime gate waits until this slice.                                                                                                                                                                                                                                                                                                                     | C3; C1/C2 host controls; interruption-policy acceptance                      |
| E. Integrate teaching and API evidence    | Cross-package checks and executable authoring examples cover late guards, no-op/restart, start settlement, both consumption strategies and recurrence. API reports, public docs, deck-kit pages and instrument entry agree with the fully composed feature. Body helpers have their own sentinel tests; no claim that test deck runs them.                                                                                                                                                                                                                                                                               | C1–D and applicable API/design/teaching acceptance                           |

**C1 owns the first safe replacement boundary.** Alongside its initial due
path it wires predecessor disablement at detach before candidate commitment,
cancels never-begun pieces with `this build detached before it began`, and
establishes the successor's
generation-scoped settlement latch. Its mounted-core/host-control proving test
detaches the predecessor just before T and withholds its reply while advancing
the old clock through T: there is no old due admission and the candidate stays
uncommitted. After reply and candidate commit, no due admission occurs until
both its kept read and predecessor-settlement permit are ready. Repeat with the
logged missing-reply fallback, which must not grant that permit by itself.
Repeat with the old worker blocked **before** it processes detach, so the
ready T wake can run first on unblocking, and with no worker reply at all:
only host termination/join-bound evidence can release that barrier. Ordinary
successor input still starts while due waits. These use the production
detach/readiness boundary, not a test-only way to fire due work. C1 also
attributes save outcomes to due take-backs: fail a covering or coalesced save
and assert the memory disposition plus the not-kept line, without changing
write's public promise semantics.

**C2 owns safe pending writes at replacement.** It rejects parked and new due
requests on detach before application, proving rejection even if the old blocker
later clears. Until C3 supplies cross-piece scopes, C1/C2 refuse a due-origin
expected change or run write to another listed due source. This conservative
rule does not prevent writes to the piece's own source or ordinary non-due kept
sources in C2. Test allowed own/non-due writes and the refusal before changing
another due source. C1 still refuses every due run write; its cross-source
expectation check closes the same interim gap.

**C3 enables cross-piece changes** with the attribution, net comparison and
conflict tests in §4, replacing that explicit interim refusal. C1/C2 can wait
more conservatively but must not cancel on an intermediate ordinary write or
add any ordinary input barrier. Each slice ships its actual limited contract
and teaching. D adds complete file-backed evidence for gates already required
and wired in C1/C2; it does not defer predecessor disablement or successor
settlement gating until after the plugin can execute due work.

## 10. Open questions and limits

Recommendations below need acceptance before the dependent slices. PR 363 and
PR 365 composition rules remain the dependencies for the current-policy walks.
The two additional hand-over questions below explicitly identify changes that
need acceptance before they can replace those walks.

1. **Wait versus skip.** Recommend non-reserving waits with explicit overtaking
   and possible starvation. This rejects #359's busy-skip preference because a
   promised end should run when its prerequisites become available. C1–E wait
   on this policy; C2 adds its write capability.
2. **Due-only discovery and naming.** Recommend dueSources, not complete kept
   membership. Complete membership saves a list edit when due is added later,
   but costs every kept deck and detects no wholly unseen source. Due-only
   discovery requires an explicit registration/restart test when due is added,
   including closed content. C1 and its teaching wait on this API choice.
3. **Past-at-load work / #361.** Recommend late admission from loaded records,
   not #361's log-and-skip outcome: skipping a promised undo leaves it undone.
   Revise #361's past-record outcome and proving tests before it is picked up.
   C1, D and E depend on acceptance; no discovery ticket should silently build
   the opposite past-moment policy.
4. **Planning time and no-op.** Recommend pure perform(now) before first
   admission, selected-set stability afterward, and one selected-no-effects
   diagnostic per mount for a valid empty result. An unchanged record repeats
   that diagnostic after restart. C1/E wait on this contract and its run-body
   timing limit; no extra testing API is proposed.
5. **Persistence and interruption.** Recommend synchronous dispatch with
   asynchronous saving, no automatic detach/final-stop take-back, and explicit
   grace outcomes. Expect-consumed durable markers can suppress recovery after
   failure/abort or an omitted required continuation after a successful prefix:
   predecessor restoration saves are refused and detached continuations cannot
   start. A predecessor's accepted but unpersisted snooze can also leave the old
   moment owed in the successor. Require the settlement latch to avoid overlap
   during grace; it cannot preserve that refused data. Prefer post-success
   marking for idempotent required undo, which
   permits duplicate/retry from an unacknowledged record without new machinery.
   C1 needs acceptance of expectation-time loss, C2 enables the stronger authoring
   choice, and D/E prove and teach both, including safe durable multi-step undo.
   Nothing promises a graceful app quit;
   the optional observation in §5 refines that assumption but gates no slice.
6. **Complete scopes and conflict policy.** Recommend per-source net scopes
   through external-operation settlement, including cross-source due writers.
   The conflict rule deliberately rejects some acyclic due-write waits to avoid
   cycle tracking. C3–E wait on that cost and the liveness trade. No ordinary
   press or write is allowed to acquire a dependency on a due request.
7. **Past next recurrence.** Recommend terminal skip of a newly derived already-
   reached next moment for this mount, but normal late admission on a later
   restart from that record. The asymmetry prevents an in-mount replay loop;
   it does not make a recurring timer self-healing. Teach next-from-run-now and
   pin both rows in tests. C3–E wait on this choice.
8. **File hand-over at predecessor retirement.** Recommend retaining predecessor
   file access through accepted-work settlement and a bounded covering-save
   drain, separately from commitment at acknowledgement. This preserves successful
   snooze, failure take-back and queued saves. Kept-dependent successor work stays
   loading/expected longer. Remove the redundant settlement latch only if this
   replaces release-at-commitment; C1 and D then need different readiness tests.
   An already-dispatched body's post-success completion write additionally needs
   permission after detach, without enabling new follow-ons or parked writes.
   That refinement is a separate choice; later release alone does not close it.
   Both changes need acceptance before altering kept-sources §3 or C1/C2 controls.
9. **Unsaved reaction starting points.** The time-only hand-over can mistake a
   rollback load for a new focus, then enter the same end twice on replay. This
   remains unresolved under the present rule. Saved-only points or a fresh load
   baseline prevent the false reverse entry, but not the repeated end entry;
   waiting for saves solves only successful-save paths. To preserve continuity
   through rollback, recommend the revision-qualified comparison in §5, with an
   explicit fallback and tests for genuine later entries and multiple dependencies. It adds
   provenance beyond PR 365's time-only rule, so C1's
   composed kept-reaction boundary and D/E evidence wait on this decision. No
   slice may claim the open counterexample satisfies one-entry continuity.

Limits that remain:

- No exactly-once external completion. Durable expectation-time consumption
  can lose required undo on a failure inside push grace, its abort bound, or a
  dropped required continuation after a successful prefix, as well as abrupt
  quit/crash. Mark-after-success avoids consuming before
  success but permits duplicates when acknowledgement cannot be saved. A queued
  core save refused after commitment can replay even without a cut-short file
  write. Logs distinguish execution, in-memory restoration and failed storage.
- Successful pushes wait for the predecessor's detach reply before enabling
  candidate reactions, so no pair reacts concurrently. Missing history starts
  fresh with a log and no entry-continuity guarantee. Due work transfers no
  reading history. A reaction point ahead of kept storage can currently cause
  a false reverse entry and a repeated end entry on replay; §10 question 9 must
  resolve that hand-over before composed continuity is claimed.
  Successor due admission additionally waits
  for predecessor settlement/retirement and its kept reads, without delaying
  ordinary successor input. A deadline abort cannot prove an external effect
  obeyed it. Refused predecessor persistence can still cause replay or let an
  old obligation counteract an accepted but unsaved snooze. No deadline grows,
  and no durable execution journal, retry cadence or fairness guarantee is added.
- Reactions remain ordinary presses and may supersede a press. PR 363 can
  restore an equal later field value; use an exclusive group for the documented
  remedy. Exclusive has one supersession meaning within every admitted set.
- One source exposes one current moment, not timer history. Empty late choices
  and skipped recurrences can remain recorded and become eligible again after
  restart. Attempt history grows with an unbounded series during a mount;
  replacing it with a high-water mark would lose legitimate older replacements.
- An unfinished external writer can postpone due work forever; in-flight code
  may ignore abort. Whole-change comparison cannot undo an external effect.
  Initial late choices are testable on the test deck, but body and later-stage
  timing need helper tests. A read that never succeeds supplies no invented
  deadline. App quit has no promised final log or save completion.
- This proposal uses fixed code and stated contracts. It claims no product
  implementation, executed regression, real installation, hardware experiment
  or external-service validation. Accepting the design does not approve its
  public API or file the implementation tickets.
