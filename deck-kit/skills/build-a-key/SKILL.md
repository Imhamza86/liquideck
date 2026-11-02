---
name: build-a-key
description: This skill should be used when building an agreed design into a LiquiDeck user project: adding a key, a flow or a source, wiring a key to a source, or binding a press to an action. It gives the walk through the project's layers, in order, from the source to a green `pnpm run check`.
---

# Build a key

A LiquiDeck user project has four places under `src/`, one per layer, and the walk goes through them in order. Each layer is written by the role that owns it and tested on its own; nothing is written outside these places, and `pnpm run check:layers` names any import that crosses a layer.

## 0. Learn the API from what ships

The authoring API is documented in the declaration file `@liquideck/core` ships (`node_modules/@liquideck/core/dist/index.d.ts`), with a doc comment on every symbol; `@liquideck/testing` documents the headless surface and the mock the same way. Read the symbols the step needs before writing it, and read the project's existing files in the same layer for the house style. The project's `README.md` says what each layer is for and what is already there.

## 1. The source (the curator)

`src/sources/<app>.ts`: one client per app with `defineSource`: a name, the shape of its data (the fields the keys will show, with their kinds), a cadence and a fetch. Each action the app offers is a sink: a function exported beside the source in the same file, not a part of `defineSource`, which the layout binds to a key's action. A date is `"date"`, and the fetch returns a `Date`. A field that may be missing ends in `?`, and the fetch says `undefined` for it, never `null`. For a task row whose client types a due date `Date | null`, the shape is `{ tasks: [{ title: "string", "due?": "date" }] }` and the fetch maps each task to `{ title: task.name, due: task.dueDate ?? undefined }`. Convert a client's other forms (an ISO string, `null`) in the fetch only where its published type says they arrive. The framework refuses an invalid `Date` or a missing field the shape did not mark, as it refuses any data outside the shape. A secret the fetch needs, such as an API key, is declared by name, `secrets: ["mactsApiKey"]`, and handed to it, `fetch: ({ secrets }) => …secrets.mactsApiKey`; the client reads no file and no variable for it. Business logic lives here: which tasks count as past due is the client's, not a key's. A failed fetch rejects; the runtime marks the last data stale, so the client never catches its way to a zero. A sink returns its promise and leaves failure to the framework: `export const openOmniFocus = (url: string) => run("open", [url]);`, where `run` is `promisify(execFile)` from Node. A rejection or a throw is reported with the action's name and the key that fired it, so the sink never catches or logs its own failure. Nothing waits for a sink, and it feeds nothing back to the key. Test: `test/<app>.test.ts` drives the client's own logic (which tasks count as past due) on data the test writes, and leaves the shape to the framework: it does not test `mockSource`, the source's name or the mock's failure event. A sink whose body is one call is proven by its key's test in step 5; a sink with real logic is tested through that logic, never by stubbing Node. Nothing touches the real app.

## 2. A flow, if the key has a mode (the designer)

Only when something changes what an input does: a dial that adjusts one thing until pressed and then another, a key that expands into a row of keys and gives it back. `src/flows/<name>.ts` with `defineFlow`: a reducer, its children, the actions it fires by name and payload kind, and a pure `surface`. A value a key shows is not a flow; it is a button.

## 3. The button (the designer)

`src/buttons/<design>.ts`, one design per file, in one of three forms. Write what the design says and nothing else: the colour, the label, the text, what stale looks like, what a press fires. The button names no source and no sink.

A key that shows its source's data and keeps nothing else, such as a count, uses `defineDataButton`. It has no initial state and no copying of data into state. `render` gets the last data, or `undefined` before the first, and writes what each looks like. `onPress` fires actions and returns nothing:

```ts
export const pastDue = defineDataButton({
  accepts: { pastDue: "integer" },
  actions: { open: "string" },
  onPress: (press, act) => { if (press.type === "hold") act.open("past due"); },
  render: (counts, { stale }) => ({
    type: "ring",
    color: "#ff3b30",
    text: counts ? String(counts.pastDue) : "…",
    label: stale ? "past due (stale)" : "past due",
    glow: counts?.pastDue ? 1 : 0,
  }),
});
```

Keys that differ only in data, the field each shows and what is each one's own such as a colour and a label, use `defineDataButtonSet`, in one file named for the design. Each key is named by its field and written as its data; the look is written once and handed the field's value, the freshness and the key's own data:

