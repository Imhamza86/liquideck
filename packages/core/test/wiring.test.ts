/**
 * Wiring binds a layout's placements to live sources: a supplied stand-in
 * with a definition's name takes that definition's place, a definition with
 * no stand-in is mounted as the real client, and a stand-in the layout never
 * names is refused. It binds sinks to flows the same way, and checks where
 * the layout puts each flow against the device.
 */
import { describe, expect, it } from "vitest";

import { STREAM_DECK_MOBILE, STREAM_DECK_PLUS_XL, bindActions, bindSources, createSource, defineButton, defineFlow, defineLayout, defineSource, level } from "../src/index.js";
import type { ActionSinks, KeyPlacement, RegionPlacement, SourceLogEntry } from "../src/index.js";

/**
 * Call the sink a bound table holds at a dotted name. A bound sink is the
 * layout's or the stand-in's wrapped to report its failure, so a test tells
 * which one was bound by what a call reaches, not by identity.
 */
function call(sinks: ActionSinks | undefined, name: string, payload?: unknown): void {
  const [head, ...rest] = name.split(".");
  const entry = head === undefined ? undefined : sinks?.[head];
  if (typeof entry === "function") {
    Reflect.apply(entry, undefined, payload === undefined ? [] : [payload]);
  } else {
    call(entry, rest.join("."), payload);
  }
}

const taskCounts = defineSource({
  name: "task-counts",
  shape: { overdue: "integer" },
  fetch: () => Promise.resolve({ overdue: 3 }),
});

const weather = defineSource({
  name: "weather",
  shape: { celsius: "number" },
  fetch: () => Promise.resolve({ celsius: 21.5 }),
});

const overdueCount = defineButton({
  accepts: { overdue: "integer" },
  initialState: 0,
  onInput: (n, event) => (event.type === "data" ? event.data.overdue : n),
  render: (n) => ({ type: "text", text: String(n) }),
});

const temperature = defineButton({
  accepts: { celsius: "number" },
  initialState: 0,
  onInput: (n, event) => (event.type === "data" ? event.data.celsius : n),
  render: (n) => ({ type: "text", text: String(n) }),
});

const counter = defineButton({
  initialState: 0,
  onInput: (n) => n + 1,
  render: (n) => ({ type: "text", text: String(n) }),
});

const layout = defineLayout({
  device: STREAM_DECK_PLUS_XL,
  keys: [
    { slot: { row: 0, column: 0 }, button: counter },
    { slot: { row: 0, column: 1 }, button: overdueCount, source: taskCounts },
    { slot: { row: 0, column: 2 }, button: overdueCount, source: taskCounts },
    { slot: { row: 0, column: 3 }, button: temperature, source: weather },
  ],
});

/** The placement at a column of the top row. */
function placementAt(column: number): KeyPlacement {
  const placement = layout.keys.find((candidate) => candidate.slot.column === column);
  if (placement === undefined) {
    throw new Error(`nothing placed at column ${String(column)}`);
  }
  return placement;
}
const counterKey = placementAt(0);
const firstCountKey = placementAt(1);
const secondCountKey = placementAt(2);
const weatherKey = placementAt(3);

