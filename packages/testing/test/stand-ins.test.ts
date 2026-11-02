/**
 * A test that mounts a layout reaches nothing real unless it asks for it by
 * name. The layout here has a source whose fetch and a sink that each record
 * that they ran, written for these tests and never a real app. Mounted with
 * no stand-ins, on the headless deck and on the simulator, neither runs: the
 * key shows what a quiet mock of the source serves, and a hold on the opener
 * is recorded and goes nowhere. Asked for by name in `real`, the sink or the
 * source runs and the other stays stood in. A mock told to fail writes
 * nothing to the console unless the test asks for its log.
 */
import { LONG_PRESS_MS, STREAM_DECK_PLUS_XL, defineButton, defineDataButton, defineFlow, defineLayout, defineSource } from "@liquideck/core";
import type { SourceLogEntry } from "@liquideck/core";
import { createSimulator } from "@liquideck/simulator";
import { afterEach, describe, expect, it, vi } from "vitest";

import { createHeadlessDeck, createStandIns, mockSource } from "../src/index.js";

/** What the layout's own source and sink did, if they ran: the proof that nothing real ran. */
const ran: string[] = [];

/** The client the overdue key reads; its fetch records that it ran. */
const counts = defineSource({
  name: "counts",
  shape: { overdue: "integer" },
  fetch: () => {
    ran.push("fetch");
    return Promise.resolve({ overdue: 7 });
  },
});

/** The sink the opener's `open` reaches; it records that it ran. */
function openApp(target: string): void {
  ran.push(`open ${target}`);
}

/** A key showing the overdue count, `…` before any. */
const overdue = defineDataButton({
  accepts: { overdue: "integer" },
  render: (data) => ({ type: "text", text: data === undefined ? "…" : String(data.overdue) }),
});

/** A key that opens the app on a hold. */
const opener = defineDataButton({
  accepts: {},
  actions: { open: "string" },
  onPress: (press, act) => {
    if (press.type === "hold") act.open("inbox");
  },
  render: () => ({ type: "text", text: "open" }),
});

/** The sink the announcer's `say` reaches; it records that it ran. */
function announce(words: string): void {
  ran.push(`say ${words}`);
}

/** A flow on a dial that says how many times it was pressed. */
const announcer = defineFlow({
  actions: { say: "string" },
  initialState: 0,
  onEvent: (n, event, act) => {
    if (event.type === "press") {
      act.say(`pressed ${String(n + 1)}`);
      return n + 1;
    }
    return n;
  },
  surface: (n) => ({ strip: { type: "text", text: String(n) } }),
});

/** A key the layout never places. */
const unplaced = defineDataButton({ accepts: {}, render: () => ({ type: "text", text: "nowhere" }) });

/** A counter, placed twice, so no one key is named by it. */
const counter = defineButton({
  initialState: 0,
  onInput: (count) => count + 1,
  render: (count) => ({ type: "text", text: String(count) }),
});

const OVERDUE = { row: 0, column: 0 };
const OPENER = { row: 0, column: 1 };

const layout = defineLayout({
  device: STREAM_DECK_PLUS_XL,
  keys: [
    { slot: OVERDUE, button: overdue, source: counts },
    { slot: OPENER, button: opener, actions: { open: openApp } },
    { slot: { row: 1, column: 0 }, button: counter },
    { slot: { row: 1, column: 1 }, button: counter },
  ],
  flows: [{ dial: 0, flow: announcer, actions: { say: announce } }],
});

/** The overdue count a quiet mock of `counts` serves first: what a key fed by the default stand-in shows. */
async function mockedOverdue(): Promise<string> {
  const event = await mockSource(counts).refresh();
  if (event.type !== "data") {
    throw new Error("the mock was expected to serve data");
  }
  return String(event.data.overdue);
}

afterEach(() => {
  ran.length = 0;
  vi.restoreAllMocks();
});

describe("a headless deck mounted with no stand-ins", () => {
  it("runs neither the layout's source nor its sink, shows the mock's data and records the action", async () => {
    const deck = createHeadlessDeck(layout);
    await deck.advance(counts.cadenceMs);
    deck.down(opener);
    await deck.advance(LONG_PRESS_MS);
    deck.up(opener);

    expect(ran).toEqual([]);
    expect(deck.key(overdue).renders.at(-1)).toEqual({ type: "text", text: await mockedOverdue() });
    expect(deck.key(opener).fired).toEqual([{ action: "open", payload: "inbox" }]);
  });

  it("runs the sink asked for by name, and keeps the source stood in", async () => {
    const deck = createHeadlessDeck(layout, { real: [openApp] });
    await deck.advance(counts.cadenceMs);
    deck.down(OPENER);
    await deck.advance(LONG_PRESS_MS);
    deck.up(OPENER);

    expect(ran).toEqual(["open inbox"]);
    expect(deck.key(OPENER).fired).toEqual([{ action: "open", payload: "inbox" }]);
  });

  it("runs the source asked for by name, and keeps the sink stood in", async () => {
    vi.spyOn(console, "debug").mockImplementation(() => undefined);
    const deck = createHeadlessDeck(layout, { real: [counts] });
    await deck.advance(counts.cadenceMs);
    deck.down(OPENER);
    await deck.advance(LONG_PRESS_MS);
    deck.up(OPENER);

    expect(ran).toEqual(["fetch"]);
    expect(deck.key(OVERDUE).renders.at(-1)).toEqual({ type: "text", text: "7" });
  });

  it("refuses a real source or sink the layout does not name, and a source both supplied and real", () => {
    const stray = defineSource({ name: "weather", shape: { celsius: "number" }, fetch: () => Promise.resolve({ celsius: 1 }) });
    expect(() => createHeadlessDeck(layout, { real: [stray] })).toThrow(/real source "weather" was asked for/);
    expect(() => createHeadlessDeck(layout, { real: [() => undefined] })).toThrow(/binds it nowhere/);
    expect(() => createHeadlessDeck(layout, { sources: [mockSource(counts)], real: [counts] })).toThrow(/both supplied and asked for as real/);
  });

  it("names a key by its button only when the layout places that button once", () => {
    const deck = createHeadlessDeck(layout);
    expect(deck.key(overdue)).toBe(deck.key(OVERDUE));
    expect(() => deck.key(counter)).toThrow(/on 2 slots \(1,0 and 1,1\); name the one you mean by its slot/);
    expect(() => deck.key(defineButton({ initialState: null, onInput: (state) => state, render: () => ({ type: "text", text: "" }) }))).toThrow(
      /places that button nowhere/,
    );
  });
});

