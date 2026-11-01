---
"@liquideck/core": minor
"@liquideck/testing": minor
"@liquideck/simulator": minor
"@liquideck/plugin": minor
---

The cascade: a flow on keys that borrows a region and gives it back.

`@liquideck/core`: a flow placement may now be `{ flow, home, region,
source?, actions }` beside the dial form: `home` is a key the flow always
has, `region` (`KeyRegion`, two corners) the keys it may borrow, and
`source` feeds the flow as it feeds a key, checked at compile time by
`BoundFlows`. A flow's `surface` gains `home` and `keys` (`FlowKey`: a
position inside the region, a name, a frame), `onEvent` hears `tap` with
the name the flow gave the key (`HOME_KEY` for the home), and `surface` is
handed `Freshness` as a button's `render` is, kept by the live flow from
its source's events. `createOverlay` is the one contract every surface
resolves those keys through: covered buttons stay mounted and fed but
undrawn and untappable, unlisted region slots are blank (`BLANK_KEY`), and
a surface with no keys gives every slot back from its current state.
`DataShape` takes lists as one-item tuples (`tasks: [{ id: "string" }]`),
published as an `array` schema with `items`. `bindActions` checks homes and
regions against the grid and each other and takes stand-ins by home key;
`bindSources` binds flows too; `placedSlots` lists every key a layout uses.

`@liquideck/testing`: `HeadlessDeck.home(slot)`, `tap(slot)` and
`shown(slot)`, `HeadlessFlow.tap(key)` by the flow's name for the key, and
`mockSource` takes `data` to serve fixed data (still schema-checked) and
generates lists of one to four items.

`@liquideck/simulator`: a click on a borrowed slot reaches the flow by its
key's name, covered buttons wait undrawn, and `place` refuses a flow's home
key.

`@liquideck/plugin`: the adapter hosts flows on keys by slot through the
overlay, and the profile places the action on every slot the layout uses.
