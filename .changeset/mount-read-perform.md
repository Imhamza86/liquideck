---
"@liquideck/core": minor
"@liquideck/testing": minor
---

A mounted deck can read a source and perform effects without a key. `MountedDeck.read(source)`
gives the reading a key's `view.data` sees, starting the source on the first ask,
and `MountedDeck.perform(effects)` runs effects through the same path a press does.
The test deck wraps them as `read` and `perform`, so a test of a source and its actions
no longer needs a deck of keys to observe the source or fire the action.