describe("bindSources", () => {
  it("binds a supplied source to every placement naming its definition, and leaves placements without a source out", () => {
    const standIn = createSource(taskCounts, { log: () => undefined });
    const bound = bindSources(layout, [standIn]);

    expect(bound.get(firstCountKey)).toBe(standIn);
    expect(bound.get(secondCountKey)).toBe(standIn);
    expect(bound.has(counterKey)).toBe(false);
  });

  it("mounts a definition no supplied source stands in for as the real client, once", async () => {
    const bound = bindSources(layout, []);
    const live = bound.get(weatherKey);

    expect(live?.name).toBe("weather");
    expect(bound.get(firstCountKey)).toBe(bound.get(secondCountKey));
    await expect(live?.refresh()).resolves.toEqual({ type: "data", data: { celsius: 21.5 } });
  });

  it("sends the log of the clients it mounts where the surface says, and leaves a supplied source's log alone", async () => {
    const mounted: SourceLogEntry[] = [];
    const own: SourceLogEntry[] = [];
    const standIn = createSource(taskCounts, { log: (entry) => own.push(entry) });
    const bound = bindSources(layout, [standIn], { log: (entry) => mounted.push(entry) });

    await bound.get(weatherKey)?.refresh();
    await bound.get(firstCountKey)?.refresh();

    expect(mounted.map((entry) => entry.source)).toEqual(["weather"]);
    expect(own.map((entry) => entry.source)).toEqual(["task-counts"]);
  });

  it("binds a flow placement to its source like a key, sharing the live source with keys naming the same definition", () => {
    const counted = defineFlow({
      accepts: { overdue: "integer" },
      initialState: 0,
      onEvent: (n, event) => (event.type === "data" ? event.data.overdue : n),
      surface: () => ({}),
    });
    const placement = { flow: counted, home: { row: 3, column: 0 }, region: { from: { row: 3, column: 1 }, to: { row: 3, column: 2 } }, source: taskCounts, actions: {} } as const;
    const withFlow = defineLayout({ ...layout, flows: [placement] });
    const mock = createSource(taskCounts);
    const bound = bindSources(withFlow, [mock]);
    expect(bound.get(placement)).toBe(mock);
    expect(bound.get(firstCountKey)).toBe(mock);
    expect(bound.size).toBe(4);
  });

  it("accepts a supplied source only a flow names", () => {
    const shown = defineFlow({
      accepts: { celsius: "number" },
      initialState: 0,
      onEvent: (n, event) => (event.type === "data" ? event.data.celsius : n),
      surface: () => ({}),
    });
    const placement = { flow: shown, dial: 0, source: weather, actions: {} } as const;
    const onlyFlow = defineLayout({ device: STREAM_DECK_PLUS_XL, keys: [], flows: [placement] });
    const mock = createSource(weather);
    expect(bindSources(onlyFlow, [mock]).get(placement)).toBe(mock);
  });

  it("refuses a supplied source the layout feeds no key from", () => {
    const stray = createSource(defineSource({ name: "stray", shape: {}, fetch: () => Promise.resolve({}) }));
    expect(() => bindSources(layout, [stray])).toThrow(
      new RangeError('A source named "stray" was supplied, but the layout feeds nothing from a source of that name (it names "task-counts", "weather").'),
    );
  });
});

