---
"@liquideck/core": minor
"@liquideck/stream-deck-app": patch
---

Keep long text readable with `scroll` on `Words` and `Lines`. Overlong lines
move on the deck clock and dwell at each end; fitting text stays still.
Periodic animations can declare `dwell` to hold each end, and tree
projections report the declared value. Surfaces sleep during dwells, wake
for travel or an end change, and keep motion on the frame grid after image
budget delays.
