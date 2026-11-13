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
