---
"@liquideck/core": minor
"@liquideck/testing": minor
"@liquideck/simulator": minor
---

A source's events reach a button as input, wired at the layout.

`@liquideck/core`: `InputEvent` gains a source's `data` and `failure` events
beside `TapEvent`, and is generic in the data a button accepts. A
`ButtonDefinition` that shows data declares the shape it `accepts` (in the
shorthand a source's shape is written in), and `defineButton` types its
`onInput` events from it; a button that declares none still receives taps
alone. A `KeyPlacement` may name a `source` definition to feed its button
from, and `defineLayout` checks each binding at compile time (`BoundKeys`):
the source's data must carry every field the button accepts. `bindSources`
is the step every surface takes when it mounts a layout: for each definition
the placements name, the supplied live source with that name, or else the
definition mounted as the real client.

`@liquideck/testing`: `createHeadlessDeck` mounts a whole layout headless,
with `sources` supplied in place of the definitions it names, so a key that
shows data is proven against a `mockSource` from layout to description. Its
`key(slot)` is the recording `HeadlessSurface` for that key.

`@liquideck/simulator`: `createSimulator` takes `sources` the same way, so a
key fed from a mock shows the mock's data in the simulator.
