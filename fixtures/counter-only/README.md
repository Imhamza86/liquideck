# counter-only

A LiquiDeck user project: the folder a user's agent would own. It holds one
button, written against the `@liquideck/core` authoring API and proven with
`@liquideck/testing`, with no device concept anywhere.

- `src/counter.ts` defines the counter button: a tap adds one to the number on
  the key.
- `src/layout.ts` is the deck as plain data: the device, and which button sits
  on which key. Its default export is a `DeckLayout`; the counter is on the
  top-left key. Move a button by changing its slot here.
- `test/counter.test.ts` mounts the counter on the headless surface, delivers
  two taps and asserts on the emitted render descriptions.
- `test/simulator.test.ts` runs the layout on the in-memory simulator, clicks
  the counter's key and asserts on what the key shows.
- `build:deck` (`liquideck-plugin pack src/layout.ts`) packs the layout into
  the installable Stream Deck plugin and the profile that places it.

Run the tests from the workspace root with `pnpm run check`, which builds the
framework packages first, or with `pnpm test` after a build.
