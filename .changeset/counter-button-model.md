---
"@liquideck/core": minor
"@liquideck/testing": minor
---

Add the button model and the headless surface.

`@liquideck/core` gains the authoring API: `defineButton` describes a button
as an initial state, an `onInput` reducer over input events and a `render`
function to a render description; `createButton` mounts a definition as a live
button with its own state. The first input event is `TapEvent` and the first
render description is `TextDescription`, enough to show a number on a key.

`@liquideck/testing` gains `createHeadlessSurface`, which mounts a button in
memory, delivers input events and records every render description it emits.
