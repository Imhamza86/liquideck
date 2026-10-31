# sample-deck

A sample LiquiDeck user project: the folder a user's agent would own. It holds
the example buttons, written against the `@liquideck/core` authoring API and
proven with `@liquideck/testing`, with no device concept anywhere.

- `src/counter.ts` defines the counter button: a tap adds one to the number on
  the key.
- `src/toggle.ts` defines the toggle button: a tap flips it between on and
  off.
- `src/attention.ts` defines the attention key: a bell that pulses red (core's
  `pulse` effect, with the colour and period set in this file) until a tap
  acknowledges it; the next tap makes it pulse again.
- `src/layout.ts` is the deck as plain data: the device, and which button sits
  on which key. Its default export is a `DeckLayout`; the counter is on the
  top-left key, the toggle on the key beside it, and the attention key beside
  that. Move a button by changing its slot here.
- `test/counter.test.ts` mounts the counter on the headless surface, delivers
  two taps and asserts on the emitted render descriptions.
- `test/toggle.test.ts` does the same for the toggle: off at mount, then on,
  then off.
- `test/attention.test.ts` checks the attention key's descriptions: the pulse
  effect at mount, a still bell after a tap, the pulse again after another.
  How the pulse looks over time is proven once, in core, for the effect.
- `test/simulator.test.ts` runs the layout on the in-memory simulator, clicks
  the counter's key and asserts on what the key shows.
- `build:deck` (`liquideck-plugin pack src/layout.ts`) packs the layout into
  the installable Stream Deck plugin and the profile that places it; see
  below.

Run the tests from the workspace root with `pnpm run check`, which builds the
framework packages first, or with `pnpm test` after a build.

## Seeing the deck in a browser

```bash
pnpm run dev
```

from the workspace root (after a build) runs this project's `dev` script,
`liquideck-simulator src/layout.ts`: the `@liquideck/simulator` package serves
its own page, loads the layout module named on the command line, draws the
device and opens the browser. The project carries no page or bootstrap of its
own; the layout is all it contributes.

## Putting the deck on the real Stream Deck

```bash
pnpm run build:deck
```

from the workspace root builds the framework and runs this project's
`build:deck` script. It writes two files into `dist/`:
`com.liquideck.plugin.streamDeckPlugin`, the plugin with this layout bundled
in, and `sample-deck.streamDeckProfile`, a Stream Deck + XL profile with the
plugin's key on each placed slot. `open` the plugin file and click Install,
then `open` the profile file and click Install: the deck switches to the
profile, the counter appears top-left, the toggle beside it and the pulsing
bell beside that. After a change,
run `build:deck` and `open` the plugin file again; the app offers Update.
