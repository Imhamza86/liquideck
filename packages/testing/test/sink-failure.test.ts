/**
 * A sink that fails, as a test sees it. A test makes a stand-in fail by
 * naming the layout's sink in `failing`, or hands in a stand-in that throws,
 * and reads what the deck reported from `failed`, on the headless deck and
 * on the simulator, with no log of its own. Each failure is reported once,
 * names the action and the key or flow that fired it, and stops nothing:
 * the other action of the same press still runs, the next press fires as
 * usual, and the key shows what it would have shown had the sink succeeded.
 * The layout's own sinks here record that they ran and never do, and the
 * default recorder never fails.
 */
import { STREAM_DECK_PLUS_XL, defineDataButton, defineFlow, defineLayout, defineSource, level } from "@liquideck/core";
import type { ActionStandIn } from "@liquideck/core";
import { createSimulator } from "@liquideck/simulator";
import { describe, expect, it } from "vitest";

import { createHeadlessDeck, createStandIns, mockSource } from "../src/index.js";
import type { StandInsOptions } from "../src/index.js";

/** What the layout's own sinks did, if they ran: the proof that none did. */
const ran: string[] = [];

/** The client the past-due key reads; a test serves it fixed data. */
const taskCounts = defineSource({
  name: "task-counts",
  shape: { pastDue: "integer" },
  fetch: () => Promise.resolve({ pastDue: 0 }),
});

/** A key showing the past-due count that opens the list and says so on any press. */
const pastDue = defineDataButton({
  accepts: { pastDue: "integer" },
  actions: { open: "string", announce: "none" },
  onPress: (_press, act) => {
    act.open("past due");
    act.announce();
  },
  render: (counts) => ({ type: "text", text: counts ? String(counts.pastDue) : "…" }),
});

/** A dial turning the volume, or the brightness after a press: two levels as children. */
const startMode = "volume" as "volume" | "brightness";
const avDial = defineFlow({
  children: { volume: level({ from: 50 }), brightness: level({ from: 80 }) },
  initialState: startMode,
  onEvent: (mode, event) => (event.type === "press" ? (mode === "volume" ? "brightness" : "volume") : mode),
  route: (mode) => mode,
  surface: (mode, levels) => ({ strip: { type: "text", text: `${mode}\n${String(levels[mode])}` } }),
});

/** The layout's own sinks, written for these tests: each records that it ran. */
function openOmniFocus(list: string): Promise<void> {
  ran.push(`open ${list}`);
  return Promise.resolve();
}
function announce(): void {
  ran.push("announce");
}
function setVolume(n: number): void {
  ran.push(`volume ${String(n)}`);
}
function setBrightness(n: number): Promise<void> {
  ran.push(`brightness ${String(n)}`);
  return Promise.resolve();
}

const PAST_DUE = { row: 0, column: 1 };

const layout = defineLayout({
  device: STREAM_DECK_PLUS_XL,
  keys: [{ slot: PAST_DUE, button: pastDue, source: taskCounts, actions: { open: openOmniFocus, announce } }],
  flows: [{ flow: avDial, dial: 0, actions: { volume: { set: setVolume }, brightness: { set: setBrightness } } }],
});

/** What the deck reports for a failing stand-in of the `open` sink. */
const OPEN_FAILED = { action: "open", message: 'The stand-in for "open" failed, as the test asked.' };

/** A stand-in for the key's sinks whose `open` throws, and whose `announce` records that it ran. */
function throwingOpen(heard: string[]): readonly ActionStandIn[] {
  return [
    {
      slot: PAST_DUE,
      actions: {
        open: () => {
          throw new Error("no such list");
        },
        announce: () => heard.push("announce"),
      },
    },
  ];
}

