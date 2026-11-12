---
"@liquideck/core": minor
"@liquideck/stream-deck-app": patch
---

Keep long text readable with `scroll` on `Words` and `Lines`. Overlong lines
move on the deck clock and rest at each end; fitting text stays still.
Periodic animations can declare `dwell` for end rests, and tree projections
report the declared dwell. Surfaces sleep during rests, wake for travel
or an end change, and keep motion on the frame grid after image-budget delays. The initial reading speed and rest still need tuning
from a device check.
