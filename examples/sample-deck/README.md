# sample-deck

A sample LiquiDeck user project: the folder a user's agent would own. It holds
the example buttons, written against the `@liquideck/core` authoring API and
proven with `@liquideck/testing`, with no device concept anywhere.

## The shape of the project

`src/` has one place for each layer of the deck, and a module goes in the
layer it belongs to:

- `src/sources/`: sources and actions, the clients that reach outside the
  project (a task app's counts). A source knows nothing about keys or pixels
  and imports no button, flow or layout.
- `src/flows/`: UI state, a flow for each mode that changes what an input
  does (a dial that adjusts volume until pressed, then brightness). A flow
  never imports a source or an action: it declares the actions it fires by
  name, and the layout binds them.
- `src/buttons/`: presentation, one button per file, state in and a render
  description out. A button never imports a source: it declares the data it
  accepts, and the layout names which source feeds it.
- `src/layout.ts`: layout and wiring, the one module that imports buttons
  and sources together and says which sits where and what feeds what.
  Nothing imports the layout.

`test/` may import anything. `pnpm run check:layers` (the `liquideck-layers`
command from `@liquideck/layers`) checks the project against these rules and
names the file and the import of anything that crosses them; it is part of
`pnpm run check`. The rules live in the framework, so this project carries
no configuration for them.

## What is here

- `src/buttons/counter.ts` defines the counter button: a tap adds one to the
  number on the key.
- `src/buttons/toggle.ts` defines the toggle button: a tap flips it between
  on and off.
- `src/buttons/attention.ts` defines the attention key: a bell that pulses
  red (core's `pulse` effect, with the colour and period set in this file)
  until a tap acknowledges it; the next tap makes it pulse again.
- `src/sources/task-counts.ts` defines the task counts source on core's source
  base: its name, the shape of its data (`overdue` and `dueToday` counts) and
  a fetch, which for now answers with fixed counts.
- `src/sources/audio.ts` and `src/sources/display.ts` define the two
  actions the AV dial drives, `setVolume` and `setBrightness`: sinks that
  for now log the value they are given, until clients for the real audio
  device and display replace them.
- `src/flows/av-dial.ts` defines the AV dial flow: two `level`s from core
  (volume from 50, brightness from 80) as children, a mode that says which
  one a turn goes to, a press that switches the mode, and a strip surface
  that shows the mode and its value. The levels tell their `set` sinks when
  they change; the flow names no control.
- `src/buttons/overdue-count.ts` defines the overdue key: it declares that it accepts
  an `overdue` count and shows the last count it was fed, `…` before the
  first, and `3 (stale)` while the deck marks that count stale because the
  source has stopped delivering. It names no source and knows nothing about
  failures; the layout names the source and the runtime owns freshness.
- `src/layout.ts` is the deck as plain data: the device, which button sits
  on which key, which source feeds which button, which flow sits on which
  dial, and which sink each of its actions reaches. Its default export is a
  `DeckLayout`; the counter is on the top-left key, the toggle on the key
  beside it, the attention key beside that, and the overdue key beside that,
  fed from the task counts; the AV dial is on the first dial, its volume
  level bound to `setVolume` and its brightness level to `setBrightness`.
  Move a button by changing its slot here; move the dial by changing its
  index.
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
- `test/av-dial.test.ts` mounts the whole layout on the headless deck with
  recorders supplied in place of the audio and display controls, turns and
  presses the dial, and asserts on the strip surfaces and the values the
  recorders heard: volume from 50 by the turn's ticks, brightness from 80
  after a press, volume again where it was left after another, and nothing
  said to a control whose level did not change.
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
own; the layout is all it contributes. The first dial is the AV dial: the
strip slice above it reads `volume 50`; the wheel over the knob, or the
arrows beside it, turn it, and a click on the knob presses it and switches
the slice to `brightness 80`.

## Putting the deck on the real Stream Deck

```bash
pnpm run build:deck
```

from the workspace root builds the framework and runs this project's
`build:deck` script. It writes two files into `dist/`:
`com.liquideck.plugin.streamDeckPlugin`, the plugin with this layout bundled
in, and `sample-deck.streamDeckProfile`, a Stream Deck + XL profile with the
plugin's action on each placed key and dial. `open` the plugin file and click Install,
then `open` the profile file and click Install: the deck switches to the
profile, the counter appears top-left, the toggle beside it, the pulsing
bell beside that and the overdue key beside that, which shows `…` until the
plugin's first poll of the task counts answers, then `3`: the deck polls
each source at the cadence it declares (30 s unless the source says
otherwise), and a key whose source stops answering keeps its last count
marked stale. The strip slice above the first dial reads `volume 50`;
turning the dial changes the number and logs the value the audio control
was given, pressing it switches the slice to `brightness 80`. After a change, run `build:deck` and `open` the plugin file
again; the app offers Update.
