---
"@liquideck/core": minor
---

Add kept sources: world data the deck keeps itself, such as when a focus
timer ends. `defineKeptSource({ name, shape, initial })` makes a
`KeptSource`, which a key reads with `view.data` like any source. An
action's expected change (`patch`) is written at the press and taken back
if the run fails or is superseded; a run can also `read` and `write` it, and
a polled source's `fetch` can `read` it. Saves are one at a time and
coalesce to the latest value. A kept source that cannot be read has no
value and is stale, and a failed save keeps the new value and marks it
stale; both are logged once per reason. Kept data that no longer fits its
shape starts from `initial`, is logged, and is set aside at the first
write.

`World` gains `kept` and `keep`, and `World.fetch` now takes the deck's
`read`. `liveWorld({ kept })` takes a `KeptStorage`; with none, the world
keeps kept data in memory for its life.