describe("bindActions", () => {
  const noop = (value: number): number => value;
  const startMode = "volume" as "volume" | "brightness";
  const avDial = defineFlow({
    children: { volume: level({ from: 50 }), brightness: level({ from: 80 }) },
    initialState: startMode,
    onEvent: (mode, event) => (event.type === "press" ? (mode === "volume" ? "brightness" : "volume") : mode),
    route: (mode) => mode,
    surface: (mode, levels) => ({ strip: { type: "text", text: `${mode}\n${String(levels[mode])}` } }),
  });
  const bound = { volume: { set: noop }, brightness: { set: noop } };

  it("binds each placement to the layout's sinks when nothing stands in", () => {
    const reached: string[] = [];
    const placement = {
      flow: avDial,
      dial: 2,
      actions: { volume: { set: (n: number) => reached.push(`volume ${String(n)}`) }, brightness: { set: noop } },
    } as const;
    const layout = defineLayout({ device: STREAM_DECK_PLUS_XL, keys: [], flows: [placement] });
    const actions = bindActions(layout);
    expect(actions.size).toBe(1);
    call(actions.get(placement), "volume.set", 53);
    expect(reached).toEqual(["volume 53"]);
  });

  it("puts a supplied stand-in in place of the layout's sinks for its dial", () => {
    const reached: string[] = [];
    const placement = { flow: avDial, dial: 2, actions: { volume: { set: () => reached.push("layout") }, brightness: { set: noop } } } as const;
    const layout = defineLayout({ device: STREAM_DECK_PLUS_XL, keys: [], flows: [placement] });
    const standIn = { volume: { set: () => reached.push("stand-in") }, brightness: { set: noop } };
    call(bindActions(layout, [{ dial: 2, actions: standIn }]).get(placement), "volume.set", 53);
    expect(reached).toEqual(["stand-in"]);
  });

  it("binds nothing for a layout without flows", () => {
    expect(bindActions({ device: STREAM_DECK_PLUS_XL, keys: [] }).size).toBe(0);
  });

  it("refuses a dial the device lacks", () => {
    const layout = defineLayout({ device: STREAM_DECK_PLUS_XL, keys: [], flows: [{ flow: avDial, dial: 6, actions: bound }] });
    expect(() => bindActions(layout)).toThrow(/dial 6/);
    const mobile = defineLayout({ device: STREAM_DECK_MOBILE, keys: [], flows: [{ flow: avDial, dial: 0, actions: bound }] });
    expect(() => bindActions(mobile)).toThrow(/no dials/);
  });

  it("refuses two flows on one dial", () => {
    const layout = defineLayout({
      device: STREAM_DECK_PLUS_XL,
      keys: [],
      flows: [
        { flow: avDial, dial: 1, actions: bound },
        { flow: avDial, dial: 1, actions: bound },
      ],
    });
    expect(() => bindActions(layout)).toThrow(/Two flows sit on dial 1/);
  });

  it("refuses a stand-in for a dial no flow sits on", () => {
    const layout = defineLayout({ device: STREAM_DECK_PLUS_XL, keys: [], flows: [{ flow: avDial, dial: 1, actions: bound }] });
    expect(() => bindActions(layout, [{ dial: 3, actions: bound }])).toThrow(/dial 3, but no flow sits on it \(flows sit on 1\)/);
  });
});

