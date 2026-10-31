# sample-deck

A sample LiquiDeck user project: the folder a user's agent would own. It holds
the example buttons, written against the `@liquideck/core` authoring API and
proven with `@liquideck/testing`, with no device concept anywhere.

- `src/counter.ts` defines the counter button: a tap adds one to the number on
  the key.
- `test/counter.test.ts` mounts it on the headless surface, delivers two taps
  and asserts on the emitted render descriptions.
- `test/simulator.test.ts` places it on a simulated Stream Deck + XL, clicks
  its key and asserts on what the key shows.
- `simulator/` is the page `pnpm run dev` serves: the deck's layout on the
  `@liquideck/simulator` viewer, with the counter on the top-left key.

Run the tests from the workspace root with `pnpm run check`, which builds the
framework packages first, or with `pnpm test` after a build. Run
`pnpm run dev` from the workspace root (after a build) to open the deck in a
browser.
