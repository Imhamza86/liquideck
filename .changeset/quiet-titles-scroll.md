---
"@liquideck/core": minor
"@liquideck/stream-deck-app": minor
---

Keep long text readable with `scroll` on `Words` and `Lines`. Overlong lines
move on the deck clock and dwell at each end; fitting text stays still.
Periodic animations can declare `dwell` to hold each end, and tree
projections report the declared value. Surfaces sleep during dwells, wake
for travel or an end change, and keep motion on the frame grid after image
budget delays.

Image queue pacing uses elapsed time through wall-clock steps, so queued
feedback keeps its place in the budget and is drawn once it drains.

`Timer` replaces the callable `SetTimer` type, and host and emulated-app
options take `timer` in place of `setTimer`. A timer supplies `now` for
monotonic elapsed milliseconds and `schedule` for callbacks on that clock,
returning cancellation. The timer's origin is arbitrary; the first frame
owes no image capacity. Omitting `timer` selects `nativeTimer`, whose fixed
members use `performance.now`, `setTimeout` and `clearTimeout`.

When driving time by hand, give the host and emulated app the same `timer`
and advance the deck's wall `now` alongside it. The emulated FIFO previously
tracked capacity with `now`; it now uses the emulated app's `timer.now`.
Moving only the emulated app's `now` changes page request timestamps.
To exercise queue capacity, advance the timer supplied to the emulated app.
