---
"@liquideck/testing": minor
"@liquideck/simulator": minor
---

A test's mount stands in for every source and sink it is not given.

`@liquideck/testing`: `createHeadlessDeck(layout)` mounts every source the layout names as a quiet `mockSource` and every sink as a recorder that does nothing else, so a test writes no stand-ins by hand and nothing real runs. A supplied mock or recorder still wins. A test reaches a real source or sink only by naming it in the new `real` option (`real: [taskCounts]`, `real: [openOmniFocus]`); a name the layout does not bind, or a source both supplied and named real, is a `RangeError`. `createStandIns(layout, options)` builds the same stand-ins for the simulator, with `fired(at)` reading what a key or a flow fired, named by its button or flow as on the headless deck, or by its slot, home key or dial. `deck.key`, `tap`, `down`, `up` and `shown` take a button as well as a slot, `deck.dial` a flow as well as a dial number, and `deck.home` a flow as well as its home slot; a button the layout places twice must still be named by its slot. `mockSource` logs nowhere by default; pass `log` to see a failure. `FiredAction` is now exported from the stand-ins module, unchanged.

`@liquideck/simulator`: `createSimulator` connects only the sources and sinks it is given. A source nobody supplied is never polled and its key shows its pre-data look, and a sink nobody supplied does nothing; before, both fell back to the layout's own, so a test could reach a real app by leaving one out. `liquideck-simulator`, the dev run, still mounts the layout's own sources and sinks. A test that wants mocks and recorders on the simulator spreads `createStandIns(layout)` from `@liquideck/testing` into `createSimulator`.
