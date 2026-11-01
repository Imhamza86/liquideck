---
"@liquideck/core": minor
"@liquideck/testing": minor
"@liquideck/simulator": minor
"@liquideck/plugin": minor
---

The UI state layer: a flow on a dial whose mode changes what a turn does.

`@liquideck/core`: `defineFlow` describes a flow as a reducer over one event
union (`rotate` with the signed ticks the device batches, `press`, and the
`data` of a source it accepts) and a pure `surface(state, children)` that
gives the strip slice its look. A flow declares the actions it fires by name
and shape and fires them through the `act` its reducer is handed; the layout
binds each name to a sink, and `createFlow` records what a reduce fires and
delivers it after the state has changed, nothing when the reducer throws.
Child reducers, held by the runtime under `children`, receive the events
`route` sends them, so a mode is a parent that points at one of them;
`defineReducer` and the shipped `level` (a clamped number that fires `set`
when it changes) are the pieces. `defineLayout` takes `flows`, each a flow
on a dial with its actions bound, and refuses at compile time a sink that
is missing or has the wrong payload; `bindActions` checks the dials and
supplies stand-ins. `renderSliceImage` draws a frame at a strip slice's
size, and text frames now take newlines.

`@liquideck/testing`: `HeadlessDeck.dial` and `createHeadlessFlow` drive a
mounted flow with `rotate`, `press` and `deliver`, keep every surface and
frame it produced, and record what it fired by action name and payload
alongside the sinks the layout bound, which `actions` on the options
replaces with recorders.

`@liquideck/simulator`: `rotate` and `pressDial` turn and press a dial,
`displayedSlice` reads the strip slice as the renderer drew it, and the
viewer draws a knob with arrows beside each dial, batching wheel ticks
into one `rotate` within the device's grid as the hardware does.

`@liquideck/plugin`: the adapter forwards the SDK's dial events to the flow
on that dial and sends its surface through `setFeedback` as the image in a
one-pixmap layout the pack writes; the manifest's action serves keys and
dials, and the profile places the action on each dial a flow sits on.
