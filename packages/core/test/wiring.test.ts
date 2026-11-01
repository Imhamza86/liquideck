/**
 * Wiring binds a layout's placements to live sources: a supplied stand-in
 * with a definition's name takes that definition's place, a definition with
 * no stand-in is mounted as the real client, and a stand-in the layout never
 * names is refused.
 */
import { describe, expect, it } from "vitest";

import { STREAM_DECK_MOBILE, STREAM_DECK_PLUS_XL, bindActions, bindSources, createSource, defineButton, defineFlow, defineLayout, defineSource, level } from "../src/index.js";
import type { KeyPlacement, SourceLogEntry } from "../src/index.js";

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

  it("refuses a supplied source the layout feeds no key from", () => {
    const stray = createSource(defineSource({ name: "stray", shape: {}, fetch: () => Promise.resolve({}) }));
    expect(() => bindSources(layout, [stray])).toThrow(
      new RangeError('A source named "stray" was supplied, but the layout feeds no key from a source of that name (it names "task-counts", "weather").'),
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
    const placement = { flow: avDial, dial: 2, actions: bound } as const;
    const layout = defineLayout({ device: STREAM_DECK_PLUS_XL, keys: [], flows: [placement] });
    const actions = bindActions(layout);
    expect(actions.size).toBe(1);
    expect(actions.get(placement)).toBe(bound);
  });

  it("puts a supplied stand-in in place of the layout's sinks for its dial", () => {
    const placement = { flow: avDial, dial: 2, actions: bound } as const;
    const layout = defineLayout({ device: STREAM_DECK_PLUS_XL, keys: [], flows: [placement] });
    const standIn = { volume: { set: noop }, brightness: { set: noop } };
    expect(bindActions(layout, [{ dial: 2, actions: standIn }]).get(placement)).toBe(standIn);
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
