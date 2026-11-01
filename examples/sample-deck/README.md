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
- `src/layout.ts` is the deck as plain data: the device, which button sits
  on which key, and which source feeds which button. Its default export is a
  `DeckLayout`; the counter is on the top-left key, the toggle on the key
  beside it, the attention key beside that, and the overdue key beside that,
  fed from the task counts. Move a button by changing its slot here.
- `test/counter.test.ts` mounts the counter on the headless surface, delivers
  two taps and asserts on the emitted render descriptions.
- `test/toggle.test.ts` does the same for the toggle: off at mount, then on,
  then off.
- `test/attention.test.ts` checks the attention key's descriptions: the pulse
  effect at mount, a still bell after a tap, the pulse again after another.
  How the pulse looks over time is proven once, in core, for the effect.
- `test/overdue-count.test.ts` mounts the whole layout on the headless deck
  with a `mockSource` of the task counts supplied in place of the real
  source and moves the deck's clock: past one cadence the overdue key shows
  the generated count with nobody calling `refresh`, and once the mock fails
  and another cadence passes it shows the same count marked stale.
- `test/simulator.test.ts` runs the layout on the in-memory simulator, clicks
  the counter's key and asserts on what the key shows; it also supplies the
  mock to the simulator and sees the overdue count the simulator's own
  polling fetched appear.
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
profile, the counter appears top-left, the toggle beside it, the pulsing
bell beside that and the overdue key beside that, which shows `…` until the
plugin's first poll of the task counts answers, then `3`: the deck polls
each source at the cadence it declares (30 s unless the source says
otherwise), and a key whose source stops answering keeps its last count
marked stale. After a change, run `build:deck` and `open` the plugin file
again; the app offers Update.
