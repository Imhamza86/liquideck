/**
 * A sink that may fail. A sink may return a promise; when it rejects, or
 * the sink throws, the sink `bindActions` bound reports the failure to the
 * sink log, naming the action and the placement that fired it, and never
 * throws into the event. Nothing waits for a sink, and a sink feeds nothing
 * back, so the next action of the same event runs, the next event runs, and
 * the key shows what it would have shown had the sink succeeded.
 */
import { afterEach, describe, expect, expectTypeOf, it, vi } from "vitest";

import { STREAM_DECK_PLUS_XL, bindActions, createButton, createFlow, defineDataButton, defineFlow, defineLayout, level } from "../src/index.js";
import type { SinkFailure } from "../src/index.js";

/** A key that opens a list on a hold and says which on a tap, then counts presses. */
const opener = defineDataButton({
  accepts: { pastDue: "integer" },
  actions: { open: "string", announce: "none" },
  onPress: (press, act) => {
    act.open(press.type === "hold" ? "past due" : "today");
    act.announce();
  },
  render: (counts) => ({ type: "text", text: counts ? String(counts.pastDue) : "…" }),
});

/** A dial whose children are two levels, fired as `volume.set` and `brightness.set`. */
const startMode = "volume" as "volume" | "brightness";
const avDial = defineFlow({
  children: { volume: level({ from: 50 }), brightness: level({ from: 80 }) },
  initialState: startMode,
  onEvent: (mode, event) => (event.type === "press" ? (mode === "volume" ? "brightness" : "volume") : mode),
  route: (mode) => mode,
  surface: (mode, levels) => ({ strip: { type: "text", text: `${mode}\n${String(levels[mode])}` } }),
});