describe("bindActions for flows on keys", () => {
  const complete = (id: string): string => id;
  const cascade = defineFlow({
    actions: { complete: "string" },
    initialState: null,
    onEvent: (state, event, act) => {
      if (event.type === "tap") act.complete(event.key);
      return state;
    },
    surface: () => ({}),
  });
  const home = { row: 1, column: 3 };
  const region = { from: { row: 1, column: 4 }, to: { row: 1, column: 8 } };
  const onKeys = (placement: Partial<Pick<RegionPlacement, "home" | "region">>, keys: readonly KeyPlacement[] = []) =>
    defineLayout({ device: STREAM_DECK_PLUS_XL, keys, flows: [{ flow: cascade, home, region, actions: { complete }, ...placement }] });

  it("binds a flow on keys to the layout's sinks, or a stand-in named by its home key", () => {
    const reached: string[] = [];
    const placement = { flow: cascade, home, region, actions: { complete: (id: string) => reached.push(`layout ${id}`) } } as const;
    const layout = defineLayout({ device: STREAM_DECK_PLUS_XL, keys: [], flows: [placement] });
    call(bindActions(layout).get(placement), "complete", "a");
    const standIn = { complete: (id: string) => reached.push(`stand-in ${id}`) };
    call(bindActions(layout, [{ home: { row: 1, column: 3 }, actions: standIn }]).get(placement), "complete", "b");
    expect(reached).toEqual(["layout a", "stand-in b"]);
  });

  it("refuses a stand-in for a home key no flow has", () => {
    expect(() => bindActions(onKeys({}), [{ home: { row: 0, column: 0 }, actions: { complete } }])).toThrow(/home key 0,0, but no flow has that home/);
  });

  it("allows buttons under the region: they are covered, not displaced", () => {
    const layout = onKeys({}, [{ slot: { row: 1, column: 5 }, button: counter }]);
    expect(bindActions(layout).size).toBe(2);
  });

  it("refuses a home or region outside the key grid", () => {
    expect(() => bindActions(onKeys({ home: { row: 4, column: 0 } }))).toThrow(/home key 4,0 is outside the 9x4 key grid/);
    expect(() => bindActions(onKeys({ region: { from: { row: 1, column: 4 }, to: { row: 1, column: 9 } } }))).toThrow(/region from 1,4 to 1,9 is outside/);
  });

  it("refuses a region whose corners are not top-left to bottom-right", () => {
    expect(() => bindActions(onKeys({ region: { from: { row: 1, column: 8 }, to: { row: 1, column: 4 } } }))).toThrow(/not top-left to bottom-right/);
  });

  it("refuses a home inside its own region", () => {
    expect(() => bindActions(onKeys({ home: { row: 1, column: 6 } }))).toThrow(/home key 1,6 lies inside the region/);
  });

  it("refuses a button on the home key", () => {
    expect(() => bindActions(onKeys({}, [{ slot: home, button: counter }]))).toThrow(/home key 1,3 has a button placed on it/);
  });

  it("refuses two flows claiming one key, as home or region", () => {
    const first = { flow: cascade, home, region, actions: { complete } };
    const overlapping = { ...first, home: { row: 2, column: 0 }, region: { from: { row: 1, column: 8 }, to: { row: 2, column: 8 } } };
    expect(() => bindActions(defineLayout({ device: STREAM_DECK_PLUS_XL, keys: [], flows: [first, overlapping] }))).toThrow(
      /Two flows claim key 1,8: one as its region, another as its region/,
    );
    const homeInRegion = { ...first, home: { row: 1, column: 5 }, region: { from: { row: 3, column: 0 }, to: { row: 3, column: 1 } } };
    expect(() => bindActions(defineLayout({ device: STREAM_DECK_PLUS_XL, keys: [], flows: [first, homeInRegion] }))).toThrow(
      /Two flows claim key 1,5: one as its region, another as its home key/,
    );
  });

  it("checks a flow on keys and one on a dial side by side", () => {
    const noop = (value: number): number => value;
    const startMode = "volume" as "volume" | "brightness";
    const avDial = defineFlow({
      children: { volume: level({ from: 50 }), brightness: level({ from: 80 }) },
      initialState: startMode,
      onEvent: (mode) => mode,
      route: (mode) => mode,
      surface: () => ({}),
    });
    const layout = defineLayout({
      device: STREAM_DECK_PLUS_XL,
      keys: [],
      flows: [
        { flow: avDial, dial: 0, actions: { volume: { set: noop }, brightness: { set: noop } } },
        { flow: cascade, home, region, actions: { complete } },
      ],
    });
    expect(bindActions(layout).size).toBe(2);
  });
});

describe("bindActions for buttons", () => {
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

  it("binds a button to the layout's sinks, or a stand-in named by its slot", () => {
    const reached: string[] = [];
    const placement = { slot: { row: 2, column: 0 }, button: opener, actions: { open: (what: string) => reached.push(`layout ${what}`) } } as const;
    const layout = defineLayout({ device: STREAM_DECK_PLUS_XL, keys: [placement] });
    call(bindActions(layout).get(placement), "open", "past due");
    const standIn = { open: (what: string) => reached.push(`stand-in ${what}`) };
    call(bindActions(layout, [{ slot: { row: 2, column: 0 }, actions: standIn }]).get(placement), "open", "today");
    expect(reached).toEqual(["layout past due", "stand-in today"]);
  });

  it("binds a button that fires no action to no sinks at all", () => {
    expect(bindActions({ device: STREAM_DECK_PLUS_XL, keys: [counterKey] }).get(counterKey)).toEqual({});
  });

  it("refuses a stand-in for a slot the layout places no button on", () => {
    const layout = defineLayout({ device: STREAM_DECK_PLUS_XL, keys: [counterKey] });
    expect(() => bindActions(layout, [{ slot: { row: 3, column: 3 }, actions: { open: openApp } }])).toThrow(
      /button at 3,3, but the layout places no button there/,
    );
  });
});
