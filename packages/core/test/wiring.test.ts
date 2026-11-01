/**
 * Wiring binds a layout's placements to live sources: a supplied stand-in
 * with a definition's name takes that definition's place, a definition with
 * no stand-in is mounted as the real client, and a stand-in the layout never
 * names is refused.
 */
import { describe, expect, it } from "vitest";

import { STREAM_DECK_PLUS_XL, bindSources, createSource, defineButton, defineLayout, defineSource } from "../src/index.js";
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
