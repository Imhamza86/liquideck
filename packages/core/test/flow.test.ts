/**
 * Flows: a reducer with actions, children and a surface, mounted as a live
 * flow a surface drives with dial events. The shape follows the UI state
 * spike's account (`findings/06-ui-state-spike.md`): the routed child reduces
 * first, the flow's own `onEvent` sees the same event with the child's new
 * state, and actions fired through `act` reach their sinks only once the
 * reduce is over. Dial events are shaped as the device reports them
 * (`findings/03-dials-and-touch-strip.md`): signed ticks, batched.
 */
import { describe, expect, it } from "vitest";

import { HOME_KEY, createFlow, defineFlow, defineReducer, level } from "../src/index.js";
import type { ActionShape, Children, FlowDefinition } from "../src/index.js";

/** Every action a flow fired, as a dotted name and its payload. */
interface Fired {
  readonly action: string;
  readonly payload: unknown;
}

/**
 * Sinks for a flow with `volume` and `brightness` levels that record every
 * call in order.
 */
function recordingSinks(fired: Fired[]) {
  return {
    volume: {
      set: (payload: number) => {
        fired.push({ action: "volume.set", payload });
      },
    },
    brightness: {
      set: (payload: number) => {
        fired.push({ action: "brightness.set", payload });
      },
    },
  };
}

/** Which level the dial turns. */
type Mode = "volume" | "brightness";

/** The mode the dial starts on, widened so the flow's state is either mode. */
const startMode = "volume" as Mode;

/** The mode-switching dial as the spike wrote it. */
const avDial = defineFlow({
  children: { volume: level({ from: 50 }), brightness: level({ from: 80 }) },
  initialState: startMode,
  onEvent: (mode, event) => (event.type === "press" ? (mode === "volume" ? "brightness" : "volume") : mode),
  route: (mode) => mode,
  surface: (mode, levels) => ({ strip: { type: "text", text: `${mode}\n${String(levels[mode])}` } }),
});

describe("defineFlow", () => {
  it("returns the definition it was given, so authoring adds no wrapper", () => {
    const definition = { initialState: 0, onEvent: (n: number) => n, surface: () => ({}) };
    expect(defineFlow(definition)).toBe(definition);
  });

  it("types act by the declared actions and their payload kinds", () => {
    defineFlow({
      actions: { set: "number", name: "string" },
      initialState: 0,
      onEvent: (n, event, act) => {
        act.set(n);
        act.name("x");
        // @ts-expect-error `set` carries a number.
        act.set("x");
        return event.type === "rotate" ? n + event.ticks : n;
      },
      surface: () => ({}),
    });
  });

  it("gives a flow with no `accepts` shape the dial's events alone", () => {
    defineFlow({
      initialState: 0,
      onEvent: (n, event) => {
        // @ts-expect-error A flow that accepts no data never sees a data event.
        if (event.type === "data") return n;
        return n;
      },
      surface: () => ({}),
    });
  });

  it("types a data event by the `accepts` shape", () => {
    const shown = defineFlow({
      accepts: { overdue: "integer" },
      initialState: 0,
      onEvent: (n, event) => (event.type === "data" ? event.data.overdue : n),
      surface: (n) => ({ strip: { type: "text", text: String(n) } }),
    });
    const flow = createFlow(shown);
    expect(flow.deliver({ type: "data", data: { overdue: 3 } })).toEqual({ strip: { type: "text", text: "3" } });
  });

  it("types the children's states for onEvent, route and surface", () => {
    defineFlow({
      children: { volume: level({ from: 50 }) },
      initialState: "volume" as const,
      onEvent: (mode, _event, _act, levels) => {
        const v: number = levels.volume;
        return v > 0 ? mode : mode;
      },
      // @ts-expect-error Only a child's name can be routed to.
      route: () => "brightness",
      surface: () => ({}),
    });
  });
});

