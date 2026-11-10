---
"@liquideck/plugin": patch
---

A packed deck's dependencies that find their own files through `__dirname` or
`__filename` now work: each bundled CommonJS file gets the directory and path
it was read from, so a native helper beside its wrapper is found as it is
unbundled, with no workaround in the deck.
