# counter-only

A LiquiDeck user project: the folder a user's agent owns. It holds two keys,
the counter and the toggle, written against `@liquideck/core/next` with
their pictures in JSX, and proven on the test deck from
`@liquideck/testing/next`.

`tsconfig.json` sets `"jsx": "react-jsx"` and `"jsxImportSource":
"@liquideck/core/next"`, so a file that draws ends in `.tsx`.

`src/` has one place for each part of a deck:

- `src/sources/`: sources, event sources and the actions that change what
  they read (none yet: neither key reads anything from the world).
- `src/state/`: UI state the whole deck owns, read by more than one control
  (none yet: each key owns its own).
- `src/keys/`: keys, dials, the strip layer and containers.
  `src/keys/counter.tsx` is the counter: `counter()` makes a key with a
  count of its own, and a tap adds one. `src/keys/toggle.tsx` is the
  toggle: `toggle()` makes a key with a switch of its own, off at first,
  and a tap flips it.
- `src/roles.ts` and `src/style.ts`: the roles controls name, and the
  deck's style by role (none yet).
- `src/deck.ts`: the pages and what is placed where. Its default export is
  the deck; the counter is on the top-left key of its one page and the
  toggle on the key beside it. It is the only module that places controls.

`test/counter.test.tsx` starts the deck on the test deck, taps the counter
and asserts on what it shows; `test/toggle.test.tsx` does the same for the
toggle: off, then on, then off.

`pnpm run check` type-checks the project and runs its tests. From the
workspace root, `pnpm run check` builds the framework packages first.
