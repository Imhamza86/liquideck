/**
 * The deck model: slots host buttons, a press measured on the clock becomes
 * a tap or a hold, and what a key shows is what the FIFO has delivered to
 * it, not what the button last emitted. A key fed from a source is fed by
 * the model's own polling: the source is refreshed at the first tick and
 * once per cadence after that.
 */
import {
  DEFAULT_CADENCE_MS,
  KEY_IMAGE_MS,
  LONG_PRESS_MS,
  STREAM_DECK_PLUS_XL,
  createSource,
  defineButton,
  defineEffect,
  defineFlow,
  defineLayout,
  defineSource,
  level,
} from "@liquideck/core";
import type { InputEvent, KeyPlacement, SecretStore, Source } from "@liquideck/core";
import { describe, expect, it } from "vitest";

import { createSimulator } from "../src/index.js";
import { createDevSimulator } from "../src/simulator.js";

/** The secret store the dev-run tests hand in: their layouts' sources declare no secrets, so nothing is ever read from it. */
const nothingStored: SecretStore = { read: () => Promise.resolve(undefined), howToStore: () => "" };

/** A button that shows every event it has received, as text. */
const recorder = defineButton({
  initialState: [] as readonly InputEvent[],
  onInput: (seen, event) => [...seen, event],
  render: (seen) => ({ type: "text", text: seen.map((event) => event.type).join(",") }),
});

/** An effect whose text is the whole milliseconds since it started. */
const ticker = defineEffect({
  name: "ticker",
  frame: (_params: Record<string, never>, timeMs) => ({ type: "text", text: String(Math.floor(timeMs)) }),
});

/** A button that always shows the ticker effect. */
const animated = defineButton({
  initialState: null,
  onInput: (state) => state,
  render: () => ({ type: "effect", effect: ticker, params: {} }),
});

/** A client serving one count, and a key that shows it. */
const taskCounts = defineSource({
  name: "task-counts",
  shape: { overdue: "integer" },
  fetch: () => Promise.resolve({ overdue: 7 }),
});
const overdueCount = defineButton({
  accepts: { overdue: "integer" },
  initialState: "?",
  onInput: (shown, event) => (event.type === "data" ? String(event.data.overdue) : shown),
  render: (shown, { stale }) => ({ type: "text", text: `${shown}${stale ? "!" : ""}` }),
});

/** A button that opens a target on a hold and shows nothing in particular. */
const opener = defineButton({
  actions: { open: "string" },
  initialState: null,
  onInput: (state, event, act) => {
    if (event.type === "hold") act.open("inbox");
    return state;
  },
  render: () => ({ type: "text", text: "open" }),
});

/** Everything a source emits from now on, so a test can see what the model's own refreshes delivered. */
function heard(source: Source<unknown>): unknown[] {
  const events: unknown[] = [];
  source.subscribe((event) => events.push(event));
  return events;
}

/** A simulated + XL on a clock the test moves by hand, with the given keys and sources. */
function plusXl(keys: readonly KeyPlacement[] = [], sources?: readonly Source<unknown>[]) {
  const clock = { now: 0 };
  const simulator = createSimulator({
    layout: { device: STREAM_DECK_PLUS_XL, keys },
    now: () => clock.now,
    ...(sources === undefined ? {} : { sources }),
  });
  return { clock, simulator };
}

const slot = { row: 1, column: 2 };

