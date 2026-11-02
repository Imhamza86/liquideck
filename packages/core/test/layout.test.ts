/**
 * A layout is plain data: `defineLayout` adds nothing, and a placement erases
 * the button's state and data types so buttons of different kinds sit in one
 * list. What `defineLayout` does check is the binding of a source to a
 * button or a flow (the source's data must carry every field the button or
 * flow accepts) and of sinks to a flow's actions.
 */
import { describe, expect, it } from "vitest";

import { STREAM_DECK_PLUS_XL, defineButton, defineFlow, defineLayout, defineSource, level, placedSlots } from "../src/index.js";
import type { DeckLayout } from "../src/index.js";

const numeric = defineButton({
  initialState: 0,
  onInput: (n) => n + 1,
  render: (n) => ({ type: "text", text: String(n) }),
});

const textual = defineButton({
  initialState: "a",
  onInput: (s) => s + "a",
  render: (s) => ({ type: "text", text: s }),
});

/** A client serving two counts; its fetch is never reached by a layout test. */
const taskCounts = defineSource({
  name: "task-counts",
  shape: { overdue: "integer", dueToday: "integer" },
  fetch: () => Promise.resolve({ overdue: 3, dueToday: 5 }),
});

/** A key that reads one of those counts. */
const overdueCount = defineButton({
  accepts: { overdue: "integer" },
  initialState: 0,
  onInput: (n, event) => (event.type === "data" ? event.data.overdue : n),
  render: (n) => ({ type: "text", text: String(n) }),
});

/** A key that reads a field no client here serves. */
const flaggedCount = defineButton({
  accepts: { flagged: "integer" },
  initialState: 0,
  onInput: (n, event) => (event.type === "data" ? event.data.flagged : n),
  render: (n) => ({ type: "text", text: String(n) }),
});

describe("defineLayout", () => {
  it("returns the layout it was given, so authoring adds no wrapper", () => {
    const layout: DeckLayout = { device: STREAM_DECK_PLUS_XL, keys: [] };
    expect(defineLayout(layout)).toBe(layout);
  });

  it("lists buttons with different state types side by side", () => {
    const layout = defineLayout({
      device: STREAM_DECK_PLUS_XL,
      keys: [
        { slot: { row: 0, column: 0 }, button: numeric },
        { slot: { row: 0, column: 1 }, button: textual },
      ],
    });
    expect(layout.keys.map((placement) => placement.button.render(placement.button.initialState, { stale: false }))).toEqual([
      { type: "text", text: "0" },
      { type: "text", text: "a" },
    ]);
  });

  it("binds a source to a button that accepts a part of the source's data", () => {
    const layout = defineLayout({
      device: STREAM_DECK_PLUS_XL,
      keys: [
        { slot: { row: 0, column: 0 }, button: numeric },
        { slot: { row: 0, column: 1 }, button: overdueCount, source: taskCounts },
      ],
    });
    expect(layout.keys[1]?.source).toBe(taskCounts);
    expect(layout.keys[0]?.source).toBeUndefined();
  });

  it("rejects a source whose data lacks a field the button accepts", () => {
    defineLayout({
      device: STREAM_DECK_PLUS_XL,
      // @ts-expect-error `task-counts` serves no `flagged` field.
      keys: [{ slot: { row: 0, column: 0 }, button: flaggedCount, source: taskCounts }],
    });
  });

  it("rejects a source bound to a button that accepts no data", () => {
    defineLayout({
      device: STREAM_DECK_PLUS_XL,
      // @ts-expect-error The counter declares no `accepts` shape.
      keys: [{ slot: { row: 0, column: 0 }, button: numeric, source: taskCounts }],
    });
  });
});

