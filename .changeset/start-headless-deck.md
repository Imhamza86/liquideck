---
"@liquideck/testing": minor
---

A key test reads as data in and keys out.

`@liquideck/testing`: `startHeadlessDeck(layout, options)` mounts a layout as `createHeadlessDeck` does and starts it: every source is refreshed once, and the promise resolves once what each refresh brought has reached its keys, so a test reads a key at once, with no helper and no `advance(0)`. `data` gives what each source serves by the source's name, `data: { omnifocus: { pastDue: 3, dueToday: 5, dueSoon: 7 } }`, checked against the source's schema at mount. `failing` now takes a source as well as a sink, and a source named there fails every refresh, so its keys show what they show before any data. `deck.source(definition)` is the mock the deck made for a source, to `fail` or `serve` anew partway through. A key's `last(kind)` is its last render description as the kind the test names, `deck.key(pastDue).last("ring").label`, so `label`, `text` and `glow` read with no cast, and a field the kind lacks is a compile error. `data` and `failing` sources work the same in `createStandIns`. Nothing existing changes: `createHeadlessDeck` still starts nothing until the clock moves.