describe("createSimulator", () => {
  it("shows nothing on a key before anything is placed or delivered", () => {
    const { simulator } = plusXl();
    expect(simulator.device.name).toBe("Stream Deck + XL");
    expect(simulator.displayed(slot)).toBeUndefined();
    expect(simulator.backlog).toBe(0);
    expect(simulator.tick()).toBeUndefined();
  });

  it("mounts every placement in the layout and queues its first render", () => {
    const other = { row: 3, column: 8 };
    const { clock, simulator } = plusXl([
      { slot, button: recorder },
      { slot: other, button: recorder },
    ]);
    expect(simulator.backlog).toBe(2);
    clock.now = 5;
    simulator.tick();
    expect(simulator.displayed(slot)).toEqual({ type: "text", text: "" });
    expect(simulator.displayed(other)).toEqual({ type: "text", text: "" });
  });

  it("refuses a layout that places two buttons on one slot", () => {
    expect(() =>
      plusXl([
        { slot, button: recorder },
        { slot: { row: 1, column: 2 }, button: recorder },
      ]),
    ).toThrow(RangeError);
  });

  it("refuses a layout with a slot outside the key grid", () => {
    expect(() => plusXl([{ slot: { row: 4, column: 0 }, button: recorder }])).toThrow(RangeError);
  });

  it("queues the first render when a button is placed and shows it once delivered", () => {
    const { clock, simulator } = plusXl();
    simulator.place(slot, recorder);
    expect(simulator.backlog).toBe(1);
    expect(simulator.displayed(slot)).toBeUndefined();

    clock.now = 2;
    simulator.tick();
    expect(simulator.displayed(slot)).toEqual({ type: "text", text: "" });
  });

  it("turns a click on a slot into one tap for the button hosted there", () => {
    const { clock, simulator } = plusXl();
    simulator.place(slot, recorder);
    simulator.click(slot);

    clock.now = 10;
    simulator.tick();
    expect(simulator.displayed(slot)).toEqual({ type: "text", text: "tap" });
  });

  it("delivers a click's description one key image time later, not at once", () => {
    const { clock, simulator } = plusXl();
    simulator.place(slot, recorder);
    clock.now = 10;
    simulator.tick();

    simulator.click(slot);
    expect(simulator.displayed(slot)).toEqual({ type: "text", text: "" });
    clock.now = 11;
    expect(simulator.tick()).toBeCloseTo(0.35);
    expect(simulator.displayed(slot)).toEqual({ type: "text", text: "" });
    clock.now = 11.35;
    expect(simulator.tick()).toBeUndefined();
    expect(simulator.displayed(slot)).toEqual({ type: "text", text: "tap" });
  });

  it("tells subscribers only when a tick delivered something", () => {
    const { clock, simulator } = plusXl();
    let notified = 0;
    const unsubscribe = simulator.subscribe(() => {
      notified += 1;
    });
    simulator.place(slot, recorder);
    simulator.tick();
    expect(notified).toBe(0);
    clock.now = 5;
    simulator.tick();
    expect(notified).toBe(1);
    unsubscribe();
    simulator.click(slot);
    clock.now = 10;
    simulator.tick();
    expect(notified).toBe(1);
  });

  it("ignores a click on an empty slot", () => {
    const { clock, simulator } = plusXl();
    simulator.click(slot);
    expect(simulator.backlog).toBe(0);
    clock.now = 5;
    simulator.tick();
    expect(simulator.displayed(slot)).toBeUndefined();
  });

  it("delivers a tap when a key comes up just short of the long-press threshold", () => {
    const { clock, simulator } = plusXl();
    simulator.place(slot, recorder);
    clock.now = 100;
    simulator.down(slot);
    clock.now = 100 + LONG_PRESS_MS - 1;
    simulator.up(slot);
    clock.now += 10;
    simulator.tick();
    expect(simulator.displayed(slot)).toEqual({ type: "text", text: "tap" });
  });

  it("delivers a hold when a key is held for exactly the long-press threshold", () => {
    const { clock, simulator } = plusXl();
    simulator.place(slot, recorder);
    clock.now = 100;
    simulator.down(slot);
    clock.now = 100 + LONG_PRESS_MS;
    simulator.up(slot);
    clock.now += 10;
    simulator.tick();
    expect(simulator.displayed(slot)).toEqual({ type: "text", text: "hold" });
  });

  it("delivers nothing on the way down, only when the key comes up", () => {
    const { clock, simulator } = plusXl();
    simulator.place(slot, recorder);
    clock.now = 10;
    simulator.tick();
    simulator.down(slot);
    clock.now = 20;
    simulator.tick();
    expect(simulator.displayed(slot)).toEqual({ type: "text", text: "" });
    expect(simulator.backlog).toBe(0);
  });

  it("ignores a release with no press before it", () => {
    const { clock, simulator } = plusXl();
    simulator.place(slot, recorder);
    clock.now = 10;
    simulator.tick();
    simulator.up(slot);
    expect(simulator.backlog).toBe(0);
    clock.now = 20;
    simulator.tick();
    expect(simulator.displayed(slot)).toEqual({ type: "text", text: "" });
  });

  it("fires the layout's own sink on the dev run when a button with actions is held", () => {
    const opened: string[] = [];
    const layout = defineLayout({
      device: STREAM_DECK_PLUS_XL,
      keys: [
        {
          slot,
          button: opener,
          actions: {
            open: (target: string) => {
              opened.push(target);
            },
          },
        },
      ],
    });
    const clock = { now: 0 };
    const simulator = createDevSimulator({ layout, now: () => clock.now }, nothingStored);
    simulator.click(slot);
    expect(opened).toEqual([]);
    simulator.down(slot);
    clock.now = LONG_PRESS_MS;
    simulator.up(slot);
    expect(opened).toEqual(["inbox"]);
  });

  it("fires a stand-in supplied for the button's slot in the layout's sink's place", () => {
    const opened: string[] = [];
    const layout = defineLayout({
      device: STREAM_DECK_PLUS_XL,
      keys: [{ slot, button: opener, actions: { open: () => undefined } }],
    });
    const clock = { now: 0 };
    const simulator = createSimulator({
      layout,
      now: () => clock.now,
      actions: [
        {
          slot,
          actions: {
            open: (target: string) => {
              opened.push(target);
            },
          },
        },
      ],
    });
    simulator.down(slot);
    clock.now = LONG_PRESS_MS;
    simulator.up(slot);
    expect(opened).toEqual(["inbox"]);
  });

  it("refuses to place a button that declares actions without sinks for them", () => {
    const { simulator } = plusXl();
    expect(() => {
      simulator.place(slot, opener);
    }).toThrow(RangeError);
    expect(() => {
      simulator.place(slot, opener, { open: () => undefined });
    }).not.toThrow();
  });

  it("keeps the state of each slot's button apart", () => {
    const { clock, simulator } = plusXl();
    const other = { row: 0, column: 0 };
    simulator.place(slot, recorder);
    simulator.place(other, recorder);
    simulator.click(slot);
    clock.now = 10;
    simulator.tick();
    expect(simulator.displayed(slot)).toEqual({ type: "text", text: "tap" });
    expect(simulator.displayed(other)).toEqual({ type: "text", text: "" });
  });

  it("replaces the button when a slot is placed again", () => {
    const { clock, simulator } = plusXl();
    simulator.place(slot, recorder);
    simulator.click(slot);
    simulator.place(slot, recorder);
    clock.now = 10;
    simulator.tick();
    expect(simulator.displayed(slot)).toEqual({ type: "text", text: "" });
  });

  it("refuses a slot outside the device's key grid", () => {
    const { simulator } = plusXl();
    expect(() => {
      simulator.place({ row: 4, column: 0 }, recorder);
    }).toThrow(RangeError);
    expect(() => {
      simulator.place({ row: 0, column: 9 }, recorder);
    }).toThrow(RangeError);
    expect(() => {
      simulator.place({ row: -1, column: 0 }, recorder);
    }).toThrow(RangeError);
    expect(() => {
      simulator.place({ row: 0.5, column: 0 }, recorder);
    }).toThrow(RangeError);
    expect(simulator.backlog).toBe(0);
  });

  it("animates a key showing an effect: new frames arrive at the scheduler's pace", () => {
    const { clock, simulator } = plusXl([{ slot, button: animated }]);
    expect(simulator.isAnimating(slot)).toBe(true);
    const seen: string[] = [];
    for (clock.now = 0; clock.now <= 1000; clock.now += 5) {
      simulator.tick();
      const frame = simulator.displayed(slot);
      if (frame?.type === "text" && seen.at(-1) !== frame.text) {
        seen.push(frame.text);
      }
    }
    expect(seen.length).toBeGreaterThanOrEqual(20);
    expect(seen.length).toBeLessThanOrEqual(22);
    expect(seen.slice(0, 3)).toEqual(["0", "50", "100"]);
    expect(simulator.backlog).toBeLessThanOrEqual(1);
  });

  it("answers false for an empty slot or one outside the grid, with no RangeError", () => {
    const { simulator } = plusXl([{ slot, button: animated }]);
    expect(simulator.isAnimating({ row: 0, column: 0 })).toBe(false);
    expect(simulator.isAnimating({ row: 9, column: 9 })).toBe(false);
  });

  it("asks to be ticked again while a key animates, and not once it is still", () => {
    const { clock, simulator } = plusXl([{ slot, button: animated }]);
    clock.now = 10;
    expect(simulator.tick()).toBeDefined();
    simulator.place(slot, recorder);
    expect(simulator.isAnimating(slot)).toBe(false);
    clock.now = 20;
    expect(simulator.tick()).toBeUndefined();
  });
});