describe("a failing sink on the headless deck", () => {
  /** The deck with three past due served, the counts delivered, and the key pressed once. */
  async function pressed(options: StandInsOptions) {
    const deck = createHeadlessDeck(layout, { sources: [mockSource(taskCounts, { data: { pastDue: 3 } })], ...options });
    await deck.advance(taskCounts.cadenceMs);
    deck.tap(pastDue);
    await deck.advance(0);
    return deck;
  }

  it("reports a stand-in that rejects once, by the action, on the key that fired it, and the key looks as it would have", async () => {
    const failing = await pressed({ failing: [openOmniFocus] });
    const succeeding = await pressed({});

    expect(failing.key(pastDue).failed).toEqual([OPEN_FAILED]);
    expect(failing.key(pastDue).renders).toEqual(succeeding.key(pastDue).renders);
    expect(failing.key(pastDue).renders.at(-1)).toEqual({ type: "text", text: "3" });
    expect(succeeding.key(pastDue).failed).toEqual([]);
    expect(ran).toEqual([]);
  });

  it("reports a stand-in that throws once, by the action, on the key that fired it", async () => {
    const deck = await pressed({ actions: throwingOpen([]) });

    expect(deck.key(PAST_DUE).failed).toEqual([{ action: "open", message: "no such list" }]);
    expect(deck.key(pastDue).renders.at(-1)).toEqual({ type: "text", text: "3" });
  });

  it("runs the press's other action after the first fails, and fires the next press as usual", async () => {
    const heard: string[] = [];
    const deck = await pressed({ actions: throwingOpen(heard) });
    deck.tap(pastDue);
    await deck.advance(0);

    expect(heard).toEqual(["announce", "announce"]);
    expect(deck.key(pastDue).fired).toEqual([
      { action: "open", payload: "past due" },
      { action: "announce" },
      { action: "open", payload: "past due" },
      { action: "announce" },
    ]);
    expect(deck.key(pastDue).failed).toEqual([
      { action: "open", message: "no such list" },
      { action: "open", message: "no such list" },
    ]);
  });

  it("reports a failing child's action by its dotted name on the flow, and the dial turns as it would have", async () => {
    const deck = createHeadlessDeck(layout, { failing: [setBrightness] });
    const dial = deck.dial(avDial);
    dial.rotate(1);
    dial.press();
    dial.rotate(2);
    await deck.advance(0);

    expect(dial.fired).toEqual([
      { action: "volume.set", payload: 51 },
      { action: "brightness.set", payload: 82 },
    ]);
    expect(dial.failed).toEqual([{ action: "brightness.set", message: 'The stand-in for "brightness.set" failed, as the test asked.' }]);
    expect(dial.surfaces.at(-1)).toEqual({ strip: { type: "text", text: "brightness\n82" } });
    expect(deck.key(pastDue).failed).toEqual([]);
    expect(ran).toEqual([]);
  });

  it("refuses a failing sink the layout binds nowhere, and one asked for as real too", () => {
    const stray = (): void => undefined;
    expect(() => createHeadlessDeck(layout, { failing: [stray] })).toThrow(new RangeError('A failing sink "stray" was asked for, but the layout binds it nowhere.'));
    expect(() => createHeadlessDeck(layout, { failing: [announce], real: [announce] })).toThrow(
      new RangeError('The sink "announce" was asked for as both real and failing; it can only be one.'),
    );
  });
});

describe("a failing sink on the simulator", () => {
  /** The simulator with the stand-ins made from `options`, the counts delivered, and the key clicked twice. */
  async function clicked(options: StandInsOptions) {
    const clock = { now: 0 };
    const standIns = createStandIns(layout, { sources: [mockSource(taskCounts, { data: { pastDue: 3 } })], ...options });
    const simulator = createSimulator({ layout, now: () => clock.now, ...standIns });
    simulator.tick();
    await simulator.settled();
    clock.now = 10;
    simulator.click(PAST_DUE);
    simulator.click(PAST_DUE);
    clock.now = 20;
    simulator.tick();
    await standIns.settled();
    return { simulator, standIns, clock };
  }

  it("reports a stand-in that rejects, by the action, on the key, with nothing wired by hand", async () => {
    const { simulator, standIns } = await clicked({ failing: [openOmniFocus] });

    expect(standIns.failed(pastDue)).toEqual([OPEN_FAILED, OPEN_FAILED]);
    expect(standIns.fired(pastDue)).toHaveLength(4);
    expect(simulator.displayed(PAST_DUE)).toEqual({ type: "text", text: "3" });
    expect(ran).toEqual([]);
  });

  it("reports a stand-in that throws, and still runs the press's other action", async () => {
    const heard: string[] = [];
    const { simulator, standIns } = await clicked({ actions: throwingOpen(heard) });

    expect(standIns.failed(PAST_DUE)).toEqual([
      { action: "open", message: "no such list" },
      { action: "open", message: "no such list" },
    ]);
    expect(heard).toEqual(["announce", "announce"]);
    expect(simulator.displayed(PAST_DUE)).toEqual({ type: "text", text: "3" });
  });

  it("reports a failing child's action on the flow, by its dial", async () => {
    const { simulator, standIns, clock } = await clicked({ failing: [setBrightness] });
    simulator.pressDial(0);
    simulator.rotate(0, 2);
    clock.now = 30;
    simulator.tick();
    await standIns.settled();

    expect(standIns.failed(0)).toEqual([{ action: "brightness.set", message: 'The stand-in for "brightness.set" failed, as the test asked.' }]);
    expect(standIns.failed(pastDue)).toEqual([]);
  });

  it("reports nothing while every recorder succeeds", async () => {
    const { standIns } = await clicked({});

    expect(standIns.failed(pastDue)).toEqual([]);
    expect(standIns.failed(avDial)).toEqual([]);
  });
});
