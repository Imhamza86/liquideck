# counter-only-v2-objects

A LiquiDeck user project on v2, "stores and views"
(`@liquideck/core/next`), with its trees written as object calls (`.ts` only: a part is called as a function, `Words({ text })`, and SVG is written as node literals). It is the
`counter-only` fixture's counter key written in v2: the folder a user's
agent owns at the start of an eval run on the `v2-objects` arm, so a v2 run
starts where a run on today's model starts.

`src/` has one place for each part of a v2 deck:

- `src/sources/`: sources, event sources and actions (none yet: the
  counter reads nothing from the world).
- `src/state/`: UI state the whole deck owns (none yet: the counter owns
  its count).
- `src/keys/`: keys, dials, the strip layer and containers.
  `src/keys/counter.ts` is the counter: `counter()` makes a key with a
  count of its own, and a tap adds one.
- `src/style.ts` and `src/roles.ts`: the deck's style, by role (none yet).
- `src/deck.ts`: the pages and what is placed where. Its default export is
  the deck; the counter is on the top-left key of its one page.

`test/counter.test.ts` starts the deck on the test deck
(`@liquideck/testing/next`), taps the counter and asserts on what it shows.

`pnpm run check` type-checks the project and runs its tests. v2 is
headless for now, so there is no simulator, no plugin to pack, and no layer
check (`@liquideck/layers` checks today's model's layers).