describe("createSimulator with sources", () => {
  it("refreshes a supplied source at the first tick and shows its data once the FIFO delivers it", async () => {
    const standIn = createSource(taskCounts, { log: () => undefined });
    const served = heard(standIn);
    const { clock, simulator } = plusXl([{ slot, button: overdueCount, source: taskCounts }], [standIn]);
    clock.now = 10;
    simulator.tick();
    expect(simulator.displayed(slot)).toEqual({ type: "text", text: "?" });

    await simulator.settled();
    expect(served).toEqual([{ type: "data", data: { overdue: 7 } }]);
    expect(simulator.displayed(slot)).toEqual({ type: "text", text: "?" });
    clock.now = 20;
    simulator.tick();
    expect(simulator.displayed(slot)).toEqual({ type: "text", text: "7" });
  });

  it("refreshes again once the source's cadence has passed, and says how long until then", async () => {
    let fetches = 0;
    const counting = defineSource({
      name: "counting",
      shape: { overdue: "integer" },
      cadenceMs: 1_000,
      fetch: () => {
        fetches += 1;
        return Promise.resolve({ overdue: fetches });
      },
    });
    const standIn = createSource(counting, { log: () => undefined });
    const { clock, simulator } = plusXl([{ slot, button: overdueCount, source: counting }], [standIn]);

    expect(simulator.tick()).toBe(KEY_IMAGE_MS);
    await simulator.settled();
    clock.now = 10;
    expect(simulator.tick()).toBe(990);
    expect(simulator.displayed(slot)).toEqual({ type: "text", text: "1" });

    clock.now = 999;
    simulator.tick();
    await simulator.settled();
    expect(fetches).toBe(1);
    clock.now = 1_000;
    simulator.tick();
    await simulator.settled();
    clock.now = 1_010;
    simulator.tick();
    expect(simulator.displayed(slot)).toEqual({ type: "text", text: "2" });
    expect(fetches).toBe(2);
  });

  it("keeps the last data on the key marked stale once the source fails", async () => {
    let failing = false;
    const flaky = defineSource({
      name: "flaky",
      shape: { overdue: "integer" },
      cadenceMs: 1_000,
      fetch: () => (failing ? Promise.reject(new Error("OmniFocus is not running")) : Promise.resolve({ overdue: 7 })),
    });
    const standIn = createSource(flaky, { log: () => undefined });
    const served = heard(standIn);
    const { clock, simulator } = plusXl([{ slot, button: overdueCount, source: flaky }], [standIn]);

    simulator.tick();
    await simulator.settled();
    failing = true;
    clock.now = 1_000;
    simulator.tick();
    await simulator.settled();
    expect(served.at(-1)).toEqual({ type: "failure", message: "OmniFocus is not running" });
    clock.now = 1_010;
    simulator.tick();
    expect(simulator.displayed(slot)).toEqual({ type: "text", text: "7!" });
  });

  it("tells subscribers when a source delivers between ticks, so a driver ticks again soon", async () => {
    const standIn = createSource(taskCounts, { log: () => undefined });
    const { simulator } = plusXl([{ slot, button: overdueCount, source: taskCounts }], [standIn]);
    let notified = 0;
    simulator.subscribe(() => {
      notified += 1;
    });
    simulator.tick();
    expect(notified).toBe(0);

    await simulator.settled();

    expect(notified).toBe(1);
  });

  it("settles at once when nothing is in flight", async () => {
    const { simulator } = plusXl([{ slot, button: recorder }]);
    await expect(simulator.settled()).resolves.toBeUndefined();
  });

  it("mounts the definition itself on the dev run when no source is supplied for it, and polls that too", async () => {
    const clock = { now: 0 };
    const simulator = createDevSimulator({ layout: { device: STREAM_DECK_PLUS_XL, keys: [{ slot, button: overdueCount, source: taskCounts }] }, now: () => clock.now }, nothingStored);
    clock.now = 10;
    simulator.tick();
    expect(simulator.displayed(slot)).toEqual({ type: "text", text: "?" });

    await simulator.settled();
    clock.now = 20;
    simulator.tick();
    expect(simulator.displayed(slot)).toEqual({ type: "text", text: "7" });
  });

  it("reports the default cadence as its wait when the deck is otherwise idle", async () => {
    const standIn = createSource(taskCounts, { log: () => undefined });
    const { clock, simulator } = plusXl([{ slot, button: overdueCount, source: taskCounts }], [standIn]);
    simulator.tick();
    await simulator.settled();
    clock.now = 100;
    simulator.tick();
    expect(simulator.tick()).toBe(DEFAULT_CADENCE_MS - 100);
  });

  it("refuses a supplied source the layout never names", () => {
    const stray = createSource(defineSource({ name: "stray", shape: {}, fetch: () => Promise.resolve({}) }));
    expect(() => plusXl([{ slot, button: recorder }], [stray])).toThrow(RangeError);
  });
});

