# Findings — 06 UI state spike

**Hypothesis:** The reducer shape in "2. UI state" of `docs/legibility-phase.md` (every piece of deck state a reducer, a flow a reducer that composes others and decides which slots exist, composition with locality, sources and effects outside) carries both a mode-switching dial in about five lines and a two-step cascade that borrows a region and gives it back with the keys under it intact.

**Verdict:** partly — both flows run on the simulator, the cascade and "intact" cost the author nothing beyond intent, but the mode-switching dial only reaches five lines once the runtime, not the parent, holds the child reducers' state and routes events to them; written the Elm way the design describes, the dial is twelve scrutinized lines with four of plumbing. Three things the design is silent on had to be invented before a line of either flow could be written: how a reducer fires an action, how a flow is told which of its keys was tapped, and how a flow places keys inside a borrowed region.

## What we did

- Spike branch `claude/ticket-12-ui-state-spike-05a83c`, pushed and left unmerged, cut from `main` at ba1862c (PR 51). The candidate shape was committed first (`examples/sample-deck/spike/CANDIDATE.md`, commit f48ce58), the build after it (cdb5954), with a working log of every bend in `examples/sample-deck/spike/BENDS.md`.
- Framework fakes, all marked `SPIKE`: `packages/core/src/flow.ts` (188 lines: `defineFlow`, `defineReducer`, `createFlow`, the event union, the surface, recorded actions, runtime-held children with `route`), `flows` on `DeckLayout` with a dial, a `region`, a source and action sinks (+30 lines in `layout.ts`), the simulator model's `rotate`, `pressDial`, `displayedSlice` and an overlay table that keeps the keys under a borrowed region mounted (+140 lines in `simulator.ts`), and a viewer whose knobs press on click, turn on the wheel or two arrows, and whose strip slices show a text frame (+71 lines in `viewer.ts`). No core change to sources, effects or buttons.
- User project `examples/sample-deck`: `src/sources/mock-av.ts` (volume and brightness sinks that record what they were asked), `src/sources/mock-tasks.ts` (an in-memory task list served by a source at 1 s cadence and a `completeTask` sink), `src/flows/av-dial.ts` (the dial under the candidate's manual composition), `src/flows/av-dial-2.ts` (the dial after the bend), `src/flows/task-cascade.ts`, and `src/layout.ts` placing the first dial flow on dial 0, the second on dial 1, and the cascade over rows 0–1, columns 4–8, with a counter, a toggle and the attention key under its row so that "intact" can be seen. Three thin tests (`test/av-dial.test.ts`, `test/task-cascade.test.ts`); the workspace's 279 tests pass on the branch.
- Both flows were driven in the simulator (`pnpm run dev` in the sample deck) by clicks on the keys, the knobs and the arrows, and the console log of the mock sinks was read beside the screen.

## What we learned

### The candidate shape, before and after

Before (as committed before the build):

1. Every piece of deck state is `{ initialState, onEvent(state, event) => state }`.
2. A flow adds `surface(state)`: the keys it shows (position, identity, frame) and the frame on its dial's strip slice.
3. One event union: key tap with the flow's key identity, dial rotate (signed ticks), dial press, data, timer tick.
4. Composition Elm-style: the parent holds the child's state and forwards events by hand.
5. Sources outside: `accepts` and data events, the layout names the source.
6. Actions named by the flow, bound to sinks at the layout; fired through a recording `act` argument.
7. Effects outside.
8. `flows: [{ flow, dial?, source?, actions?, region? }]` on the layout; keys placed relative to the region; a covered key reappears with its state when uncovered.

Every change the build forced, in the order it hit:

| # | Candidate point | What bent | Why |
|---|---|---|---|
| 1 | 6 (actions) | Held as guessed, but it is the first thing the design does not say. A reducer with no `act` cannot complete a task or set a volume at all. | "Event in, new state out" has no output but state. |
| 2 | 4 (composition) | Manual forwarding costs the dial three plumbing lines (forward the event to the active level, guard so the sink is not told an unchanged value, write the level's state back). Twelve scrutinized lines in all. | The parent re-implements what a runtime does for every child. |
| 3 | 4 → new | Added `children` (the runtime holds their state), `route(state, event)` (which child an event goes to first) and a `children` argument to `onEvent` and `surface`. The dial is then five scrutinized lines, all intent. | To reach the five-line target. |
| 4 | 3 (events) | The routed child reduces first, then the parent's `onEvent` sees the same event. A parent reads a child's state, never its events; a child cannot be shielded from an event the parent routes to it. | A semantics had to be chosen; this was the simplest. The level has to ignore `press` itself. |
| 5 | 6 | Child sinks are bound nested at the layout (`volume: { set: setVolume }`), so the level says `act.set(next)` and never knows it is the volume. | Locality for actions. |
| 6 | 5 (sources) | The task list travels as a JSON string in one field and the flow parses it. The `Task` type is declared in the flow and again in the source, because a flow may not import a source even for a type (the layer check caught it). | The source base serves flat records of scalars only. |
| 7 | 8 (region) | The count key that is always there and the row borrowed when open had to share one rectangle, so the flow's `surface` lists the count key at every step beside the borrowed keys. | A region is one rectangle; there is no separate "home" slot. |
| 8 | 8 | "Intact" cost the author nothing. The simulator pays with an overlay table: base buttons stay mounted, keep receiving their source's events while covered, and are re-shown from `render()` when uncovered. An effect under the region restarts from time zero when uncovered: state intact, animation phase not. | |
| 9 | 3 | `tap` carries the flow key's identity, a string the flow chose in `surface`; the cascade uses the task id as the identity so `act.complete(event.key)` is one line. | Stringly, but it read well. |
| 10 | 7 (effects) | Untouched; nothing animated was needed. Freshness never reached the flows: a failure event is dropped at the flow's door and the surface has no stale flag. | |
| 11 | — | Two `as const` fragments in the author's lines (a literal union returned through a spread, `type: "text"` inside `.map`), or the compiler widens to `string`. | Type ceremony that the framework's types should absorb. |

### Flow one: the mode-switching dial, line by line

Lines set aside as the design says: imports, declaration and closing lines, braces. `I` is intent, `P` is plumbing.

**As the candidate had it** (`src/flows/av-dial.ts`, the parent holds the levels):

```ts
const MODES = ["volume", "brightness"] as const;                                              // I  the two modes
type Mode = (typeof MODES)[number];                                                           // P  type ceremony
const level = {
  onEvent: (value: number, event: FlowEvent) =>
    event.type === "rotate" ? Math.max(0, Math.min(100, value + event.ticks)) : value,        // I  a level 0..100, one per tick
};
export const avDial = defineFlow({
  actions: MODES,                                                                             // I  one sink per mode
  initialState: { mode: "volume" as Mode, volume: 50, brightness: 80 },                       // I  starting values
  onEvent: (state, event, act) => {
    if (event.type === "press") {                                                             // I  a press
      return { ...state, mode: state.mode === "volume" ? ("brightness" as const) : ("volume" as const) }; // I  flips the mode
    }
    const value = level.onEvent(state[state.mode], event);                                    // P  forward to the active child by hand
    if (value !== state[state.mode]) {                                                        // P  guard: do not tell the sink an unchanged value
      act[state.mode](value);                                                                 // I  tell the sink
    }
    return { ...state, [state.mode]: value };                                                 // P  write the child's state back
  },
  surface: (state) => ({ strip: { type: "text", text: `${state.mode}\n${String(state[state.mode])}` } }), // I  the slice shows mode and value
});
```

12 scrutinized lines: 8 intent, 4 plumbing. The mode mechanism itself (press flips, the dial turns the active level) is the five lines from `if (event.type === "press")` to the write-back, and three of those five are plumbing. Against the design's "about five lines": the count is met only if the whole flow is not counted, and even then the plumbing share is 60 %.

**After the bend** (`src/flows/av-dial-2.ts`, the runtime holds the levels):

```ts
const level = (start: number) =>
  defineReducer({
    actions: ["set"],                                                                         // I  it has a sink
    initialState: start,                                                                      // I  where it starts
    onEvent: (value, event, act) => {
      if (event.type !== "rotate") return value;                                              // P  ignore what is not a turn
      const next = Math.max(0, Math.min(100, value + event.ticks));                           // I  0..100, one per tick
      act.set(next);                                                                          // I  tell the sink
      return next;
    },
  });
export const avDial2 = defineFlow({
  children: { volume: level(50), brightness: level(80) },                                     // I  the two levels
  initialState: "volume" as "volume" | "brightness",                                          // I  which one the dial turns
  onEvent: (mode, event) => (event.type === "press" ? (mode === "volume" ? "brightness" : "volume") : mode), // I  a press flips it
  route: (mode) => mode,                                                                      // I  the dial turns the active one
  surface: (mode, levels) => ({ strip: { type: "text", text: `${mode}\n${String(levels[mode])}` } }), // I  the slice shows mode and value
});
```

The mode flow: 5 scrutinized lines, 5 intent. The level: 5 scrutinized lines, 4 intent, 1 plumbing, and it is a reducer any deck with a dial will write (`level({ from: 50, min: 0, max: 100 })`), so it belongs in core; with it shipped, the dial is five lines of intent and nothing else. The layout line for it is one line of intent: `{ flow: avDial2, dial: 1, actions: { volume: { set: setVolume }, brightness: { set: setBrightness } } }`.

### Flow two: the cascade, line by line

`src/flows/task-cascade.ts`:

```ts
interface Task { readonly id: string; readonly title: string }                               // P  declared here and in the source: a flow may not import a source, even for a type
export const taskCascade = defineFlow({
  accepts: { tasks: "string" },                                                               // I  what it reads (the shape is the fake: a list has no shape)
  actions: ["complete"],                                                                      // I  the action it fires
  initialState: { tasks: [] as readonly Task[], open: false },                                // I  no tasks, closed
  onEvent: (state, event, act) => {
    if (event.type === "data") {                                                              // I  the list arrives
      return { ...state, tasks: JSON.parse(event.data.tasks) as Task[] };                     // P  unpack the fake
    }
    if (event.type !== "tap") {                                                               // P  nothing else is input here
      return state;
    }
    if (event.key === "count") {                                                              // I  the count key
      return { ...state, open: state.tasks.length > 0 };                                      // I  opens, if there is anything to show
    }
    if (event.key === "back") {                                                               // I  the back key
      return { ...state, open: false };                                                       // I  closes
    }
    act.complete(event.key);                                                                  // I  a task key completes its task
    const tasks = state.tasks.filter((task) => task.id !== event.key);                        // I  and the task goes
    return { tasks, open: tasks.length > 0 };                                                 // I  the last one going closes
  },
  surface: ({ tasks, open }) => ({
    keys: [
      { at: { row: 0, column: 0 }, key: "count", show: { type: "text", text: `${String(tasks.length)} tasks` } }, // I  the count key, always
      ...(open                                                                                // I  when open,
        ? [
            { at: { row: 1, column: 0 }, key: "back", show: { type: "text" as const, text: "← back" } },          // I  a back key
            ...tasks.map((task, index) => ({ at: { row: 1, column: index + 1 }, key: task.id, show: { type: "text" as const, text: task.title } })), // I  one key per task
          ]
        : []),
    ],
  }),
});
```

18 scrutinized lines: 15 intent, 3 plumbing (the duplicated type, the JSON unpack, the not-a-tap guard). The first two are the source base's fault; the third is the shape's: a flow has to say which events it ignores. The layout lines are all intent:

```ts
{ flow: taskCascade, region: { rows: [0, 1], columns: [4, 8] }, source: taskList, actions: { complete: completeTask } },
```

"Intact" cost the author nothing: no line of either flow or the layout mentions the counter, the toggle or the attention key under the row, and the screenshots show them come back as `2`, `on` and the pulsing bell. It cost the runtime an overlay (bend 8).

### What the framework lacks, in the order it hurt

1. **A reducer shape with an output besides state.** Nothing could be written until `defineFlow`, an event union and a recorded `act` existed (`flow.ts`). The action channel is the piece the design does not describe; the recording proxy keeps `onEvent` a function of its arguments and lets replay run with a recorder.
2. **Dial input and a strip frame, in core's events and in the simulator.** `rotate` and `press` events, `rotate`/`pressDial`/`displayedSlice` on the model, a clickable knob with a wheel and arrows, a slice that shows text. Experiment 03 says what the device sends: batched signed ticks on a 50 ms grid, `dialDown`/`dialUp` with nothing between, taps with a position; the spike models one tick per click and a press as one event.
3. **Flows on the layout, a region, and an overlay that keeps covered keys mounted.** Without the overlay, giving the row back would have remounted the counter at zero.
4. **A list in a source's data.** `DataShape` is scalars and nested records; a cascade is a list. The JSON-string fake is the one line of the cascade a reader would stop on and not understand.
5. **A flow's source binding.** `bindSources` is keyed by key placement; a flow's source is bound beside it, and a supplied mock for it must be kept away from `bindSources` or it is refused as a stray.
6. **Freshness for flows.** The live button's stale mark has no counterpart; the cascade would show a count the source stopped delivering as if current.
7. **Child reducers in the runtime** (bend 3), and a shipped `level`.

### Composition with locality: where it held, where it broke

Held:
- The cascade never names, imports or reaches into the keys under its row; the layout does not say the row has keys under it. Locality between a flow and the deck around it is entirely the runtime's.
- In the second shape, the parent sees a level only through `levels[mode]` (its state) and the route it chose; the level sees only rotate events and its own sink, and does not know whether it is the volume or the brightness.
- A flow sees its own keys only as identities it chose; where on the deck they are is the layout's region.

Broke, or had to be decided:
- In the first shape the parent forwarded, guarded and wrote back the child's state by hand: three plumbing lines and a parent that knows the child's event type (`rotate`) to know whether the value can have changed. This is the design's own description of composition and it is the line that goes over budget.
- A parent cannot see a child's events, and a child cannot be kept from an event the parent routes to it; both see the same event, child first. The level ignores `press` on its own. Whether a parent should see "the child changed" as an event, Elm-style, was not needed by either flow and was not built.
- The region is one rectangle, so the cascade's permanent key lives inside the region it borrows, and the flow names it at every step. A reader can mistake the count key for a borrowed one.
- Freshness and failures stop at the flow; the flow has no way to say what stale looks like.

### What the next ticket should keep

- A flow as a reducer plus a pure `surface(state)`: keys as (relative position, identity, frame) and a strip frame. Every line of the cascade's `surface` was intent.
- One event union including data; `tap` carrying the flow's own key identity.
- Actions by name, bound to sinks at the layout, fired through a recorded `act`; nested binding for a child's sinks.
- Relative placement in a layout-given region; the runtime keeping covered keys mounted and fed.
- Child reducers held by the runtime with a `route`, and `children` handed to `onEvent` and `surface`. This is what made the five lines.

### What the next ticket should design differently

- Decide event locality on purpose: whether a routed event stops at the child, whether a parent hears a child's state change as an event, and whether a child can emit an event upward. The spike's "child first, then parent, same event" worked for one level and one mode and will not be enough for the OmniFocus cascade's task keys if they become buttons with their own state.
- Separate a flow's home slot (the key that is always there) from the region it borrows, or let a flow own a key placement in `keys` and borrow a region in `flows`.
- Give `DataShape` a list of records; make the source base's schema and mock generate them. The cascade's one unreadable line goes away and the type is declared once, in the source, and reaches the flow through `accepts`.
- Hand a flow the same `Freshness` a button gets, per source, in `surface`.
- Ship `level` (and the toggle-as-reducer, counter-as-reducer family) in core so a dial mode never writes the clamp.
- Make the frame types infer through spreads and `.map` without `as const`, or give `surface` a builder.
- Decide what a key inside a flow's surface may be: a frame (as here) or a mounted child button with its own state; the latter is what "a flow is a reducer that composes others" suggests and was not exercised.
- Rate: a sink is told on every tick; at the device's rate (up to seven ticks per 50 ms event, about 190 ticks/s) a real volume sink is hammered. Either `act` coalesces, or time stays outside and the layout binds a debounced sink. Related to press gestures (ticket 8): the spike's `press` is a click; the device delivers down and up.

### What the spike shows the simulator getting wrong

- A cleared key disappears at once while a drawn key waits its turn in the image FIFO (the spike's `clear` deletes the frame directly). On the device a blank is one more image in the queue. Screenshots taken mid-delivery show a row with its last key gone and its middle keys not yet redrawn.
- The strip slice is DOM text, drawn outside the image path, so the strip's share of the device's image budget (experiment 01: the same FIFO, about 10 fps over 42 slots) is not modelled, and a strip frame that is not text would not show.
- The dial has no down and up, no 50 ms grid and no tick batching; a turn is always one tick. A flow that reads `ticks` as a speed is untested here.
- An effect under a borrowed region restarts from time zero when the region is given back. The device would do the same (the plugin sends a new image), so this is right for the deck and wrong for a reader who expects the pulse to carry on.

## Evidence

Screenshots of the simulator in the browser (800 px wide, the viewer at 1700 px scaled to the pane), in `findings/06-ui-state-spike/`:

- [01](06-ui-state-spike/01-dial-volume-55-cascade-closed.jpg) — dial 0 after four turns right, a press, two turns left, a press, one turn right: the slice reads `volume 55`; the count key reads `4 tasks`; the counter, toggle and bell under the row.
- [02](06-ui-state-spike/02-cascade-open-four-tasks.jpg) — the count key pressed: `← back` and four task keys over the row.
- [03](06-ui-state-spike/03-row-given-back-keys-intact.jpg) — `Pay rent` completed and the back key pressed: `3 tasks`, and the row shows `2`, `on` and the bell again (the counter had been tapped twice and the toggle once before the row was borrowed).
- [04](06-ui-state-spike/04-dial-brightness-78-cascade-reopened.jpg) — dial 0 pressed again: `brightness 78`; the cascade reopened with three tasks.
- [05](06-ui-state-spike/05-two-tasks-left.jpg) — two more completed from the deck.
- [06](06-ui-state-spike/06-last-task-gone-row-returned.jpg) — the last task completed: `0 tasks`, the row given back by the flow itself, state intact.
- [07](06-ui-state-spike/07-strip-both-dial-shapes.png) — the strip with dial 0 (first shape) and dial 1 (second shape) side by side after the same gestures on dial 1.

The mock sinks' console log over the session, in order: `volume 51 52 53 54`, `brightness 79 78`, `volume 55`, `complete t1 t2 t3 t4`, then on dial 1 `volume 51 52 53`, `brightness 79 78`. Code and the working log: branch `claude/ticket-12-ui-state-spike-05a83c`, `examples/sample-deck/spike/CANDIDATE.md` and `BENDS.md`, `examples/sample-deck/src/flows/`, `test/av-dial.test.ts`, `test/task-cascade.test.ts`.

## Surprises

- The design's own account of composition (the parent holds and forwards) is what breaks the five-line target; the target is reached by moving that work into the runtime, which the design's "composition with locality" allows but does not say.
- The layer check (ticket 11) bit on the first try: a type-only import of `Task` from a source is a violation, which forced the question of where a data type lives. The answer should be the source's shape, which today cannot express a list.
- "Intact" was free for the author and was never in danger from the shape; it was only ever a runtime concern.
- The cascade read best when the task id was the key's identity: one line to complete and remove. A typed identity would lose that unless the type comes from the list itself.
- Both flows' `onEvent` needed a "not my event, return state" line; buttons never do because their input is taps alone.

## Open questions

- Should a parent hear a child's state change as an event (so a mode flow can react to a level reaching its limit), or is reading `children` in `surface` and `onEvent` enough?
- Can a key in a flow's surface host a button with its own state, and if so who holds that state across the flow's steps: the flow, or the runtime by key identity?
- Is `region` the layout's or the flow's to declare? The spike put it in the layout; a flow that needs exactly one row of nine is a fact about the flow.
- How does a dial flow meet the press gestures of ticket 8: is `press` a gesture the framework recognises from down and up, delivered as one event, or two events the flow times?
- How is a sink's rate bounded without time entering state?