describe("the simulator mounted with the stand-ins and nothing else", () => {
  /** The layout on the simulator on a clock the test moves, with the stand-ins made from `options`. */
  function simulate(options: Parameters<typeof createStandIns>[1] = {}) {
    const clock = { now: 0 };
    const standIns = createStandIns(layout, options);
    const simulator = createSimulator({ layout, now: () => clock.now, ...standIns });
    /** Tick, let the first refresh deliver, and hold the opener to the threshold. */
    async function holdOpener(): Promise<void> {
      simulator.tick();
      await simulator.settled();
      clock.now = 10;
      simulator.tick();
      simulator.down(OPENER);
      clock.now += LONG_PRESS_MS;
      simulator.up(OPENER);
      simulator.tick();
    }
    return { simulator, standIns, holdOpener };
  }

  it("runs neither the layout's source nor its sink, shows the mock's data and records the action", async () => {
    const { simulator, standIns, holdOpener } = simulate();
    await holdOpener();

    expect(ran).toEqual([]);
    expect(simulator.displayed(OVERDUE)).toEqual({ type: "text", text: await mockedOverdue() });
    expect(standIns.fired(OPENER)).toEqual([{ action: "open", payload: "inbox" }]);
  });

  it("runs the sink asked for by name, and keeps the source stood in", async () => {
    const { simulator, standIns, holdOpener } = simulate({ real: [openApp] });
    await holdOpener();

    expect(ran).toEqual(["open inbox"]);
    expect(simulator.displayed(OVERDUE)).toEqual({ type: "text", text: await mockedOverdue() });
    expect(standIns.fired(OPENER)).toEqual([{ action: "open", payload: "inbox" }]);
  });

  it("runs the source asked for by name, and keeps the sink stood in", async () => {
    vi.spyOn(console, "debug").mockImplementation(() => undefined);
    const { simulator, standIns, holdOpener } = simulate({ real: [counts] });
    await holdOpener();

    expect(ran).toEqual(["fetch"]);
    expect(simulator.displayed(OVERDUE)).toEqual({ type: "text", text: "7" });
    expect(standIns.fired(OPENER)).toEqual([{ action: "open", payload: "inbox" }]);
  });

  it("refuses a slot no button or flow fires from when asked what it fired", () => {
    const { standIns } = simulate();
    expect(() => standIns.fired({ row: 3, column: 8 })).toThrow(RangeError);
  });

  it("names what fired the way the headless deck does: a key by its button, a flow by its definition or its dial", async () => {
    const { simulator, standIns, holdOpener } = simulate();
    const said = standIns.fired(announcer);
    await holdOpener();
    simulator.pressDial(0);
    simulator.tick();

    expect(ran).toEqual([]);
    expect(standIns.fired(opener)).toEqual([{ action: "open", payload: "inbox" }]);
    expect(said).toEqual([{ action: "say", payload: "pressed 1" }]);
    expect(standIns.fired(0)).toBe(said);
  });

  it("refuses a button placed twice, one placed nowhere, and a dial no flow sits on", () => {
    const { standIns } = simulate();
    expect(() => standIns.fired(counter)).toThrow(/2 places \(slot 1,0 and slot 1,1\)/);
    expect(() => standIns.fired(unplaced)).toThrow(/nowhere/);
    expect(() => standIns.fired(5)).toThrow(/dial 5/);
  });
});

describe("a mock told to fail", () => {
  /** Every console method a source's log could reach, spied on. */
  function console_() {
    return (["debug", "info", "log", "warn", "error"] as const).map((method) => vi.spyOn(console, method).mockImplementation(() => undefined));
  }

  it("writes nothing to the console by default", async () => {
    const spies = console_();
    const mock = mockSource(counts);
    mock.fail("the app is not running");
    await mock.refresh();
    for (const spy of spies) {
      expect(spy).not.toHaveBeenCalled();
    }
  });

  it("logs the failure to a test that asks for the log", async () => {
    const logged: SourceLogEntry[] = [];
    const mock = mockSource(counts, { log: (entry) => logged.push(entry) });
    mock.fail("the app is not running");
    await mock.refresh();
    expect(logged).toMatchObject([{ source: "counts", event: { type: "failure", message: "the app is not running" } }]);
  });
});
