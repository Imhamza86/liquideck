/**
 * The headless deck mounts a whole layout and feeds its keys from the
 * sources a test supplies: a mock handed in under a definition's name stands
 * in for it, the deck polls it on its cadence as the test advances the clock,
 * its events reach the bound key as input, and the key's descriptions record
 * them beside taps. Keys share one clock.
 */
import { DEFAULT_CADENCE_MS, LONG_PRESS_MS, STREAM_DECK_PLUS_XL, defineButton, defineEffect, defineLayout, defineSource } from "@liquideck/core";
import type { SourceEvent } from "@liquideck/core";
import { describe, expect, it } from "vitest";

import { createHeadlessDeck, mockSource } from "../src/index.js";

/** A client serving one count; its fetch is reached only where a test asks for it by name. */
const taskCounts = defineSource({
  name: "task-counts",
  shape: { overdue: "integer" },
  fetch: () => Promise.resolve({ overdue: 3 }),
});

/** A key that shows the count it was last given, or `?` before any, with `!` while the count is stale. */
const overdueCount = defineButton({
  accepts: { overdue: "integer" },
  initialState: undefined as number | undefined,
  onInput: (count, event) => (event.type === "data" ? event.data.overdue : count),
  render: (count, { stale }) => ({ type: "text", text: `${count === undefined ? "?" : String(count)}${stale ? "!" : ""}` }),
});

/** The data a source's subscriber heard, narrowed to data; throws for a failure. */
function dataOf(event: SourceEvent<{ readonly overdue: number }> | undefined): { readonly overdue: number } {
  if (event?.type !== "data") {
    throw new Error("the mock was expected to deliver data");
  }
  return event.data;
}

const counter = defineButton({
  initialState: 0,
  onInput: (count) => count + 1,
  render: (count) => ({ type: "text", text: String(count) }),
});

const ticker = defineEffect({
  name: "ticker",
  frame: (_params: Record<string, never>, timeMs) => ({ type: "text", text: String(Math.floor(timeMs)) }),
});

const animated = defineButton({
  initialState: null,
  onInput: (state) => state,
  render: () => ({ type: "effect", effect: ticker, params: {} }),
});

const COUNTER = { row: 0, column: 0 };
const COUNT = { row: 0, column: 1 };
const ANIMATED = { row: 1, column: 0 };

const layout = defineLayout({
  device: STREAM_DECK_PLUS_XL,
  keys: [
    { slot: COUNTER, button: counter },
    { slot: COUNT, button: overdueCount, source: taskCounts },
    { slot: ANIMATED, button: animated },
  ],
});

