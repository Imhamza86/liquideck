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

A press waits to start while kept data it changes loads, and presses keep
their input order: a run's `write` made while a later press of its
exclusive group waits is held, and dropped if that press supersedes the run.
A run's `write` made after its `signal` aborts (it was superseded, or the
deck stopped), or after the run settled, is dropped too. A dropped write is
logged and rejects for code that awaits it; one nothing awaits is not
reported as an unhandled rejection.

Source names are now compared ignoring case: `mountDeck` refuses two
sources, feeds or kept sources whose names differ only by case, since two
kept sources named that way would share one file on a volume that ignores
case.

`World` gains `load` and `keep`, and `World.fetch` now takes the deck's
`read` as `reads`. `liveWorld({ kept })` takes a `KeptStore`; with none, the
world keeps kept data in memory for its life.