describe("createFlow", () => {
  it("starts in the initial state with every child at its initial state", () => {
    const flow = createFlow(avDial, recordingSinks([]));
    expect(flow.surface()).toEqual({ strip: { type: "text", text: "volume\n50" } });
  });

  it("routes a turn to the child the mode names and the parent sees the child's new state", () => {
    const flow = createFlow(avDial, recordingSinks([]));
    expect(flow.deliver({ type: "rotate", ticks: 3 })).toEqual({ strip: { type: "text", text: "volume\n53" } });
  });

  it("switches mode on press and routes the next turn to the other child", () => {
    const flow = createFlow(avDial, recordingSinks([]));
    expect(flow.deliver({ type: "press" })).toEqual({ strip: { type: "text", text: "brightness\n80" } });
    expect(flow.deliver({ type: "rotate", ticks: -5 })).toEqual({ strip: { type: "text", text: "brightness\n75" } });
    expect(flow.deliver({ type: "press" })).toEqual({ strip: { type: "text", text: "volume\n50" } });
  });

  it("fires a child's actions through the sinks bound under the child's name", () => {
    const fired: Fired[] = [];
    const flow = createFlow(avDial, recordingSinks(fired));
    flow.deliver({ type: "rotate", ticks: 2 });
    flow.deliver({ type: "press" });
    flow.deliver({ type: "rotate", ticks: -1 });
    expect(fired).toEqual([
      { action: "volume.set", payload: 52 },
      { action: "brightness.set", payload: 79 },
    ]);
  });

  it("performs recorded actions only after the reduce, in the order fired", () => {
    const order: string[] = [];
    const twice = defineFlow({
      actions: { first: "number", second: "string" },
      initialState: 0,
      onEvent: (n, _event, act) => {
        act.first(n);
        order.push("reduced");
        act.second("b");
        return n + 1;
      },
      surface: () => ({}),
    });
    const flow = createFlow(twice, {
      first: (n: number) => {
        order.push(`first ${String(n)}`);
      },
      second: (s: string) => {
        order.push(`second ${s}`);
      },
    });
    flow.deliver({ type: "press" });
    expect(order).toEqual(["reduced", "first 0", "second b"]);
  });

  it("fires nothing and changes nothing when a reducer throws", () => {
    const fired: Fired[] = [];
    const fragile = defineFlow({
      children: { volume: level({ from: 50 }) },
      initialState: 0,
      onEvent: (n, event) => {
        if (event.type === "rotate") throw new Error("no");
        return n;
      },
      route: () => "volume",
      surface: (_n, levels) => ({ strip: { type: "text", text: String(levels.volume) } }),
    });
    const flow = createFlow(fragile, { volume: recordingSinks(fired).volume });
    expect(() => flow.deliver({ type: "rotate", ticks: 1 })).toThrow("no");
    expect(fired).toEqual([]);
    expect(flow.surface()).toEqual({ strip: { type: "text", text: "50" } });
  });

  it("keeps data for the flow alone, routing none of it to a child", () => {
    const fired: Fired[] = [];
    const counted = defineFlow({
      accepts: { overdue: "integer" },
      children: { volume: level({ from: 50 }) },
      initialState: 0,
      onEvent: (n, event) => (event.type === "data" ? event.data.overdue : n),
      route: () => "volume",
      surface: (n, levels) => ({ strip: { type: "text", text: `${String(n)}/${String(levels.volume)}` } }),
    });
    const flow = createFlow(counted, { volume: recordingSinks(fired).volume });
    expect(flow.deliver({ type: "data", data: { overdue: 4 } })).toEqual({ strip: { type: "text", text: "4/50" } });
    expect(fired).toEqual([]);
  });

  it("refuses to mount when a declared action has no sink", () => {
    expect(() => createFlow(avDial, { volume: recordingSinks([]).volume })).toThrow(/brightness\.set/);
  });

  it("refuses to mount when a sink is bound to an action nothing declares", () => {
    expect(() => createFlow(avDial, { ...recordingSinks([]), extra: () => undefined })).toThrow(/"extra"/);
  });

  it("holds each mounted flow's state apart", () => {
    const a = createFlow(avDial, recordingSinks([]));
    const b = createFlow(avDial, recordingSinks([]));
    a.deliver({ type: "press" });
    expect(a.surface()).toEqual({ strip: { type: "text", text: "brightness\n80" } });
    expect(b.surface()).toEqual({ strip: { type: "text", text: "volume\n50" } });
  });

  it("accepts a definition whose types are erased, as a layout holds it", () => {
    const erased: FlowDefinition<unknown, unknown, ActionShape, Children> = avDial;
    expect(createFlow(erased, recordingSinks([])).surface()).toEqual({ strip: { type: "text", text: "volume\n50" } });
  });
});