describe("createHeadlessDeck", () => {
  it("renders every placed key once at mount and knows nothing about unplaced slots", () => {
    const deck = createHeadlessDeck(layout, { sources: [mockSource(taskCounts)] });
    expect(deck.key(COUNTER).renders).toEqual([{ type: "text", text: "0" }]);
    expect(deck.key(COUNT).renders).toEqual([{ type: "text", text: "?" }]);
    expect(() => deck.key({ row: 3, column: 3 })).toThrow(new RangeError("The layout places no button at slot 3,3."));
  });

  it("polls a supplied mock on its cadence as the clock advances, with nobody calling refresh", async () => {
    const tasks = mockSource(taskCounts, { seed: 2, log: () => undefined });
    const served: SourceEvent<{ readonly overdue: number }>[] = [];
    tasks.subscribe((event) => served.push(event));
    const deck = createHeadlessDeck(layout, { sources: [tasks] });
    expect(deck.key(COUNT).renders).toHaveLength(1);

    await deck.advance(0);
    expect(served).toHaveLength(1);
    expect(deck.key(COUNT).renders.at(-1)).toEqual({ type: "text", text: String(dataOf(served[0]).overdue) });

    await deck.advance(DEFAULT_CADENCE_MS - 1);
    expect(served).toHaveLength(1);
    await deck.advance(1);
    expect(served).toHaveLength(2);
    expect(deck.key(COUNT).renders.at(-1)).toEqual({ type: "text", text: String(dataOf(served[1]).overdue) });
    expect(deck.key(COUNTER).renders).toHaveLength(1);
  });

  it("shows the last data marked stale once the mock fails, and nothing stale before any data", async () => {
    const tasks = mockSource(taskCounts, { seed: 2, log: () => undefined });
    const served: SourceEvent<{ readonly overdue: number }>[] = [];
    tasks.subscribe((event) => served.push(event));
    const deck = createHeadlessDeck(layout, { sources: [tasks] });

    await deck.advance(0);
    const first = dataOf(served[0]).overdue;
    tasks.fail("OmniFocus is not running");
    await deck.advance(DEFAULT_CADENCE_MS);
    expect(served[1]).toEqual({ type: "failure", message: "OmniFocus is not running" });
    expect(deck.key(COUNT).renders.at(-1)).toEqual({ type: "text", text: `${String(first)}!` });

    const failingFromTheStart = mockSource(taskCounts, { seed: 2, log: () => undefined });
    failingFromTheStart.fail("never ran");
    const other = createHeadlessDeck(layout, { sources: [failingFromTheStart] });
    await other.advance(0);
    expect(other.key(COUNT).renders.at(-1)).toEqual({ type: "text", text: "?" });
  });

  it("draws what a refresh delivered at the time it arrived, before the advance resolves", async () => {
    const tasks = mockSource(taskCounts, { seed: 2, log: () => undefined });
    const deck = createHeadlessDeck(layout, { sources: [tasks] });

    await deck.advance(0);

    expect(deck.key(COUNT).frames).toEqual([{ type: "text", text: "?" }, deck.key(COUNT).renders.at(-1)]);
  });

  it("records taps and source events on one key in the order they arrived", async () => {
    const tasks = mockSource(taskCounts, { seed: 2, log: () => undefined });
    const deck = createHeadlessDeck(layout, { sources: [tasks] });
    deck.key(COUNT).deliver({ type: "tap" });
    await tasks.refresh();
    deck.key(COUNT).deliver({ type: "failure", message: "delivered by the test, not the mock" });
    expect(deck.key(COUNT).renders.map((render) => (render.type === "text" ? render.text : render.type))).toEqual([
      "?",
      "?",
      expect.stringMatching(/^\d+$/) as unknown,
      expect.stringMatching(/^\d+!$/) as unknown,
    ]);
  });

  it("mounts the real client of a definition the test asks for by name, and polls it too", async () => {
    const deck = createHeadlessDeck(layout, { real: [taskCounts] });
    expect(deck.key(COUNT).renders).toEqual([{ type: "text", text: "?" }]);

    await deck.advance(0);

    expect(deck.key(COUNT).renders.at(-1)).toEqual({ type: "text", text: "3" });
  });

  it("refuses a supplied source the layout never names", () => {
    const stray = mockSource(defineSource({ name: "weather", shape: { celsius: "number" }, fetch: () => Promise.resolve({ celsius: 1 }) }));
    expect(() => createHeadlessDeck(layout, { sources: [stray] })).toThrow(RangeError);
  });

  it("runs every key on one clock", async () => {
    const deck = createHeadlessDeck(layout, { sources: [mockSource(taskCounts, { log: () => undefined })] });
    await deck.key(COUNTER).advance(0);
    await deck.key(COUNT).advance(50);
    expect(deck.key(ANIMATED).frames).toEqual([
      { type: "text", text: "0" },
      { type: "text", text: "50" },
    ]);
    expect(deck.key(COUNTER).frames).toEqual([{ type: "text", text: "0" }]);
  });

  it("refuses a layout with a repeated slot or a slot outside the grid", () => {
    expect(() =>
      createHeadlessDeck({
        device: STREAM_DECK_PLUS_XL,
        keys: [
          { slot: COUNTER, button: counter },
          { slot: COUNTER, button: counter },
        ],
      }),
    ).toThrow(new RangeError("Slot 0,0 is placed twice in the layout."));
    expect(() => createHeadlessDeck({ device: STREAM_DECK_PLUS_XL, keys: [{ slot: { row: 4, column: 0 }, button: counter }] })).toThrow(RangeError);
  });
});