describe("defineLayout flows", () => {
  const setVolume = (value: number): number => value;
  const setBrightness = (value: number): number => value;
  const startMode = "volume" as "volume" | "brightness";
  const avDial = defineFlow({
    children: { volume: level({ from: 50 }), brightness: level({ from: 80 }) },
    initialState: startMode,
    onEvent: (mode, event) => (event.type === "press" ? (mode === "volume" ? "brightness" : "volume") : mode),
    route: (mode) => mode,
    surface: (mode, levels) => ({ strip: { type: "text", text: `${mode}\n${String(levels[mode])}` } }),
  });

  it("accepts a flow whose every action, its own and its children's, has a sink of the right payload", () => {
    const layout = defineLayout({
      device: STREAM_DECK_PLUS_XL,
      keys: [],
      flows: [{ flow: avDial, dial: 0, actions: { volume: { set: setVolume }, brightness: { set: setBrightness } } }],
    });
    expect(layout.flows).toHaveLength(1);
  });

  it("rejects a flow placement missing a child's sink", () => {
    defineLayout({
      device: STREAM_DECK_PLUS_XL,
      keys: [],
      // @ts-expect-error `brightness.set` has no sink.
      flows: [{ flow: avDial, dial: 0, actions: { volume: { set: setVolume } } }],
    });
  });

  it("rejects a sink that takes the wrong payload", () => {
    defineLayout({
      device: STREAM_DECK_PLUS_XL,
      keys: [],
      // @ts-expect-error `set` carries a number, not a string.
      flows: [{ flow: avDial, dial: 0, actions: { volume: { set: (s: string) => s }, brightness: { set: setBrightness } } }],
    });
  });

  /** A flow on keys that shows a list of tasks. */
  const taskCascade = defineFlow({
    accepts: { tasks: [{ id: "string", title: "string" }] },
    actions: { complete: "string" },
    initialState: { tasks: [] as readonly { readonly id: string; readonly title: string }[] },
    onEvent: (state, event, act) => {
      if (event.type === "data") return { tasks: event.data.tasks };
      if (event.type === "tap" && event.key !== "home") act.complete(event.key);
      return state;
    },
    surface: ({ tasks }) => ({ keys: tasks.map((task, column) => ({ at: { row: 0, column }, key: task.id, show: { type: "text", text: task.title } })) }),
  });
  const taskList = defineSource({
    name: "task-list",
    shape: { tasks: [{ id: "string", title: "string", done: "boolean" }] },
    fetch: () => Promise.resolve({ tasks: [] }),
  });
  const complete = (id: string): string => id;
  const home = { row: 1, column: 3 };
  const region = { from: { row: 1, column: 4 }, to: { row: 1, column: 8 } };

  it("accepts a flow on a home key and region, fed from a source serving what it accepts", () => {
    const layout = defineLayout({
      device: STREAM_DECK_PLUS_XL,
      keys: [],
      flows: [{ flow: taskCascade, home, region, source: taskList, actions: { complete } }],
    });
    expect(layout.flows?.[0]).toMatchObject({ home, region });
  });

  it("rejects a source whose list items lack a field the flow's items need", () => {
    const bareList = defineSource({ name: "bare", shape: { tasks: [{ id: "string" }] }, fetch: () => Promise.resolve({ tasks: [] }) });
    defineLayout({
      device: STREAM_DECK_PLUS_XL,
      keys: [],
      // @ts-expect-error `bare` serves tasks with no `title`.
      flows: [{ flow: taskCascade, home, region, source: bareList, actions: { complete } }],
    });
  });

  it("rejects a source bound to a flow that accepts no data", () => {
    defineLayout({
      device: STREAM_DECK_PLUS_XL,
      keys: [],
      // @ts-expect-error The dial declares no `accepts` shape.
      flows: [{ flow: avDial, dial: 0, source: taskList, actions: { volume: { set: setVolume }, brightness: { set: setBrightness } } }],
    });
  });

  it("rejects a flow on keys missing a sink", () => {
    defineLayout({
      device: STREAM_DECK_PLUS_XL,
      keys: [],
      // @ts-expect-error `complete` has no sink.
      flows: [{ flow: taskCascade, home, region, source: taskList, actions: {} }],
    });
  });

  it("lists every slot the layout uses once, keys and flows' homes and regions, in reading order", () => {
    const layout = defineLayout({
      device: STREAM_DECK_PLUS_XL,
      keys: [
        { slot: { row: 1, column: 5 }, button: numeric },
        { slot: { row: 0, column: 8 }, button: numeric },
      ],
      flows: [
        { flow: avDial, dial: 0, actions: { volume: { set: setVolume }, brightness: { set: setBrightness } } },
        { flow: taskCascade, home, region: { from: { row: 1, column: 4 }, to: { row: 1, column: 6 } }, source: taskList, actions: { complete } },
      ],
    });
    // Row 0 first; then row 1's home at column 3 and region columns 4 to 6, the key at column 5 once.
    expect(placedSlots(layout)).toEqual([
      { row: 0, column: 8 },
      { row: 1, column: 3 },
      { row: 1, column: 4 },
      { row: 1, column: 5 },
      { row: 1, column: 6 },
    ]);
  });

  it("accepts a layout with no flows, as every layout before dials was", () => {
    const layout = defineLayout({ device: STREAM_DECK_PLUS_XL, keys: [] });
    expect(layout.flows).toBeUndefined();
  });
});

