---
"@liquideck/core": minor
"@liquideck/testing": minor
"@liquideck/simulator": minor
"@liquideck/plugin": minor
---

Short and long press as distinct events, and buttons that fire actions.

`@liquideck/core`: `HoldEvent`, `{ type: "hold" }`, is the long press on a
key or a dial, delivered once when the control comes up after being held
for `LONG_PRESS_MS` (500 ms) or longer; `isLongPress(heldMs)` is the one
test every surface makes. `tap` stays the short press on a key and `press`
the short press on a dial, so a button or flow written before this hears
nothing new. A button may declare `actions` by name and payload kind as a
flow does; its `onInput(state, event, act)` fires them through `act`,
recorded while the reducer runs and performed once it returns, and
`createButton(definition, sinks)` binds them. A key placement binds sinks
with `actions`, checked at compile time against the button's declared
actions (`BoundKeySource`, `BoundKeyActions`), and `bindActions` now
answers for every placement, with `KeyStandIn` (`{ slot, actions }`) for a
surface's stand-ins.

`@liquideck/testing`: `down()` and `up()` on a headless surface and a
headless flow, and `down(slot)` and `up(slot)` on the headless deck, press
and release against the deck's clock, so a test holds a key for
`LONG_PRESS_MS` with `advance`; `tap()` and `press()` remain the quick
gesture. A headless surface records what its button `fired`, and the deck
takes stand-ins for a button's sinks by slot.

`@liquideck/simulator`: `down`, `up`, `dialDown` and `dialUp` press and
release a key or a dial against the simulator's clock; `click` and
`pressDial` remain the quick gesture. In the browser a key or the knob is
pressed with the pointer, down and up. `place` takes the sinks for a
button that declares actions, and the layout's keys are mounted with the
sinks it binds.

`@liquideck/plugin`: the adapter measures each key's and dial's down/up
pair on its ticker's clock and delivers a tap, press or hold; buttons are
mounted with the sinks the layout binds. `MountOptions.inputLog` reports
each press it measured (`key 2,0: hold (612 ms)`), and the plugin sends
that to the Stream Deck app's log.
