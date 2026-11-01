# counter-only

A LiquiDeck user project: the folder a user's agent would own. It holds two
buttons and one source, written against the `@liquideck/core` authoring API
and proven with `@liquideck/testing`, with no device concept anywhere.

- `src/counter.ts` defines the counter button: a tap adds one to the number on
  the key.
- `src/sources/task-counts.ts` defines the task counts source on core's source
  base: its name, the shape of its data (`overdue` and `dueToday` counts) and
  a fetch, which for now answers with fixed counts. Sources live in their own
  directory: they are the only layer that reaches outside the project, and no
  button imports one.
- `src/overdue-count.ts` defines the overdue key: it declares that it accepts
  an `overdue` count and shows the last count it was fed, `…` before the
  first, and `3 (stale)` while the deck marks that count stale because the
  source has stopped delivering. It names no source and knows nothing about
  failures; the layout names the source and the runtime owns freshness.
- `src/layout.ts` is the deck as plain data: the device, which button sits on
  which key, and which source feeds which button. Its default export is a
  `DeckLayout`; the counter is on the top-left key and the overdue key beside
  it, fed from the task counts. Move a button by changing its slot here.
- `test/counter.test.ts` mounts the counter on the headless surface, delivers
  two taps and asserts on the emitted render descriptions.
- `test/overdue-count.test.ts` mounts the whole layout on the headless deck
  with a `mockSource` of the task counts supplied in place of the real
  source and moves the deck's clock: past one cadence the overdue key shows
  the generated count with nobody calling `refresh`, and once the mock fails
  and another cadence passes it shows the same count marked stale.
- `test/simulator.test.ts` runs the layout on the in-memory simulator, clicks
  the counter's key and asserts on what the key shows.
- `build:deck` (`liquideck-plugin pack src/layout.ts`) packs the layout into
  the installable Stream Deck plugin and the profile that places it.

Run the tests from the workspace root with `pnpm run check`, which builds the
framework packages first, or with `pnpm test` after a build.