describe("createHeadlessDeck presses by slot", () => {
  /** A key that opens its app on a hold and counts its taps. */
  const opener = defineButton({
    actions: { open: "string" },
    initialState: 0,
    onInput: (taps, event, act) => {
      if (event.type === "hold") act.open("past due");
      return event.type === "tap" ? taps + 1 : taps;
    },
    render: (taps) => ({ type: "text", text: String(taps) }),
  });
  const OPENER = { row: 2, column: 0 };

  /** The counter and the opener, the opener's `open` bound to a recorder the layout owns. */
  function withOpener() {
    const layoutHeard: string[] = [];
    const open = (state: string) => {
      layoutHeard.push(state);
    };
    const layout = defineLayout({
      device: STREAM_DECK_PLUS_XL,
      keys: [
        { slot: COUNTER, button: counter },
        { slot: OPENER, button: opener, actions: { open } },
      ],
    });
    return { layout, layoutHeard, open };
  }

  it("delivers a tap to the button when the slot comes up under the threshold, and a hold from it", async () => {
    const { layout, layoutHeard, open } = withOpener();
    const deck = createHeadlessDeck(layout, { real: [open] });
    deck.down(OPENER);
    await deck.advance(LONG_PRESS_MS - 1);
    deck.up(OPENER);
    expect(deck.key(OPENER).renders.at(-1)).toEqual({ type: "text", text: "1" });
    expect(layoutHeard).toEqual([]);
    deck.down(OPENER);
    await deck.advance(LONG_PRESS_MS);
    deck.up(OPENER);
    expect(deck.key(OPENER).renders.at(-1)).toEqual({ type: "text", text: "1" });
    expect(layoutHeard).toEqual(["past due"]);
    expect(deck.key(OPENER).fired).toEqual([{ action: "open", payload: "past due" }]);
  });

  it("fires supplied sinks in place of the layout's for that slot, and records either way", async () => {
    const { layout, layoutHeard } = withOpener();
    const supplied: string[] = [];
    const deck = createHeadlessDeck(layout, {
      actions: [
        {
          slot: OPENER,
          actions: {
            open: (state: string) => {
              supplied.push(state);
            },
          },
        },
      ],
    });
    deck.down(OPENER);
    await deck.advance(LONG_PRESS_MS);
    deck.up(OPENER);
    expect(supplied).toEqual(["past due"]);
    expect(layoutHeard).toEqual([]);
    expect(deck.key(OPENER).fired).toEqual([{ action: "open", payload: "past due" }]);
  });

  it("holds every pressed slot apart on the one clock", async () => {
    const { layout } = withOpener();
    const deck = createHeadlessDeck(layout);
    deck.down(COUNTER);
    await deck.advance(LONG_PRESS_MS);
    deck.down(OPENER);
    await deck.advance(1);
    deck.up(COUNTER);
    deck.up(OPENER);
    expect(deck.key(COUNTER).renders.at(-1)).toEqual({ type: "text", text: "1" });
    expect(deck.key(OPENER).renders.at(-1)).toEqual({ type: "text", text: "1" });
    expect(deck.key(OPENER).fired).toEqual([]);
  });

  it("refuses to press a slot the layout uses for nothing, to let up a slot that is not down, and sinks for an empty slot", () => {
    const { layout } = withOpener();
    const deck = createHeadlessDeck(layout);
    expect(() => {
      deck.down({ row: 3, column: 8 });
    }).toThrow(RangeError);
    expect(() => {
      deck.up(OPENER);
    }).toThrow(RangeError);
    expect(() => createHeadlessDeck(layout, { actions: [{ slot: { row: 3, column: 8 }, actions: {} }] })).toThrow(RangeError);
  });
});