/** Wait for every promise already settled to have its handlers run. */
async function settle(): Promise<void> {
  await new Promise((resolve) => setTimeout(resolve, 0));
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe("a sink that may fail, in the types", () => {
  it("binds a sink that returns a promise, one that returns nothing, and one that returns a value", () => {
    const layout = defineLayout({
      device: STREAM_DECK_PLUS_XL,
      keys: [
        { slot: { row: 0, column: 0 }, button: opener, actions: { open: (list: string) => Promise.resolve(list.length), announce: () => undefined } },
        {
          slot: { row: 0, column: 1 },
          button: opener,
          actions: {
            open: async (list: string): Promise<void> => {
              await Promise.resolve(list);
            },
            announce: (): void => undefined,
          },
        },
        { slot: { row: 0, column: 2 }, button: opener, actions: { open: (list: string) => [list].push(list), announce: () => 1 } },
      ],
      flows: [{ flow: avDial, dial: 0, actions: { volume: { set: (n: number) => Promise.resolve(n) }, brightness: { set: (): void => undefined } } }],
    });
    expect(layout.keys).toHaveLength(3);
  });

  it("still refuses a sink with the wrong payload, on a key and on a flow", () => {
    defineLayout({
      device: STREAM_DECK_PLUS_XL,
      keys: [
        // @ts-expect-error `open` carries a string, and this sink needs a number, whatever it returns.
        { slot: { row: 0, column: 0 }, button: opener, actions: { open: (n: number) => Promise.resolve(n), announce: () => undefined } },
      ],
    });
    defineLayout({
      device: STREAM_DECK_PLUS_XL,
      keys: [],
      // @ts-expect-error `volume.set` carries a number, and this sink needs a string.
      flows: [{ flow: avDial, dial: 0, actions: { volume: { set: (s: string) => Promise.resolve(s) }, brightness: { set: () => undefined } } }],
    });
  });

  it("hands the reducer an act that returns nothing, so it has no promise to wait on", () => {
    defineDataButton({
      accepts: { pastDue: "integer" },
      actions: { open: "string" },
      onPress: (_press, act) => {
        expectTypeOf(act.open).returns.toBeVoid();
      },
      render: () => ({ type: "text", text: "" }),
    });
  });
});

describe("bindActions reports a sink's failure", () => {
  /** A layout of one opener key bound to the given sinks, and what its sink log heard. */
  function mounted(sinks: { open: (list: string) => unknown; announce: () => unknown }) {
    const placement = { slot: { row: 0, column: 1 }, button: opener, actions: sinks } as const;
    const layout = defineLayout({ device: STREAM_DECK_PLUS_XL, keys: [placement] });
    const failures: SinkFailure[] = [];
    const button = createButton(placement.button, bindActions(layout, [], { log: (failure) => failures.push(failure) }).get(placement));
    return { placement, button, failures };
  }

  it("reports a rejection once, naming the action and the key, and the key looks as it would have", async () => {
    const error = new Error("OmniFocus is not installed");
    const { placement, button, failures } = mounted({ open: () => Promise.reject(error), announce: () => undefined });
    expect(button.deliver({ type: "data", data: { pastDue: 3 } })).toEqual({ type: "text", text: "3" });
    expect(button.deliver({ type: "hold" })).toEqual({ type: "text", text: "3" });
    expect(failures).toEqual([]);
    await settle();
    expect(failures).toEqual([{ action: "open", placement, message: "OmniFocus is not installed", cause: error }]);
  });

  it("reports a throw at once, and never throws into the event", () => {
    const error = new Error("no such list");
    const { placement, button, failures } = mounted({
      open: () => {
        throw error;
      },
      announce: () => undefined,
    });
    expect(() => button.deliver({ type: "tap" })).not.toThrow();
    expect(failures).toEqual([{ action: "open", placement, message: "no such list", cause: error }]);
  });

  it("names a rejection with something other than an error by the value itself", async () => {
    // eslint-disable-next-line @typescript-eslint/prefer-promise-reject-errors -- a sink may reject with anything, and the deck must still name it.
    const { failures, button } = mounted({ open: () => Promise.reject(404), announce: () => undefined });
    button.deliver({ type: "tap" });
    await settle();
    expect(failures.map(({ message, cause }) => ({ message, cause }))).toEqual([{ message: "404", cause: 404 }]);
  });

  it("runs the next action of the same event after one fails, and the next event too", async () => {
    const reached: string[] = [];
    const { button, failures } = mounted({
      open: (list) => {
        reached.push(`open ${list}`);
        throw new Error("no such list");
      },
      announce: () => {
        reached.push("announce");
        return Promise.reject(new Error("no voice"));
      },
    });
    button.deliver({ type: "tap" });
    button.deliver({ type: "hold" });
    expect(reached).toEqual(["open today", "announce", "open past due", "announce"]);
    await settle();
    expect(failures.map(({ action, message }) => `${action}: ${message}`)).toEqual([
      "open: no such list",
      "open: no such list",
      "announce: no voice",
      "announce: no voice",
    ]);
  });

  it("does not wait for a sink before the next action or the next event", () => {
    const started: string[] = [];
    const { button } = mounted({
      open: (list) => {
        started.push(`open ${list}`);
        return new Promise(() => undefined);
      },
      announce: () => started.push("announce"),
    });
    button.deliver({ type: "tap" });
    button.deliver({ type: "tap" });
    expect(started).toEqual(["open today", "announce", "open today", "announce"]);
  });

  it("reports nothing for a sink that succeeds, synchronously or not", async () => {
    const { button, failures } = mounted({ open: () => Promise.resolve(), announce: () => 7 });
    button.deliver({ type: "hold" });
    await settle();
    expect(failures).toEqual([]);
  });

  it("names a flow's child action by its dotted name and the flow on its dial", async () => {
    const error = new Error("the display is asleep");
    const placement = { flow: avDial, dial: 1, actions: { volume: { set: () => undefined }, brightness: { set: () => Promise.reject(error) } } } as const;
    const layout = defineLayout({ device: STREAM_DECK_PLUS_XL, keys: [], flows: [placement] });
    const failures: SinkFailure[] = [];
    const flow = createFlow(placement.flow, bindActions(layout, [], { log: (failure) => failures.push(failure) }).get(placement));
    flow.deliver({ type: "press" });
    expect(flow.deliver({ type: "rotate", ticks: 2 })).toEqual({ strip: { type: "text", text: "brightness\n82" } });
    await settle();
    expect(failures).toEqual([{ action: "brightness.set", placement, message: "the display is asleep", cause: error }]);
  });

  it("writes to the console by default, naming the action and the place", () => {
    const console = vi.spyOn(globalThis.console, "error").mockImplementation(() => undefined);
    const error = new Error("no such list");
    const placement = {
      slot: { row: 0, column: 1 },
      button: opener,
      actions: {
        open: () => {
          throw error;
        },
        announce: () => undefined,
      },
    } as const;
    const layout = defineLayout({ device: STREAM_DECK_PLUS_XL, keys: [placement] });
    createButton(placement.button, bindActions(layout).get(placement)).deliver({ type: "tap" });
    expect(console).toHaveBeenCalledExactlyOnceWith('[liquideck] action "open" on key 0,1 failed: no such list', error);
  });
});
