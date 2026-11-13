---
"@liquideck/core": minor
"@liquideck/testing": patch
"@liquideck/stream-deck-app": minor
"@liquideck/plugin": minor
---

React to entering a state from data, UI state or the clock, across the whole
deck. Initial readings and first source reports establish starting points;
clock walks react at their endpoint. Tests record reaction actions in
`fired`, and the places check keeps reactions beside controls.

Uncommitted mounts draw without entering reactions, then take fresh
starting points on commitment. Explicitly requested run results are performed
and logged even before commitment. The plugin commits its replacement when
the replay is acknowledged; kept-data ownership transfers separately
afterward. Detaching the predecessor disables reactions and `whenWorked`
follow-ons while already-requested work retains its bounded chance to finish.
The worker protocol is now 7, requiring a reinstall when updating an installed
shell from the preceding protocol.
