/**
 * The headless deck mounts a whole layout and feeds its keys from the
 * sources a test supplies: a mock handed in under a definition's name stands
 * in for it, its refreshes reach the bound key as input, and the key's
 * descriptions record them beside taps. Keys share one clock.
 */
import { STREAM_DECK_PLUS_XL, defineButton, defineEffect, defineLayout, defineSource } from "@liquideck/core";
import { describe, expect, it } from "vitest";

import { createHeadlessDeck, mockSource } from "../src/index.js";

/** A client serving one count; its fetch is never reached, the mock replaces it. */
const taskCounts = defineSource({
  name: "task-counts",
  shape: { overdue: "integer" },
  fetch: () => Promise.resolve({ overdue: 3 }),
});

/** A key that shows the count it was last given, or `?` before any, and marks it once the source has failed. */
const overdueCount = defineButton({
  accepts: { overdue: "integer" },
  initialState: { count: undefined as number | undefined, stale: false },
  onInput: (state, event) => {
    switch (event.type) {
      case "data":
        return { count: event.data.overdue, stale: false };
      case "failure":
        return { ...state, stale: true };
      case "tap":
        return state;
    }
  },
  render: ({ count, stale }) => ({ type: "text", text: `${count === undefined ? "?" : String(count)}${stale ? "!" : ""}` }),
});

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
    expect(() => deck.key({ row: 3, column: 3 })).toThrow(new RangeError("The layout places nothing at slot 3,3."));
  });

  it("delivers a supplied mock's data and failure events to the key the layout feeds from it", async () => {
    const tasks = mockSource(taskCounts, { seed: 2, log: () => undefined });
    const deck = createHeadlessDeck(layout, { sources: [tasks] });

    const delivered = await tasks.refresh();
    if (delivered.type !== "data") {
      throw new Error("the mock was expected to deliver data");
    }
    expect(deck.key(COUNT).renders.at(-1)).toEqual({ type: "text", text: String(delivered.data.overdue) });

    tasks.fail("OmniFocus is not running");
    await tasks.refresh();
    expect(deck.key(COUNT).renders.at(-1)).toEqual({ type: "text", text: `${String(delivered.data.overdue)}!` });

    expect(deck.key(COUNT).renders).toHaveLength(3);
    expect(deck.key(COUNTER).renders).toHaveLength(1);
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

  it("mounts a definition no mock stands in for as the real client", async () => {
    const deck = createHeadlessDeck(layout);
    expect(deck.key(COUNT).renders).toEqual([{ type: "text", text: "?" }]);
    // Nothing refreshes the real client here, so the key keeps its mount look.
    await Promise.resolve();
    expect(deck.key(COUNT).renders).toHaveLength(1);
  });

  it("refuses a supplied source the layout never names", () => {
    const stray = mockSource(defineSource({ name: "weather", shape: { celsius: "number" }, fetch: () => Promise.resolve({ celsius: 1 }) }));
    expect(() => createHeadlessDeck(layout, { sources: [stray] })).toThrow(RangeError);
  });

  it("runs every key on one clock", () => {
    const deck = createHeadlessDeck(layout, { sources: [mockSource(taskCounts)] });
    deck.key(COUNTER).advance(0);
    deck.key(COUNT).advance(50);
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