describe("createFlow on keys", () => {
  /** What one open task looks like to the cascade under test. */
  interface Task {
    readonly id: string;
    readonly title: string;
  }
  /** Closed, or open with the task row showing. */
  interface Cascade {
    readonly tasks: readonly Task[];
    readonly open: boolean;
  }
  const closed: Cascade = { tasks: [], open: false };
  /** A one-step cascade: home toggles the row, a task key completes the task. */
  const cascade = defineFlow({
    accepts: { tasks: [{ id: "string", title: "string" }] },
    actions: { complete: "string" },
    initialState: closed,
    onEvent: (state, event, act) => {
      if (event.type === "data") return { ...state, tasks: event.data.tasks };
      if (event.type !== "tap") return state;
      if (event.key === "home") return { ...state, open: !state.open };
      act.complete(event.key);
      return { tasks: state.tasks.filter((task) => task.id !== event.key), open: false };
    },
    surface: ({ tasks, open }, _children, { stale }) => ({
      home: { type: "text", text: `${String(tasks.length)}${stale ? " stale" : ""}` },
      keys: open ? tasks.map((task, column) => ({ at: { row: 0, column }, key: task.id, show: { type: "text", text: task.title } })) : [],
    }),
  });
  const twoTasks = { type: "data", data: { tasks: [{ id: "t1", title: "Pay rent" }, { id: "t2", title: "Call mum" }] } } as const;

  it("hears a tap by the key's name and shows keys at positions inside its region", () => {
    const flow = createFlow(cascade, { complete: () => undefined });
    flow.deliver(twoTasks);
    expect(flow.deliver({ type: "tap", key: "home" })).toEqual({
      home: { type: "text", text: "2" },
      keys: [
        { at: { row: 0, column: 0 }, key: "t1", show: { type: "text", text: "Pay rent" } },
        { at: { row: 0, column: 1 }, key: "t2", show: { type: "text", text: "Call mum" } },
      ],
    });
  });

  it("fires an action with the tapped key's name as the flow wrote it", () => {
    const completed: string[] = [];
    const flow = createFlow(cascade, {
      complete: (id: string) => {
        completed.push(id);
      },
    });
    flow.deliver(twoTasks);
    flow.deliver({ type: "tap", key: "home" });
    expect(flow.deliver({ type: "tap", key: "t2" })).toEqual({ home: { type: "text", text: "1" }, keys: [] });
    expect(completed).toEqual(["t2"]);
  });

  it("types a tap's key as a string, and names the home key by HOME_KEY", () => {
    expect(HOME_KEY).toBe("home");
    defineFlow({
      initialState: "",
      onEvent: (s, event) => (event.type === "tap" ? event.key : s),
      surface: () => ({}),
    });
  });

  it("marks the data stale on a source failure and fresh again on the next data", () => {
    const flow = createFlow(cascade, { complete: () => undefined });
    flow.deliver(twoTasks);
    expect(flow.deliver({ type: "failure", message: "offline" })).toEqual({ home: { type: "text", text: "2 stale" }, keys: [] });
    expect(flow.deliver(twoTasks)).toEqual({ home: { type: "text", text: "2" }, keys: [] });
  });

  it("marks nothing stale when a failure comes before any data, since there is nothing to keep", () => {
    const flow = createFlow(cascade, { complete: () => undefined });
    expect(flow.deliver({ type: "failure", message: "offline" })).toEqual({ home: { type: "text", text: "0" }, keys: [] });
  });

  it("never hands a failure to onEvent", () => {
    const seen: string[] = [];
    const watching = defineFlow({
      accepts: { n: "integer" },
      initialState: 0,
      onEvent: (n, event) => {
        seen.push(event.type);
        return n;
      },
      surface: () => ({}),
    });
    const flow = createFlow(watching);
    flow.deliver({ type: "failure", message: "offline" });
    flow.deliver({ type: "data", data: { n: 1 } });
    expect(seen).toEqual(["data"]);
  });

  it("routes a tap to a child like a dial's events", () => {
    const taps: string[] = [];
    const tapCounter = defineReducer({
      initialState: 0,
      onEvent: (n, event) => {
        if (event.type === "tap") {
          taps.push(event.key);
          return n + 1;
        }
        return n;
      },
    });
    const parent = defineFlow({
      children: { taps: tapCounter },
      initialState: null,
      onEvent: (state) => state,
      route: () => "taps",
      surface: (_state, children) => ({ home: { type: "text", text: String(children.taps) } }),
    });
    const flow = createFlow(parent, { taps: {} });
    expect(flow.deliver({ type: "tap", key: "x" })).toEqual({ home: { type: "text", text: "1" } });
    expect(taps).toEqual(["x"]);
  });
});

