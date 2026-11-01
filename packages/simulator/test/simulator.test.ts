/**
 * The deck model: slots host buttons, a click becomes a tap, and what a key
 * shows is what the FIFO has delivered to it, not what the button last
 * emitted.
 */
import { STREAM_DECK_PLUS_XL, createSource, defineButton, defineEffect, defineSource } from "@liquideck/core";
import type { InputEvent, KeyPlacement, Source } from "@liquideck/core";
import { describe, expect, it } from "vitest";

import { createSimulator } from "../src/index.js";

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
  onInput: (shown, event) => (event.type === "data" ? String(event.data.overdue) : event.type === "failure" ? `${shown}!` : shown),
  render: (shown) => ({ type: "text", text: shown }),
});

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
  it("shows what a key's button emits for a supplied source's events, once the FIFO delivers it", async () => {
    const standIn = createSource(taskCounts, { log: () => undefined });
    const { clock, simulator } = plusXl([{ slot, button: overdueCount, source: taskCounts }], [standIn]);
    clock.now = 10;
    simulator.tick();
    expect(simulator.displayed(slot)).toEqual({ type: "text", text: "?" });

    await standIn.refresh();
    clock.now = 20;
    simulator.tick();
    expect(simulator.displayed(slot)).toEqual({ type: "text", text: "7" });
  });

  it("mounts the definition itself when no source is supplied for it", async () => {
    const { clock, simulator } = plusXl([{ slot, button: overdueCount, source: taskCounts }]);
    clock.now = 10;
    simulator.tick();
    expect(simulator.displayed(slot)).toEqual({ type: "text", text: "?" });
    await Promise.resolve();
    expect(simulator.backlog).toBe(0);
  });

  it("refuses a supplied source the layout never names", () => {
    const stray = createSource(defineSource({ name: "stray", shape: {}, fetch: () => Promise.resolve({}) }));
    expect(() => plusXl([{ slot, button: recorder }], [stray])).toThrow(RangeError);
  });
});
