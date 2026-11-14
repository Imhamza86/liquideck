# Push hand-over: continuing what the deck observed

**Design proposal for #369, 2026-11-14.** Checked against
`2ea31493d1761c86bc17de2cd7aa44c5a0eb00d6`, where #301 is merged.
This note recommends a direction for specialist design review; it changes no
runtime contract. [Reacting to data](reacting-to-data.md#known-limits-at-a-push)
explains the shipped behavior. [Issue #369](https://github.com/mike-north/liquideck/issues/369)
names limits 1–5; its [sixth-limit comment](https://github.com/mike-north/liquideck/issues/369#issuecomment-6871355603)
adds the reset of UI state and page. Its
[model question](https://github.com/mike-north/liquideck/issues/369#issuecomment-6881065170)
asks what comparison memory belongs to.

**Recommend Option B: transfer the predecessor's last source data, together
with matching reaction memory and the UI inputs needed to continue it.** A
report floor can delay a comparison, but cannot supply missing data or identify
a repeated feed occurrence. B removes that wait. Data alone does not close
all six limits: feed occurrence identity and compatible UI ownership are
required parts of this recommendation. Neither contract exists today. The
open questions below gate implementation; this proposal does not claim a
complete fix for arbitrary existing feeds or arbitrary UI values.

The acceptance examples in §5 define the intended outcomes before any product
change. They are specifications for future tests, not passing results from a
new implementation. Keep the deck worker's per-call clock round trip out of
scope. No change to BRIEF is made here.

## 1. What the current hand-over knows

At retirement the runtime freezes reaction definitions, last eligible items,
source report digests and kept revision evidence. Source values, control UI
values and the page are absent from that token
(`packages/core/src/runtime.ts:1681`,
`packages/core/src/reaction-history.ts:95`). Commit matches name and reading
identity, installs the old item and source floors, and tries a completed
candidate observation (`packages/core/src/runtime.ts:1655`). Thus saying that
Option A rebuilds comparison memory does **not** mean that it transfers no
memory today: it already carries an item, then reconstructs its usable input
context through independent reports.

A floor accepts either a report whose host receipt time is at least the old
report's, or equal content, including any retained matching feed event. It
then deletes that source's floor, even if another dependency still blocks the
reaction (`packages/core/src/runtime.ts:1868`). A separate strict comparison
requires the observation time to be later than the inherited reading
(`packages/core/src/runtime.ts:1899`). Source receipt time and reading time
serve different jobs.

Feed content is especially weak ordering evidence. Hashing removes the local
`at` and `seq`, and hashes the latest event; matching can search the retained
window (`packages/core/src/runtime.ts:1537`, `:1543`, `:1552`). Those stamps are
assigned by each runtime, not the producer
(`packages/core/src/runtime.ts:2210`, `packages/core/src/types.ts:195`). Two
identical payloads can be different occurrences. A late local receipt does
not prove a later producer event.

### All six limits at this revision

The notice prefix is `the reaction <name>:`. These notices identify risky
comparisons, not proof that every such comparison repeated or missed an entry.
The conditions below are confirmed by the cited implementation and existing
characterization tests; the tests intentionally assert the current limits.

| Limit                                     | Condition and possible outcome                                                                                                                                                                                                                                                   | Full log line                                                                            | Evidence                                                                                                                                                                                                                 |
| ----------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| **1. Repeated feed value**                | Old feed sees home → car → home. The new connection still has home → car. Its earlier home satisfies content matching; another tracked read uses car before the delayed latest home arrives. Entries can repeat.                                                                 | `the reaction <name>: on push: <source> used an earlier matching report`                 | `packages/core/src/runtime.ts:1879`; `packages/core/test/runtime/reaction-push-limits.test.ts:12` and `:58`                                                                                                              |
| **2. Older equal data releases a floor**  | A completed candidate observation contains an older equal primary value. It clears that floor while another read blocks comparison. Recovery later exposes a differing cached primary report still older than the predecessor's latest report, repeating states already handled. | `the reaction <name>: on push: <source> used an earlier matching report`                 | Deletion at `packages/core/src/runtime.ts:1886` precedes readiness of the whole comparison; `packages/core/test/runtime/reaction-push-limits.test.ts:116`                                                                |
| **3. Early third build**                  | A custom host prepares C before B commits. B satisfies A's floor with older equal data, then forwards its older own report time. C's intermediate cached data can compare against that weakened boundary, repeating entries over A → B → C.                                      | `the reaction <name>: on push: <source> used an earlier matching report` in B            | `packages/core/src/runtime.ts:1695`; `packages/core/test/runtime/reaction-push-limits.test.ts:83`. The plugin's serialized two-push ordering is checked separately in `packages/plugin/test/live/reactions.test.ts:651`. |
| **4. Backlogged feed meets receipt time** | Old connection has reached office; the new one is behind. A delayed intermediate car event arrives after the old report time, clears the floor by time, and enters; delayed office enters again too.                                                                             | `the reaction <name>: on push: <source> met the report time but may still lag in events` | `packages/core/src/runtime.ts:1878`; `packages/core/test/runtime/reaction-floor-boundaries.test.ts:70`                                                                                                                   |
| **5. Short branch visit during catch-up** | A reaction branches into and out of focus while its polled DND dependency is behind. Neither branch entry is accepted before DND reports. Successful on-schedule polling bounds that wait by a cadence; failures or delayed fetches provide no such bound.                       | `the reaction <name>: waiting on push: <source> has not caught up`                       | `packages/core/src/runtime.ts:1800`, `:1888`; `packages/core/test/runtime/reaction-push-limits.test.ts:33`                                                                                                               |
| **6. Done or page resets**                | The old item is absent after Done or a page change. The new mount's initial local UI/page produces a defined item against that carried absence, entering again even with equal source data.                                                                                      | `the reaction <name>: on push: UI state or page may have restarted`                      | `packages/core/src/runtime.ts:1857`, `:1971`; `packages/core/test/runtime/reaction-ui-reset-limit.test.ts:9` and `:43`                                                                                                   |

Limit 6's diagnostic cannot distinguish a reset from new data or an explicit
preparation input. It is emitted at the first accepted differing local-reading
comparison, not as evidence that UI values were compared or restored
(`packages/core/src/runtime.ts:1857`). In particular, a delayed comparison
waits first; `reaction-ui-reset-limit.test.ts:31` asserts the notice ordering.

## 2. Options and their cost

### Option A: retain the floor and close each limit

The issue identifies a tested small fix for limit 2: delete a floor only when
a report at least as recent meets it. At this revision that is **not** the
rule: `byData` also deletes the floor. This note verifies the gap by reading
`runtime.ts:1878`–`:1886`; it does not claim to have run the issue's separate
patch or its tests. Equal older data could be usable provisionally without
consuming the boundary, provided every later comparison still checks it.

That is a useful narrow correction. It does not turn a receipt time into a
feed cursor, supply a lagging branch's data, or restore a dismissal.

| Limit | What A would need                                                                                                                                                                                                                                                              | What B would need                                                                                                                                                                                    |
| ----- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1     | Distinguish occurrences instead of treating equal payloads as proof of catch-up. Waiting for a newer receipt alone leaves limit 4.                                                                                                                                             | Install the old feed window and occurrence boundary; reject overlapping/replayed occurrences from the candidate connection.                                                                          |
| 2     | Retain the floor after provisional content equality. Recheck later cached observations; only sufficiently recent evidence may consume it.                                                                                                                                      | Replace older preparation caches with the transferred source snapshot, then admit later reports in order. There is no floor to consume prematurely.                                                  |
| 3     | Preserve the strongest inherited report boundary across every push, even after a provisional comparison; reject C's pre-boundary cached reports.                                                                                                                               | B forwards the inherited source data and provenance unchanged until a real later report supersedes them. C cannot replace that with its earlier preparation cache.                                   |
| 4     | Require producer occurrence/order evidence, rather than local receipt time, for a lagging feed. Such evidence is absent from today's feed contract.                                                                                                                            | The same producer evidence is required to merge the transferred window with candidate-only events. Transferring data by itself is insufficient.                                                      |
| 5     | Make the branch's missing dependency immediately available or retain and later evaluate the whole intervening observation sequence. The former is data transfer; the latter needs data snapshots too, with extra replay semantics. A stricter wait can increase missed visits. | Transfer every available source value, including sources outside the last reaction branch, so the next branch can read cached DND immediately. First-ever unknown data still follows learning rules. |
| 6     | Transfer compatible local UI/page, or take a fresh baseline for affected reactions. A fresh baseline avoids the reset entry but can swallow a real data transition at the same time.                                                                                           | Carry the UI/page inputs alongside the item. Copying only data preserves the Done repeat. Compatibility and owner identity need a new contract.                                                      |

A is cheaper for the isolated limit-2 correction and can retain the small
digest-only token and current public host operations. It is not a complete
answer to #369 with those boundaries unchanged. A version that closes all
six converges on data transfer, event ordering and UI continuity while also
retaining the floor machinery.

B adds snapshot size, cloning and shape validation, a preparation event
journal, compatibility identities and UI owner matching. Its transfer cost is
proportional to source values and retained feed windows, rather than fixed-size
digests; a journal additionally grows with traffic during the hand-over. The
repository supplies no measurement of that cost or safe journal budget. Do not
reuse the read-analysis installation figures in `reacting-to-data.md:302` as
measurements of this design.

The shell already forwards opaque `ReactionHistory` in retire/commit messages
(`packages/plugin/src/live/protocol.ts:35`, `:92`), so enlarging that token
alone need not add a new message kind. Its envelope is version 1 and validated
on receipt (`packages/core/src/reaction-history.ts:117`, `:130`). B requires a
new token version. Feed identity, UI compatibility and any commit validation
acknowledgement are additional protocol/API work, not a consequence supplied
by that opaque type. Plan a shell protocol change and reinstall rather than
assume a protocol-10 shell supports them. Protocol 10 and the reinstall boundary
are explicit in `packages/plugin/src/live/live-folder.ts:14`–`:22`; the exact
next version is an implementation decision, not assigned here.

**Choose B.** It removes the cause of the polled-source wait instead of making
its admission test more elaborate. Accept its wider continuity contract only
with the feed and UI decisions below; a data-only patch must not be presented
as closing #369. A remains a possible separately scoped mitigation for limit 2,
not the recommended complete design.

## 3. Proposed transfer and merge rules

These are requirements of the recommendation, not descriptions of code already
present. Continuity applies to matching definitions within one running deck
session. An edited, removed, ambiguous or unidentifiable definition cannot be
silently treated as unchanged.

### One retirement boundary

Call the answered retirement boundary R and the successor's enabling of
automatic entries C. The predecessor has sole automatic-entry authority before
R; the successor has it only after installing the transfer at C. The candidate
can draw while held. Admitted explicit work retains its existing grace.

The transfer contains matching reaction items and read identities, immutable
copies of all successfully reported polled source values and retained feed
windows, their original report provenance and freshness, compatible local UI
values/page, and the existing kept revision report. Include reports outside
the last active branch: limit 5 depends on that. Do not copy source functions,
secrets, action executions or handles. Match source names and definition
contracts, and validate copied values against the successor's shape before use;
a changed contract needs a diagnosed starting point. A value that was never learned remains
unknown; transfer cannot manufacture a first successful report.

The snapshot is the predecessor's source state at R, **not** a candidate's
preparation cache and not a newly dated report. Restore matching memory and
inputs atomically before comparing reactions. With unchanged inputs, commit
performs nothing. Then process accepted new observations. Forward that same
snapshot/provenance through a second push until a real successor observation
supersedes it. A custom host may prepare C early, but C's preparation cache
cannot undo the transfer it receives from B.

For polled sources, keep the snapshot as the initial cached report. Discard
candidate caches older than the transferred report, but preserve a candidate's
newer completed report even if received before R: the old build may not have
observed it. Compare that preparation endpoint once, then process reports
received during R–C in host order. A host sequence must settle equal-time
ordering. An in-flight request completing after R is an observation then, not
proof of a producer-side version. Preserve normal stale-data behavior on
failure. A failed refresh must not erase transferred data or make it newer.
This promises continuity of observations, not that an external service always
returns its newest truth.

### Feed merge: occurrences, not equal values

Require a source-level occurrence cursor that is stable across its connections
and orders occurrences within a named stream/epoch. Equal payloads may have
different cursors; a replay retains its cursor. This is a **proposed addition**:
`FeedSpec` currently has only name, shape, keep, secrets and connect
(`packages/core/src/source.ts:168`). Neither runtime `seq` nor `at` can serve.
Whether the needed sources can supply this evidence is open.

The transfer carries the old retained window and latest accepted cursor K.
The candidate journals deliveries while held, separately from its `keep`
window, so a burst cannot overwrite an event needed for the merge. At C:

1. Install the old window with its original stamps. Do not restamp history or
   evaluate an entry merely because it was copied.
2. Discard candidate occurrences at or before K, including occurrences received
   after R whose delivery was delayed. Equal payloads with different cursors
   remain distinct. Deduplicate overlapping occurrences by cursor, not digest.
3. Keep candidate-only occurrences whose cursors are after K, including every
   such occurrence received between R and C. A newer occurrence received only
   by the candidate before R must not be thrown away merely because retirement
   came later. Apply the retained suffix once in producer order, observing
   reactions after each
   accepted event; only then trim the visible window to `keep`. For example,
   old `[41:home, 42:car, 43:home]` plus candidate deliveries
   `[42:car, 43:home, 44:office, 45:home]` retains the old boundary and enters
   office and home once each. A duplicate 44 does not enter twice.
4. Continue using that boundary after C: a delayed 42 or 43 must not roll the
   data back. New 46 with payload home is a real occurrence, though a reaction
   returning only the last payload still does not enter if its item stays home.

Newly accepted occurrences receive stamps on the continued deck clock and
continue its sequence counter; discard their candidate-local stamps. Old
window entries keep their original stamps. Producer cursors remain separate
metadata. Across sources, process the journal in host observation order while
preserving each feed's agreed producer order; do not process one whole source
batch ahead of an earlier observation from another source.

If the transport permits gaps or reordering, a latest cursor alone is
insufficient: it also needs a contiguous watermark or replay/resume guarantee.
Do not sort available events and silently skip a missing earlier occurrence.
An epoch change likewise requires an explicit reset policy. Those contracts,
including journal overflow, are review gates below. A timestamp-only or
payload-only fallback would retain limits 1 and 4 and must say so.

Today, intermediate preparation entries are discarded, not deferred
(`packages/core/src/runtime.ts:123`); commit can compare the last completed
candidate observation (`packages/core/src/runtime.ts:1656`). B must retain the
benefit of a newer candidate-only observation, rather than discard it at R.
For feeds it deliberately goes further: the retained suffix after K is drained
as individual occurrences. This is a change to held-mount behavior and must be
reviewed as such. It does not replay events at/before the old boundary or
recover states no build observed. Neither a journal nor a source cache is a
durable queue of owed work.

### UI continuity is necessary for limit 6

Carry the page and the values/expiry times of continuing UI owners, including
the dismissal read by a reaction. Restoring just the last item while resetting
those inputs is the current defect. Restoring just inputs but learning a new
item could absorb a genuine source entry. Both must be installed together.
After an unchanged push during a dismissed meeting, the dismissal is still
true, the picture agrees, and no light action runs. A later explicit dismissal
clear or a genuinely new meeting can enter normally.

This needs stable definition **and owner-instance** identity, with a meaning
check for initial value, handlers and expiry policy. A display name is not
sufficient: a factory called twice makes distinct values, and a container's
showing owns values it drops when it closes
(`packages/core/src/state.ts:4`, `:94`, `:106`). Carry a showing only if its
owner/item still exists; do not revive closed owners or conflate factory
instances. Preserve absolute expiry times; copying a value must not renew its
lifetime. A changed page or incompatible owner requires a diagnosed new
starting point for affected reactions, not comparison against mismatched old
inputs. That is a changed-definition boundary, not successful continuity.

`StateSpec<S, Handlers>` places no cloneability restriction on S
(`packages/core/src/state.ts:76`). The existing code establishes neither a
cross-build owner key nor a general serializer. Review must choose those
contracts before this part can be implemented. This is a deliberate expansion
of push lifetime for continuing UI owners, not a claim that today's UI already
survives, and not permission to persist UI at restart.

### Kept data and pending actions keep their authority

Keep the existing file hand-over and `KeptRevision` checks. Copying raw source
data must not promote a held kept value to a confirmed saved revision, skip
an unreadable load, or restore data invalid under a changed shape. Retirement
reports held/saved/saving evidence; it is not a drain of saves
(`packages/core/src/reaction-history.ts:47`). Core currently checks applied
and loaded revisions before comparison (`packages/core/src/runtime.ts:1809`),
and shell release is separate from reaction commitment
(`packages/plugin/src/live/shell.ts:963`). B does not make that evidence obsolete.

Likewise an expected change is not a successful source report. A view applies
run-owned overlays to the underlying value
(`packages/core/src/runtime.ts:2044`), whereas report fingerprints capture
unoverlaid data (`packages/core/src/runtime.ts:674`). Copying the overlay as
world truth would lose its failure/take-back semantics. How a continued
comparison handles a pending predecessor overlay is an explicit open question;
B must prove that boundary before claiming general continuity with open runs.

## 4. Lifetime, comparison memory and the clock

| Event                                        | A: floor-based reconstruction                                                                                                                   | B: recommended lifetime                                                                                                     |
| -------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------- |
| Push with matching definitions               | Carry the item, rebuild comparable source context through floors; local UI/page currently restart. Closing limit 6 still needs an added policy. | Continue reaction comparison memory and compatible source/UI inputs in the same running session; merge post-R observations. |
| Replug                                       | Keep the worker and its memory; refetch/reconnect under the existing rule.                                                                      | Same. A replug is not a transfer, a restart or permission to replay old feed occurrences.                                   |
| Plugin restart/crash, app quit, login/reboot | No live predecessor: learn starting points.                                                                                                     | Same. No transfer is persisted or reconstructed from a previous process.                                                    |
| Reinstall                                    | Fresh reaction history; kept data retains its separately documented lifetime.                                                                   | Same. No automatic entry for a state merely found at installation. A protocol-upgrade reinstall is also a fresh session.    |

These current lifecycle distinctions are recorded in
`docs/research/reacting-to-data.md:222` and `:354`; feed windows currently _do_
reset on push (`packages/core/src/source.ts:173`). B proposes changing that
push boundary, so source API documentation and deck-kit teaching would also
need updating in a later implementation.

**Settle comparison memory as UI state owned by the running deck session.**
Under B it survives a compatible push; a restart or reinstall ends the session.
It remembers what was observed, with no promise to perform anything later.
Therefore it is not kept world data and does not become due work. Individual
control owners still close or expire under their own rules.

The tentative text in
[reacting-to-data's proposed BRIEF addition](reacting-to-data.md#open-model-question-for-369-proposed-brief-addition)
should, if B is accepted, lose its conditional wording and include compatible
inputs. Proposed sentence for the product lead:

> A reaction's comparison memory is UI state owned by the running deck session:
> a compatible push continues its last item with the source observations and
> UI inputs needed to compare it, while restart or reinstall learns fresh
> starting points and leaves no work owed.

That is a proposed addition, not an adopted BRIEF rule. The existing research
note remains the account of the shipped floors until an implementation
justifies revising it.

The deck still has **one authored clock**, used by `view.now`, timers,
animations and expiries (`BRIEF.md:36`). Observation ordering is host metadata.
A currently supported counterexample has reports at host :00.100 and :00.101
while both deck clocks remain at mount time
(`packages/core/test/runtime/reaction-handover-contract.test.ts:26`). A must
retain that separation. B must also retain it to partition observations around
R and C; data transfer does not justify using last-drawn deck time as receipt
order. Equal timestamps need deterministic event/barrier ordering, not a wait
for another tracked read. A proposed host sequence alongside time can order
R and messages at the same millisecond; it is not a producer feed cursor.

At commit, use a nondecreasing deck-clock endpoint for the continued read and
any drained source events; do not replay elapsed beats or run the clock
backwards to candidate preparation time. Buffered source events are observed
in their accepted order at that endpoint. A clock-only change reads once at
the endpoint: crossing a whole meeting does nothing, ending inside it enters
once, as the existing research specifies (`reacting-to-data.md:210`). This
explicitly does not reconstruct every past combination of a clock value and
a feed event. Carrying an expiry does not extend it past its original deadline.

The worker's blocking `time` message and shared mailbox are visible in
`packages/plugin/src/live/deck-worker.ts:120`; shell supplies the observation
time in `packages/plugin/src/live/shell.ts:139`. Optimizing or replacing that
per-call round trip is separate work. Neither option's cost argument counts
such an optimization as a benefit delivered by #369.

## 5. Proving the recommendation

Write the behavioral assertions first. Start with the real limit schedules
below against the current code: the desired assertions must fail because of
the named duplicate or miss. Existing tests that pass while asserting a limit
are characterization evidence, not those regressions' red result.

Use two built decks, real worker retire/commit structured cloning, the emulated
Stream Deck app and controlled source ports/clock. Assert ordered entry action
payloads and counts across both builds, plus displayed state where UI matters;
logs are supporting checks, not the behavior oracle. Keep proposed cursor
metadata outside the authored event payload in these fixtures, so the old
runtime still sees the repeated-content schedule that produces the red result.
Never run a real action,
connect a real feed, or resolve a real user's storage. A custom-host core test
is additionally necessary for limit 3 because the plugin forbids its schedule.
The current worker harness is `packages/plugin/test/live/reactions.test.ts:99`;
the in-memory schedules below supply precise source deliveries.

| Limit | Emulated push and current red behavior                                                                                                                                                                                                                                       | Required behavior after B                                                                                                                                                                                                                                                                                             |
| ----- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1     | Port the home → car → home schedule from `packages/core/test/runtime/reaction-push-limits.test.ts:12`; pulse another tracked input before delayed home. Test `keep` 1, 2 and 3 and distinct cursors for repeated home payloads. Current cached car can become the next item. | Install the old latest home, so the pulse reads home, never car. With a dim toggle the sole new entry is dim-home; delayed old home adds none. In the no-op pulse variant there are zero successor entries. A genuinely newer office enters once.                                                                     |
| 2     | Port `reaction-push-limits.test.ts:116`: old primary V → X → V; candidate completed older V, then cached X while auxiliary is failed. Recover auxiliary after commit. Current candidate enters X and V again.                                                                | Restore old primary V before recovery; recovery produces no X or V repeat. Then a new primary Y produces exactly one Y. Exercise the issue's small A fix separately if it is pursued; do not infer its pass from B.                                                                                                   |
| 3     | Port `reaction-push-limits.test.ts:83`: prepare C with X before B accepts A's final V, then transfer B → C. Repeat at a custom `HostedDeck` seam with structured-cloned tokens; retain the plugin's serialized two-push test. Current C enters X then V.                     | B and C retain V and its provenance. Neither cached X nor delayed V reenters. A later Y enters once in C, with no effect from a repeated commit or late old reply.                                                                                                                                                    |
| 4     | Port `packages/core/test/runtime/reaction-floor-boundaries.test.ts:70`: old home → car → office; new connection behind; deliver car and office after R, even with later host receipt times. Current new build enters both again.                                             | Cursor boundary discards both old occurrences and preserves office. Then a new home occurrence enters once. Repeat with equal-millisecond receipts to prove receipt time is not the cursor.                                                                                                                           |
| 5     | Port `reaction-push-limits.test.ts:33`: DND is true on the old build, false in the candidate cache; after commit, focus turns on and off before the next DND poll. Current successor records neither visit.                                                                  | Transferred DND is readable immediately: quiet enters once on focus-on, idle once on focus-off. The later equal DND poll adds none. Also deliver two new-only feed occurrences during R–C; both entries survive even when `keep: 1` would evict the first from a preparation window.                                  |
| 6     | Port both cases from `packages/core/test/runtime/reaction-ui-reset-limit.test.ts:9` and `:43`: enter meeting, tap Done, push with immediate/delayed calendar; separately leave Work for Home before push. Current new build enters meeting again.                            | Picture, dismissal and page continue; zero repeated light actions at commit or delayed equal report. Clear dismissal or navigate back explicitly: one new entry. Include two factory instances and a closed container to prove owner values are neither conflated nor revived; an expiry keeps its original deadline. |

For each schedule count the predecessor's legitimate entries too: zero new
entries is correct when it already handled the state. The green assertion is
not simply “one action somewhere.” Preserve each pre-change failing receipt
when implementing; no such future-test result is claimed by this note.

Additional boundary assertions are necessary before B can replace the floors:

- A post-R candidate-only event enters once; overlap, replay, identical payloads
  with distinct cursors, gaps, reordering, epoch changes and journal overflow
  follow the chosen merge/refusal policy. A pre-R event at/before K is not
  retroactively performed; a candidate-only occurrence after K enters once,
  whether received just before or just after R. A newer pre-R polled endpoint
  also compares once. A second push cannot lower the inherited cursor.
- Equal host timestamps around R/C do not suppress or duplicate a new event.
  Async reports between draws and clock endpoint walks retain their distinct
  rules. A clock-only push into a meeting enters once; across it enters none.
- Changed source/read/owner meanings, missing identities, a noncloneable UI
  value and a removed page cannot silently restore incompatible memory. Test
  validation before withdrawing predecessor authority and failure after R.
- Preserve unreadable kept-load, older saved revision, pending save, shape reset
  and omitted kept-dependency cases. With an open expected change, prove failure,
  success, take-back and late follow-on behavior; copying a cache must not
  fabricate saved evidence or repeat an already admitted action.
- First install, restart and reinstall mid-meeting learn without entry; replug
  keeps the current item. Timeout still joins predecessor termination before a
  fresh successor can react; a failed join keeps entries held. Late history,
  duplicate retire/commit and stop do not restore authority. Existing ordering
  is in `packages/plugin/src/live/shell.ts:968`–`:995`.

## 6. Captured objects: keep the documented boundary

**Keep post-declaration mutation outside read-identity detection.** Captured
objects must remain fixed; authors put changing inputs in source data or owned
UI state. This retains the documented convention in
`reacting-to-data.md:278`–`:283`. It is a real limitation, not something the
new transfer makes safe.

The analyzer finds writes to bindings, rejects mutable/reassigned captures and
parameters, and follows fixed declarations. It explicitly excludes property
mutation (`packages/plugin/src/live/reaction-identity.ts:79`, `:93`, `:111`).
For example, `const policy = { threshold: 5 }` captured by a read can retain its
identity when later code assigns `policy.threshold = 10`. That changed meaning
can invalidate comparison memory even though the binding is `const`.

Detecting only direct property writes would leave aliases, helper calls,
collection methods and imported mutation unaccounted for. A blanket freeze
would change user code behavior and cannot establish the meaning of arbitrary
captured services. Neither is a complete small fix to a build-time analysis.
Keep this boundary visible in the eventual teaching and API documentation;
add an analyzer characterization for the direct-property and alias examples
that asserts the documented unsupported boundary, alongside fixed-literal
and reassigned-binding controls. Do not advertise runtime detection or claim
that all JavaScript reads can continue safely. Revisit this decision only as
a separately specified expansion of read-identity analysis.

## 7. Questions that gate implementation

1. **Can feeds supply stable ordered occurrence evidence?** The current
   contract cannot distinguish a replayed home from a new home. Choose an
   explicit producer cursor/epoch and gap policy, or a single connection owner
   surviving replacement. The latter moves user connection code out of the
   per-build lifetime and is substantially more work. It is not part of the
   current recommendation. No source capability or real transport behavior is
   established by this repository's generic feed API. Until decided, B does
   not close limits 1 and 4 for those feeds.
2. **How are UI owner instances matched and validated?** Decide transferable
   values, stable factory/container instance identity, changed-definition
   baselines and the treatment of an incompatible page. Reject an unsupported
   continuity attempt visibly rather than silently claim success. Prefer
   validation before R so the old deck can keep running; a failure discovered
   after irreversible retirement needs a specified held/fresh-start outcome.
   Without this contract, limit 6 remains open. Review must explicitly accept
   the enlarged push lifetime for local UI.
3. **What is transferred while expected changes remain open?** Raw report data
   is insufficient to reproduce an item derived from an overlay. Decide the
   comparison rule and settling behavior without copying executions, turning
   expectations into reports or extending the existing run grace. Likewise
   retain the kept writer's independent save/load proof. These are distinct
   from feed catch-up and need their own acceptance cases.
4. **How much transfer and journal work fits the existing hand-over bounds?**
   Measure clone/validation cost for representative large source values and
   feed bursts. Specify bounded memory, overflow and commit-install failure
   behavior before implementation. No measured size, rate or safe cap is
   established here. Increasing deadlines is not this design's answer.
5. **What does the installed app do with a restored page?** The current
   emulation can prove the chosen page/message ordering; this note supplies no
   new hardware observation. Confirm whether an appearance replay can override
   a restored page, and retain the existing real-app latency and sleep/wake
   verification questions from `reacting-to-data.md`'s Limits section. Neither
   an emulated pass nor this recommendation establishes those physical facts.

The design review should accept or revise these contracts before product code.
The recommendation settles the desired lifetime and transfer direction; it
does not waive the missing evidence or convert this design task into a fix
that closes #369.