describe("createSimulator with flows", () => {
  /** Which level the dial turns. */
  type Mode = "volume" | "brightness";
  const startMode = "volume" as Mode;
  const avDial = defineFlow({
    children: { volume: level({ from: 50 }), brightness: level({ from: 80 }) },
    initialState: startMode,
    onEvent: (mode, event) => (event.type === "press" ? (mode === "volume" ? "brightness" : "volume") : mode),
    route: (mode) => mode,
    surface: (mode, levels) => ({ strip: { type: "text", text: `${mode} ${String(levels[mode])}` } }),
  });
  const noop = (value: number): number => value;

  /** A Plus XL with the dial flow on dial 1 and recorders where the layout's sinks would be. */
  function withDial() {
    const fired: string[] = [];
    const record = (name: string) => (value: number) => {
      fired.push(`${name} ${String(value)}`);
    };
    const layout = defineLayout({
      device: STREAM_DECK_PLUS_XL,
      keys: [],
      flows: [{ flow: avDial, dial: 1, actions: { volume: { set: noop }, brightness: { set: noop } } }],
    });
    const clock = { now: 0 };
    const simulator = createSimulator({
      layout,
      now: () => clock.now,
      actions: [{ dial: 1, actions: { volume: { set: record("volume") }, brightness: { set: record("brightness") } } }],
    });
    return { clock, simulator, fired };
  }

  it("queues the flow's first surface for its slice and shows it once delivered", () => {
    const { clock, simulator } = withDial();
    expect(simulator.displayedSlice(1)).toBeUndefined();
    clock.now = 2;
    simulator.tick();
    expect(simulator.displayedSlice(1)).toEqual({ type: "text", text: "volume 50" });
    expect(simulator.displayedSlice(0)).toBeUndefined();
  });

  it("delivers a turn as one rotate carrying the ticks, and fires the stand-in sink", () => {
    const { clock, simulator, fired } = withDial();
    simulator.rotate(1, 3);
    clock.now = 10;
    simulator.tick();
    expect(simulator.displayedSlice(1)).toEqual({ type: "text", text: "volume 53" });
    expect(fired).toEqual(["volume 53"]);
  });

  it("delivers a press and routes the next turn to the other level", () => {
    const { clock, simulator, fired } = withDial();
    simulator.pressDial(1);
    simulator.rotate(1, -2);
    clock.now = 10;
    simulator.tick();
    expect(simulator.displayedSlice(1)).toEqual({ type: "text", text: "brightness 78" });
    expect(fired).toEqual(["brightness 78"]);
  });

  it("delivers a short press of the dial as a press and a long one as a hold, which the flow ignores", () => {
    const { clock, simulator, fired } = withDial();
    simulator.dialDown(1);
    clock.now = LONG_PRESS_MS;
    simulator.dialUp(1);
    simulator.rotate(1, 2);
    clock.now += 10;
    simulator.tick();
    expect(simulator.displayedSlice(1)).toEqual({ type: "text", text: "volume 52" });

    simulator.dialDown(1);
    clock.now += LONG_PRESS_MS - 1;
    simulator.dialUp(1);
    simulator.rotate(1, -1);
    clock.now += 10;
    simulator.tick();
    expect(simulator.displayedSlice(1)).toEqual({ type: "text", text: "brightness 79" });
    expect(fired).toEqual(["volume 52", "brightness 79"]);
  });

  it("ignores a dial release with no press before it", () => {
    const { clock, simulator } = withDial();
    simulator.dialUp(1);
    simulator.rotate(1, 1);
    clock.now = 10;
    simulator.tick();
    expect(simulator.displayedSlice(1)).toEqual({ type: "text", text: "volume 51" });
  });

  it("shows a slice frame one key image time after the turn, through the same FIFO as a key", () => {
    const { clock, simulator } = withDial();
    clock.now = 10;
    simulator.tick();
    simulator.rotate(1, 1);
    clock.now = 11;
    expect(simulator.tick()).toBeCloseTo(0.35);
    expect(simulator.displayedSlice(1)).toEqual({ type: "text", text: "volume 50" });
    clock.now = 11.35;
    simulator.tick();
    expect(simulator.displayedSlice(1)).toEqual({ type: "text", text: "volume 51" });
  });

  it("ignores a turn or press of a dial no flow sits on, and a turn of zero ticks", () => {
    const { clock, simulator, fired } = withDial();
    simulator.rotate(0, 3);
    simulator.pressDial(5);
    simulator.dialDown(5);
    simulator.dialUp(5);
    simulator.rotate(1, 0);
    clock.now = 10;
    simulator.tick();
    expect(simulator.displayedSlice(0)).toBeUndefined();
    expect(simulator.displayedSlice(1)).toEqual({ type: "text", text: "volume 50" });
    expect(fired).toEqual([]);
  });

  it("fires the layout's own sinks on the dev run when no stand-in is supplied", () => {
    const fired: number[] = [];
    const layout = defineLayout({
      device: STREAM_DECK_PLUS_XL,
      keys: [],
      flows: [
        {
          flow: avDial,
          dial: 0,
          actions: {
            volume: {
              set: (value: number) => {
                fired.push(value);
              },
            },
            brightness: { set: noop },
          },
        },
      ],
    });
    const simulator = createDevSimulator({ layout, now: () => 0 }, nothingStored);
    simulator.rotate(0, 4);
    expect(fired).toEqual([54]);
  });

  it("refuses a flow on a dial the device lacks, and sinks for a dial no flow sits on", () => {
    const actions = { volume: { set: noop }, brightness: { set: noop } };
    expect(() => createSimulator({ layout: { device: STREAM_DECK_PLUS_XL, keys: [], flows: [{ flow: avDial, dial: 9, actions }] } })).toThrow(
      RangeError,
    );
    expect(() =>
      createSimulator({
        layout: { device: STREAM_DECK_PLUS_XL, keys: [], flows: [{ flow: avDial, dial: 0, actions }] },
        actions: [{ dial: 3, actions }],
      }),
    ).toThrow(RangeError);
  });
});

