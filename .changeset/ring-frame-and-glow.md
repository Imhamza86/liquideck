---
"@liquideck/core": minor
"@liquideck/testing": minor
---

The ring frame and a pulse that breathes any glowing frame.

`@liquideck/core`: `FrameDescription` gains `RingDescription`, `{ type:
"ring", color, text, label, glow }`: a ring in a colour with a short text
inside and a small-caps label beneath, lit by `glow` on the icon's 0 to 1
scale and drawn dim at rest. `renderKeyImage` and `renderSliceImage` draw it
through the same SVG path as text and icons, over the same halo. `pulse` now
breathes any frame that carries a glow: its parameters are `{ frame,
periodMs }`, where `frame` is an `UnlitFrame` (a `GlowingFrame` kind, icon
or ring, without its `glow`), and the pulse produces that frame with the
glow it computes. A pulse written as `{ icon, color, periodMs }` becomes `{
frame: { type: "icon", icon, color }, periodMs }`.

`@liquideck/testing`: `MockSource.serve(data)` makes the mock serve new data
from its next refresh, in place of generated or fixed data and in place of a
failure it was told to produce.