describe("defineLayout key actions", () => {
  const openApp = (state: string): string => state;
  /** A key that opens its app on a hold. */
  const opener = defineButton({
    actions: { open: "string" },
    initialState: 0,
    onInput: (n, event, act) => {
      if (event.type === "hold") act.open("past due");
      return n;
    },
    render: (n) => ({ type: "text", text: String(n) }),
  });

  it("accepts a button whose every action has a sink of the right payload", () => {
    const layout = defineLayout({
      device: STREAM_DECK_PLUS_XL,
      keys: [{ slot: { row: 0, column: 0 }, button: opener, actions: { open: openApp } }],
    });
    expect(layout.keys).toHaveLength(1);
  });

  it("checks the sinks of a key that is also fed from a source", () => {
    const fedOpener = defineButton({
      accepts: { overdue: "integer" },
      actions: { open: "string" },
      initialState: 0,
      onInput: (n, event, act) => {
        if (event.type === "hold") act.open("overdue");
        return event.type === "data" ? event.data.overdue : n;
      },
      render: (n) => ({ type: "text", text: String(n) }),
    });
    const layout = defineLayout({
      device: STREAM_DECK_PLUS_XL,
      keys: [{ slot: { row: 0, column: 0 }, button: fedOpener, source: taskCounts, actions: { open: openApp } }],
    });
    expect(layout.keys).toHaveLength(1);
    defineLayout({
      device: STREAM_DECK_PLUS_XL,
      // @ts-expect-error `open` has no sink.
      keys: [{ slot: { row: 0, column: 0 }, button: fedOpener, source: taskCounts }],
    });
  });

  it("rejects a key placement missing a sink", () => {
    defineLayout({
      device: STREAM_DECK_PLUS_XL,
      // @ts-expect-error `open` has no sink.
      keys: [{ slot: { row: 0, column: 0 }, button: opener }],
    });
  });

  it("rejects a sink that takes the wrong payload", () => {
    defineLayout({
      device: STREAM_DECK_PLUS_XL,
      // @ts-expect-error `open` carries a string, not a number.
      keys: [{ slot: { row: 0, column: 0 }, button: opener, actions: { open: (n: number) => n } }],
    });
  });

  it("leaves a key that fires no action unchecked, with or without sinks written", () => {
    const layout = defineLayout({
      device: STREAM_DECK_PLUS_XL,
      keys: [{ slot: { row: 0, column: 0 }, button: numeric }],
    });
    expect(layout.keys).toHaveLength(1);
  });
});