describe("createSimulator with a flow on keys", () => {
  /** A one-step cascade over a fixed list: home toggles the row, a task key completes the task. */
  interface Task {
    readonly id: string;
    readonly title: string;
  }
  interface Cascade {
    readonly tasks: readonly Task[];
    readonly open: boolean;
  }
  const taskList = defineSource({
    name: "task-list",
    shape: { tasks: [{ id: "string", title: "string" }] },
    fetch: () => Promise.resolve({ tasks: [{ id: "t1", title: "Pay rent" }, { id: "t2", title: "Call mum" }] }),
  });
  const closed: Cascade = { tasks: [], open: false };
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
    surface: ({ tasks, open }) => ({
      home: { type: "text", text: open ? "close" : `${String(tasks.length)} tasks` },
      keys: open ? tasks.map((task, column) => ({ at: { row: 0, column }, key: task.id, show: { type: "text", text: task.title } })) : [],
    }),
  });
  const HOME = { row: 1, column: 3 };
  const REGION = { from: { row: 1, column: 4 }, to: { row: 1, column: 6 } };
  const COUNTER = { row: 1, column: 5 };
  const counter = defineButton({
    initialState: 0,
    onInput: (count) => count + 1,
    render: (count) => ({ type: "text", text: String(count) }),
  });

  /** The cascade mounted as on the dev run, with the counter under the region, fed from the definition itself, ticked to show its first frames and the task list. */
  async function withCascade() {
    const completed: string[] = [];
    const layout = defineLayout({
      device: STREAM_DECK_PLUS_XL,
      keys: [{ slot: COUNTER, button: counter }],
      flows: [{ flow: cascade, home: HOME, region: REGION, source: taskList, actions: { complete: () => undefined } }],
    });
    const clock = { now: 0 };
    const simulator = createDevSimulator({
      layout,
      now: () => clock.now,
      actions: [
        {
          home: HOME,
          actions: {
            complete: (id: string) => {
              completed.push(id);
            },
          },
        },
      ],
    }, nothingStored);
    /** Tick, let any refresh deliver, and tick again after a key image time so the FIFO shows it. */
    async function settle(): Promise<void> {
      simulator.tick();
      await simulator.settled();
      clock.now += KEY_IMAGE_MS * 4;
      simulator.tick();
    }
    await settle();
    return { clock, simulator, completed, settle };
  }

  it("shows the home key fed from the flow's source, and the counter under the region as itself", async () => {
    const { simulator } = await withCascade();
    expect(simulator.displayed(HOME)).toEqual({ type: "text", text: "2 tasks" });
    expect(simulator.displayed(COUNTER)).toEqual({ type: "text", text: "0" });
    expect(simulator.displayed({ row: 1, column: 4 })).toBeUndefined();
  });

  it("lays the tasks over the region on a home click, blank where no task is, and gives it back on the next", async () => {
    const { simulator, settle } = await withCascade();
    simulator.click(HOME);
    await settle();
    expect(simulator.displayed(HOME)).toEqual({ type: "text", text: "close" });
    expect(simulator.displayed({ row: 1, column: 4 })).toEqual({ type: "text", text: "Pay rent" });
    expect(simulator.displayed(COUNTER)).toEqual({ type: "text", text: "Call mum" });
    expect(simulator.displayed({ row: 1, column: 6 })).toEqual({ type: "text", text: "" });
    simulator.click(HOME);
    await settle();
    expect(simulator.displayed(HOME)).toEqual({ type: "text", text: "2 tasks" });
    expect(simulator.displayed(COUNTER)).toEqual({ type: "text", text: "0" });
    expect(simulator.displayed({ row: 1, column: 4 })).toEqual({ type: "text", text: "" });
  });

  it("routes a click on a borrowed slot to the flow by the key's name, never to the covered button", async () => {
    const { simulator, settle, completed } = await withCascade();
    simulator.click(COUNTER);
    await settle();
    expect(simulator.displayed(COUNTER)).toEqual({ type: "text", text: "1" });
    simulator.click(HOME);
    await settle();
    simulator.click(COUNTER);
    await settle();
    expect(completed).toEqual(["t2"]);
    // The flow closed on completion; the counter is back with the count it kept.
    expect(simulator.displayed(COUNTER)).toEqual({ type: "text", text: "1" });
    expect(simulator.displayed(HOME)).toEqual({ type: "text", text: "1 tasks" });
  });

  it("routes a hold on a borrowed slot to the flow as a tap by the key's name, whatever its length", async () => {
    const { clock, simulator, settle, completed } = await withCascade();
    simulator.click(HOME);
    await settle();
    simulator.down(COUNTER);
    clock.now += LONG_PRESS_MS * 2;
    simulator.up(COUNTER);
    await settle();
    expect(completed).toEqual(["t2"]);
    // The counter never saw the hold: it is back showing the count it kept.
    expect(simulator.displayed(COUNTER)).toEqual({ type: "text", text: "0" });
  });

  it("swallows a hold on a blank slot of the region", async () => {
    const { clock, simulator, settle, completed } = await withCascade();
    simulator.click(HOME);
    await settle();
    simulator.down({ row: 1, column: 6 });
    clock.now += LONG_PRESS_MS;
    simulator.up({ row: 1, column: 6 });
    await settle();
    expect(completed).toEqual([]);
    expect(simulator.displayed(HOME)).toEqual({ type: "text", text: "close" });
  });

  it("swallows a click on a blank slot of the region", async () => {
    const { simulator, settle, completed } = await withCascade();
    simulator.click(HOME);
    await settle();
    simulator.click({ row: 1, column: 6 });
    await settle();
    expect(completed).toEqual([]);
    expect(simulator.displayed(HOME)).toEqual({ type: "text", text: "close" });
  });

  it("refuses to place a button on a flow's home key", async () => {
    const { simulator } = await withCascade();
    expect(() => {
      simulator.place(HOME, counter);
    }).toThrow(/Slot 1,3 is a flow's home key/);
  });
});