```ts
export const { pastDue, dueToday, dueSoon } = defineDataButtonSet({
  kind: "integer",
  buttons: {
    pastDue: { color: "#ff3b30", label: "past due" },
    dueToday: { color: "#ff9500", label: "due today" },
    dueSoon: { color: "#ffcc00", label: "due soon" },
  },
  actions: { openForecast: "none" },
  onPress: (_press, act) => act.openForecast(),
  render: (count, { stale }, { color, label }) => ({
    type: "ring",
    color: count ? color : "#8e8e93",
    text: count === undefined ? "…" : String(count),
    label: stale ? `${label} (stale)` : label,
    glow: count ? 1 : 0,
  }),
});
```

Each is placed in the layout on its own, with its own sinks. A press that fires with what is the key's own reads it from the third argument: `onPress: (_press, act, { label }) => act.open(label)`.

When a refresh fails the framework keeps the last data and hands `render` the `stale` flag; it draws no mark of its own, so the stale frame is whatever `render` writes for it, the last data still shown.

An action that carries nothing is declared `"none"` and fired with no argument: `actions: { openForecast: "none" }` and `act.openForecast()`, bound at the layout to a sink that takes nothing. A test sees it fired as `{ action: "openForecast" }`, with no payload. Never invent a payload for it.

A key that shows a date gets a `Date`, and a field marked `?` arrives as `undefined` when the source has none, so `render` says what that looks like: `text: task.due ? task.due.toLocaleDateString() : "no date"`. The compiler refuses a render that reads such a field as always there.

A key that keeps state of its own (a toggle, a step it has reached) uses `defineButton`: its initial state, how an input event changes the state, its actions, and `render` from state and freshness to a frame.

## 4. The layout entry (the designer)

`src/layout.ts`: the key's slot, its button, the source that feeds it (`source:`), and the sink each action reaches (`actions:`), bound to the client's action. A flow is placed on a dial, or on a home key with the region it may borrow. The compiler checks the source against what the button accepts and the sinks against the actions it declares, so a mismatch is an error on the layout line.

## 5. Tests against the mock (both roles, their own layers)

`test/<key>.test.ts` starts the whole layout on the headless deck with the data each source serves, `const deck = await startHeadlessDeck(layout, { data: [serving(omnifocus, { pastDue: 3, dueToday: 5, dueSoon: 7 })] })` from `@liquideck/testing`, and reads each key at once, naming the kind its button renders, `deck.key(pastDue).rendered("ring")`, with no helper and no wait. `serving` types the data by the source's shape, so a wrong field is a compile error. It asserts the render descriptions written by hand from the design: the frame before the first data (`createHeadlessDeck(layout)`, which starts nothing), the frame with data, the frame when the source fails and the data goes stale, what a hold fires. Expected values come from the design, never from running the code and copying what came out.

The mount stands in for everything on its own: every source becomes a quiet `mockSource`, and every sink a recorder that does nothing else, so a test writes no stand-ins by hand and nothing real runs. A source that fails before any data is `failing: [omnifocus]`; one that fails after it is `deck.source(omnifocus).fail("OmniFocus is not running")`, then `await deck.advance(omnifocus.cadenceMs)`. Name a key by its button, `deck.key(pastDue).fired`, and by its slot only when the layout places that button twice. To prove a press whose sink fails, name the sink in `failing: [openOmniFocus]`, `await deck.advance(0)`, and read `deck.key(pastDue).failed`; a recorder never fails otherwise. That is the whole test of a sink whose body is one call. A test reaches a real source or sink only by asking for it by name, `real: [openOmniFocus]`, and never for a real app. A real source that declares a secret is handed a stand-in value, or the one the test supplies, `secrets: { mactsApiKey: "test key" }`; the user's store is read only when handed in, `real: [source], secretStore: userSecrets` with `userSecrets` from `@liquideck/secrets`. On the simulator the same stand-ins come from `createStandIns(layout)`, spread into `createSimulator`.

## 6. `pnpm run check` in the project

Types, the layer check and the tests, green, before anything is said to be done. A failure in `check:layers` is a file in the wrong layer or an import across one, and the fix is to move it, not to widen a rule.

## Throughout

Every line that exists to satisfy the framework rather than to express the design, and would read the same in any deck, is written as short as the API allows and listed in the report: those lines are LiquiDeck's findings, and the user is not told about them, the project is.
