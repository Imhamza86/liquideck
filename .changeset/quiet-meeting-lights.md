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

Held mounts draw without starting reactions, then take fresh starting
points on commitment. The plugin commits a replacement only after its
replay is accepted. The worker protocol changes, requiring a reinstall
when updating an installed shell from the preceding protocol.