describe("createSimulator connects nothing it is not given", () => {
  /** A source and a sink written for the test, each recording that it ran. */
  function recordingLayout() {
    const ran: string[] = [];
    const counts = defineSource({
      name: "counts",
      shape: { overdue: "integer" },
      fetch: () => {
        ran.push("fetch");
        return Promise.resolve({ overdue: 7 });
      },
    });
    const open = (target: string) => {
      ran.push(`open ${target}`);
    };
    const layout = defineLayout({
      device: STREAM_DECK_PLUS_XL,
      keys: [
        { slot: { row: 0, column: 0 }, button: overdueCount, source: counts },
        { slot, button: opener, actions: { open } },
      ],
    });
    return { layout, counts, ran };
  }

  /** Tick through a first refresh, then hold the opener to the threshold. */
  async function holdOpener(simulator: ReturnType<typeof createSimulator>, clock: { now: number }): Promise<void> {
    simulator.tick();
    await simulator.settled();
    clock.now = 10;
    simulator.tick();
    simulator.down(slot);
    clock.now += LONG_PRESS_MS;
    simulator.up(slot);
    clock.now += 10;
    simulator.tick();
  }

  it("never polls a source nobody supplied, so its key keeps the look it has before data, and runs no sink nobody supplied", async () => {
    const { layout, ran } = recordingLayout();
    const clock = { now: 0 };
    const simulator = createSimulator({ layout, now: () => clock.now });
    await holdOpener(simulator, clock);
    expect(ran).toEqual([]);
    expect(simulator.displayed({ row: 0, column: 0 })).toEqual({ type: "text", text: "?" });
    expect(simulator.tick()).toBeUndefined();
  });

  it("connects the source and the sink that were supplied, and only those", async () => {
    const { layout, counts, ran } = recordingLayout();
    const clock = { now: 0 };
    const opened: string[] = [];
    const simulator = createSimulator({
      layout,
      now: () => clock.now,
      sources: [createSource(counts, { log: () => undefined })],
      actions: [{ slot, actions: { open: (target: string) => void opened.push(target) } }],
    });
    await holdOpener(simulator, clock);
    expect(ran).toEqual(["fetch"]);
    expect(opened).toEqual(["inbox"]);
    expect(simulator.displayed({ row: 0, column: 0 })).toEqual({ type: "text", text: "7" });
  });

  it("mounts the layout's own source and sink on the dev run, as `pnpm run dev` shows the deck", async () => {
    const { layout, ran } = recordingLayout();
    const clock = { now: 0 };
    const simulator = createDevSimulator({ layout, now: () => clock.now }, nothingStored);
    simulator.tick();
    await simulator.settled();
    simulator.down(slot);
    clock.now = LONG_PRESS_MS;
    simulator.up(slot);
    expect(ran).toEqual(["fetch", "open inbox"]);
  });
});
