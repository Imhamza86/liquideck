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
  red (core's `pulse` effect over the bell, with the colour and period set
  in this file) until a tap acknowledges it; the next tap makes it pulse
  again.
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
- `src/sources/tasks.ts` defines the task list source (a list of tasks,
  each an id and a title, served from a list kept in the file) and the
  `completeTask` action, which removes a task from that list and logs it,
  until a client for a real task app replaces both.
- `src/flows/task-cascade.ts` defines the task cascade flow: a home key
  that reads how many tasks are open (`4 tasks`, `4 tasks (stale)` when
  the list has stopped answering) and, when tapped, lays one key per task
  over the region the layout lends it; a tap on a task shows that task
  alone with a `done` key beside it, `done` fires `complete` with the
  task's id and the row goes away, and a tap on the home key or on the
  task again closes the row. The flow places its keys relative to the
  region and hears taps by the names it gave them, so it names no slot,
  no source and no sink.
- `src/buttons/overdue-count.ts` defines the overdue key: it declares that it accepts
  an `overdue` count and shows the last count it was fed, `…` before the
  first, and `3 (stale)` while the deck marks that count stale because the
  source has stopped delivering. It names no source and knows nothing about
  failures; the layout names the source and the runtime owns freshness.
- `src/sources/omnifocus.ts` is the OmniFocus client: the counts source, its
  name, the shape of its data (`pastDue`, `dueToday` and `dueSoon` counts)
  and a fetch, which for now answers with fixed counts (3, 0 and 7); and
  `openOmniFocus`, the action that opens OmniFocus on a state (`past due`,
  `due today`, `due soon`), which for now logs the state it was asked for.
- `src/buttons/omnifocus-counts.ts` defines the three OmniFocus keys, past
  due, due today and due soon, in the style of OmniFocus's Apple Watch
  complications: a ring in red, orange or yellow with the count inside and
  a small-caps label beneath (core's `ring` frame). The keys differ only in
  data, so they are written once with `defineDataButtonSet`: one look, and
  each key's count, colour and label. Each accepts the one count it shows.
  A count of zero sits dim and still; a count lights the ring up; past due
  with a count breathes (core's `pulse` over the ring). Before the first
  count a key shows `…`, dim, and while the source has stopped delivering
  the label reads `past due (stale)` with the last count kept inside the
  ring. The keys share one action, `open`, and each fires it with its own
  state on a hold (a press held for core's `LONG_PRESS_MS`, half a second);
  a tap does nothing. The keys name no sink: the layout binds each one's
  `open` to the OmniFocus client.
- `src/layout.ts` is the deck as plain data: the device, which button sits
  on which key, which source feeds which button, which flow sits on which
  dial or home key, which region a flow may borrow, and which sink each of
  its actions reaches. Its default export is a `DeckLayout`; the counter is
  on the top-left key, the toggle on the key beside it, the attention key
  beside that, and the overdue key beside that, fed from the task counts;
  the three OmniFocus rings on the third row, fed from the OmniFocus counts
  with each ring's `open` bound to `openOmniFocus`;
  on the second row a counter and a toggle sit under the task cascade's
  region (columns 4 to 8), with the cascade's home key at column 3, fed
  from the task list and its `complete` bound to `completeTask`; the AV
  dial is on the first dial, its volume level bound to `setVolume` and its
  brightness level to `setBrightness`. Move a button by changing its slot
  here; move the dial by changing its index; move the cascade by changing
  its home and region.
- `test/counter.test.ts` mounts the counter on the headless surface, delivers
  two taps and asserts on the emitted render descriptions.
- `test/toggle.test.ts` does the same for the toggle: off at mount, then on,
  then off.
- `test/attention.test.ts` checks the attention key's descriptions: the pulse
  effect at mount, a still bell after a tap, the pulse again after another.
  How the pulse looks over time is proven once, in core, for the effect.
- `test/overdue-count.test.ts` mounts the whole layout on the headless deck
  with its sources quiet mocks and its sinks recorders, as every test's
  mount is, a `mockSource` of the task counts supplied where the test
  needs to see what it served, and moves the deck's clock: past one cadence the overdue key shows
  the generated count with nobody calling `refresh`, and once the mock fails
  and another cadence passes it shows the same count marked stale.
- `test/omnifocus-counts.test.ts` mounts the whole layout on the headless
  deck with a mock of the OmniFocus counts serving 3, 0 and 7 and asserts,
  by hand from the three buttons as written, what each key renders: dim
  rings reading `…` before the first counts; then the pulse over a red
  `3` ring labelled `past due`, a dim orange `0` ring labelled `due today`
  and a lit yellow `7` ring labelled `due soon`, the past-due ring's frames
  at rest when the count lands and brightest half a breath later; new
  counts served by the mock change the keys (past due stops breathing at
  zero, due today lights up at two); and once the mock fails each key keeps
  its count with its label marked stale.
- `test/omnifocus-open.test.ts` mounts the whole layout on the headless
  deck with the mock and a recorder supplied in place of the OmniFocus
  client on every ring, and presses the keys against the deck's clock: a
  press on the past-due ring released one ms under the threshold opens
  nothing and leaves the ring as it was; one held to the threshold fires
  `open` with `past due` and nothing else; the other rings open `due
  today` and `due soon`; with nobody standing in, the open is recorded
  and nothing real runs; and the attention key still acknowledges a tap and the AV dial still
  switches mode on a short press.
- `test/av-dial.test.ts` mounts the whole layout on the headless deck with
  recorders supplied in place of the audio and display controls, turns and
  presses the dial, and asserts on the strip surfaces and the values the
  recorders heard: volume from 50 by the turn's ticks, brightness from 80
  after a press, volume again where it was left after another, and nothing
  said to a control whose level did not change.
- `test/task-cascade.test.ts` mounts the whole layout on the headless deck
  with a mock of the task list serving four known tasks and a recorder in
  place of `completeTask`, and asserts by hand from the flow as written:
  the home key reads `4 tasks` and the counter and toggle under the region
  show themselves; a home tap lays the four titles over the region with
  the fifth slot blank; a task tap shows that task and `done`, and `done`
  fires `complete` with its id; and once the row closes every covered key
  shows what it showed before, the counter with the count it kept.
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
the slice to `brightness 80`. A key or the knob is pressed with the pointer,
down and up, and the simulator measures the pair on its clock: released
under half a second it is a tap (a press, on the knob), held longer it is a
hold. On the second row, the key reading `4 tasks`
is the cascade's home: a click lays the four tasks over the keys to its
right, a click on a task shows it with `done` beside it, and `done` or a
second click on the home key gives the row back, the counter and the toggle
under it as they were. The third row shows the three OmniFocus rings: a red
`3` labelled `past due`, breathing; a dim orange `0` labelled `due today`;
a lit yellow `7` labelled `due soon`. Holding a ring down for half a second
fires its `open`, and the terminal running `dev` logs `omnifocus: open past
due`; a click on a ring does nothing.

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
was given, pressing it switches the slice to `brightness 80`. The profile
also places the action on the cascade's home key and every key of its
region, so the second row works as it does in the simulator, and on the
three OmniFocus ring keys of the third row, which show their counts once
the plugin's first poll of the OmniFocus counts answers; holding one of
them for half a second logs `omnifocus: open past due` (or the ring's own
state) in the plugin's log, and the log also records every press the
plugin measured, such as `key 2,0: hold (612 ms)`. After a change, run `build:deck` and `open` the plugin file
again; the app offers Update.