describe("defineReducer", () => {
  it("returns the reducer it was given", () => {
    const reducer = { initialState: 0, onEvent: (n: number) => n };
    expect(defineReducer(reducer)).toBe(reducer);
  });
});

describe("level", () => {
  /** A level mounted alone under a flow that routes everything to it. */
  function mount(options: Parameters<typeof level>[0]) {
    const fired: number[] = [];
    const alone = defineFlow({
      children: { it: level(options) },
      initialState: null,
      onEvent: (state) => state,
      route: () => "it",
      surface: (_state, levels) => ({ strip: { type: "text", text: String(levels.it) } }),
    });
    const flow = createFlow(alone, {
      it: {
        set: (value: number) => {
          fired.push(value);
        },
      },
    });
    return { flow, fired };
  }

  it("moves by the turn's ticks, so a batched turn moves the whole way at once", () => {
    const { flow, fired } = mount({ from: 50 });
    expect(flow.deliver({ type: "rotate", ticks: 7 })).toEqual({ strip: { type: "text", text: "57" } });
    expect(flow.deliver({ type: "rotate", ticks: -2 })).toEqual({ strip: { type: "text", text: "55" } });
    expect(fired).toEqual([57, 55]);
  });

  it("clamps to its bounds, zero to a hundred unless given", () => {
    const { flow } = mount({ from: 99 });
    expect(flow.deliver({ type: "rotate", ticks: 5 })).toEqual({ strip: { type: "text", text: "100" } });
    expect(flow.deliver({ type: "rotate", ticks: -200 })).toEqual({ strip: { type: "text", text: "0" } });
    const bounded = mount({ from: 0, min: -10, max: 10 });
    expect(bounded.flow.deliver({ type: "rotate", ticks: -20 })).toEqual({ strip: { type: "text", text: "-10" } });
  });

  it("fires set only when a turn changes the value", () => {
    const { flow, fired } = mount({ from: 100 });
    flow.deliver({ type: "rotate", ticks: 3 });
    flow.deliver({ type: "press" });
    expect(fired).toEqual([]);
    flow.deliver({ type: "rotate", ticks: -1 });
    expect(fired).toEqual([99]);
  });

  it("starts within its bounds even when asked to start outside them", () => {
    const { flow } = mount({ from: 500 });
    expect(flow.surface()).toEqual({ strip: { type: "text", text: "100" } });
  });
});
