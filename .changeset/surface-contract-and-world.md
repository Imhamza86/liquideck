---
"@liquideck/core": minor
"@liquideck/testing": minor
---

The runtime's surface contract and its world port.

`@liquideck/core/next`: a running deck is driven through one contract by
every surface. Inbound, the surface tells it what the device did, as it
happens: `keyDown`/`keyUp` and `dialDown`/`dialUp` (the deck measures the
press on its own clock, a hold at `HOLD_MS`), `dialTurn`, `touch`,
`pageShown`, `appeared`/`disappeared`, `replugged`, and moves its clock with
`advanceTo`; `nextDue` says when something next falls due. Outbound,
`frame()` holds the image of every control in view whose picture changed
and whether anything is moving; the deck holds the frame budget, drawing
moving trees on the beat when more move than the app's image queue takes at
the frame rate (`FRAME_MS` is now 62.5, which divides the beat).
`describeDeck` gives a surface the device, pages, dials and strip before the
deck runs. The deck reaches outside itself only through the `World` it is
mounted with (`liveWorld`, or a test's own); the recording mode is gone.
What is read (`view.now`, a message's or run's `now`, an event's `at`) is
the beat the clock is in, never one that has not come (`beatAtOrBefore`).
Every source any page reads is fetched from the start; a key placed twice
whose presses are functions is refused when the deck mounts; a run is let go
once it worked and its expected change is dropped; the clock jumps from one
due moment to the next. `RunRecord`, `MountedDeck.runs` and
`flattenChildren` are no longer exported.

`@liquideck/testing/next`: the test deck drives that same contract on a
recording world, and gains `flipTo` and `replug`.
