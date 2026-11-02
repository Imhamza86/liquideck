/**
 * The adapter hosts a layout on a deck: a key slot that appears gets its
 * button's image, a key-down/key-up pair on it is measured on the adapter's
 * clock and is one tap when short or one hold when long (core's
 * `LONG_PRESS_MS` draws the line), every image is a base64 SVG, and the
 * layout's sources are polled on their cadences from the adapter's own
 * timer, their data drawn on the keys that show them. Proven against the
 * fake SDK, which also fails on anything the real app would get wrong
 * silently.
 */
import { KEY_IMAGE_MS, LONG_PRESS_MS, STREAM_DECK_PLUS_XL, defineButton, defineFlow, defineLayout, defineSource, level, pulse } from "@liquideck/core";
import type { DeckLayout, InputEvent, SourceLogEntry } from "@liquideck/core";
import { describe, expect, it } from "vitest";

import { mountLayout } from "../src/adapter.js";
import type { Ticker } from "../src/adapter.js";
import { createFakeSdk } from "./fake-sdk.js";

/** A button that pulses until tapped, like the sample deck's attention key. */
const attention = defineButton({
  initialState: true,
  onInput: (asking) => !asking,
  render: (asking) =>
    asking
      ? { type: "effect", effect: pulse, params: { frame: { type: "icon", icon: "bell", color: "#ff3b30" }, periodMs: 1200 } }
      : { type: "icon", icon: "bell", color: "#ff3b30", glow: 0 },
});

/**
 * A clock and timer a test moves by hand: `run(ms)` advances the clock in
 * steps, firing due callbacks in order, so the adapter's ticks land at the
 * same instants the fake deck's FIFO is judged against.
 */
function manualTicker(): Ticker & { readonly run: (ms: number, stepMs?: number) => void } {
  let time = 0;
  const due: { at: number; callback: () => void; live: boolean }[] = [];
  return {
    now: () => time,
    after: (ms, callback) => {
      const entry = { at: time + ms, callback, live: true };
      due.push(entry);
      return () => {
        entry.live = false;
      };
    },
    run: (ms, stepMs = 1) => {
      const end = time + ms;
      while (time < end) {
        time = Math.min(end, time + stepMs);
        for (const entry of due.splice(0).sort((a, b) => a.at - b.at)) {
          if (!entry.live) {
            continue;
          }
          if (entry.at <= time) {
            entry.callback();
          } else {
            due.push(entry);
          }
        }
      }
    },
  };
}

/** The same counter the sample user project defines, written here so this test owns its fixture. */
const counter = defineButton({
  initialState: 0,
  onInput: (count) => count + 1,
  render: (count) => ({ type: "text", text: String(count) }),
});

/** A button that shows every event it has received, as text. */
const recorder = defineButton({
  initialState: [] as readonly InputEvent[],
  onInput: (seen, event) => [...seen, event],
  render: (seen) => ({ type: "text", text: seen.map((event) => event.type).join(",") }),
});

const counterSlot = { row: 0, column: 0 };

/** Let every pending refresh and image command settle. */
function settle(): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, 0);
  });
}

/** The sample deck: the counter on the top-left key. */
const sampleLayout: DeckLayout = { device: STREAM_DECK_PLUS_XL, keys: [{ slot: counterSlot, button: counter }] };

const PREFIX = "data:image/svg+xml;base64,";

/** The SVG inside a key image. */
function svgOf(image: string | undefined): string {
  expect(image?.startsWith(PREFIX)).toBe(true);
  return Buffer.from((image ?? "").slice(PREFIX.length), "base64").toString("utf8");
}

describe("mountLayout on the fake deck", () => {
  it("shows 1 on the counter's key after one key-down/key-up, with exactly one setImage", () => {
    const sdk = createFakeSdk();
    mountLayout(sdk, sampleLayout);
    const context = sdk.appear(counterSlot);
    const before = sdk.calls.length;

    sdk.keyDown(context);
    sdk.keyUp(context);

    const sent = sdk.calls.slice(before);
    expect(sent).toHaveLength(1);
    expect(sent[0]?.context).toBe(context);
    const svg = svgOf(sent[0]?.image);
    expect(svg.startsWith("<svg")).toBe(true);
    expect(svg).toContain(">1</tspan>");
  });

  it("draws the button's initial look when its slot appears", () => {
    const sdk = createFakeSdk();
    mountLayout(sdk, sampleLayout);
    const context = sdk.appear(counterSlot);
    expect(sdk.calls).toHaveLength(1);
    expect(svgOf(sdk.imageAt(context))).toContain(">0</tspan>");
  });

  it("renders at the device's key image size", () => {
    const sdk = createFakeSdk();
    mountLayout(sdk, sampleLayout);
    const context = sdk.appear(counterSlot);
    expect(svgOf(sdk.imageAt(context))).toContain('width="144"');
  });

  it("counts each tap once across several taps", () => {
    const sdk = createFakeSdk();
    mountLayout(sdk, sampleLayout);
    const context = sdk.appear(counterSlot);
    sdk.tap(context);
    sdk.tap(context);
    sdk.tap(context);
    expect(sdk.calls).toHaveLength(4);
    expect(svgOf(sdk.imageAt(context))).toContain(">3</tspan>");
  });

  it("ignores a key-up with no key-down before it", () => {
    const sdk = createFakeSdk();
    mountLayout(sdk, sampleLayout);
    const context = sdk.appear(counterSlot);
    sdk.keyUp(context);
    expect(sdk.calls).toHaveLength(1);
    expect(svgOf(sdk.imageAt(context))).toContain(">0</tspan>");
  });

  it("delivers nothing on key-down alone: a tap completes on key-up", () => {
    const sdk = createFakeSdk();
    mountLayout(sdk, sampleLayout);
    const context = sdk.appear(counterSlot);
    sdk.keyDown(context);
    expect(sdk.calls).toHaveLength(1);
  });

  it("leaves a key slot with no placement alone", () => {
    const sdk = createFakeSdk();
    mountLayout(sdk, sampleLayout);
    const context = sdk.appear({ row: 2, column: 5 });
    sdk.tap(context);
    expect(sdk.calls).toHaveLength(0);
  });

  it("leaves dials no flow sits on, and multi-action slots, alone", () => {
    const sdk = createFakeSdk();
    mountLayout(sdk, sampleLayout);
    const dial = sdk.appear({ row: 0, column: 0 }, "Encoder");
    sdk.rotate(dial, 2);
    sdk.pressDial(dial);
    const multi = sdk.appearInMultiAction();
    sdk.tap(multi);
    expect(sdk.calls).toHaveLength(0);
  });

  it("keeps a button's state while its slot is hidden and redraws it when the slot reappears", () => {
    const sdk = createFakeSdk();
    mountLayout(sdk, sampleLayout);
    const first = sdk.appear(counterSlot);
    sdk.tap(first);
    sdk.disappear(first);

    const second = sdk.appear(counterSlot);
    expect(second).not.toBe(first);
    expect(svgOf(sdk.imageAt(second))).toContain(">1</tspan>");
  });

  it("drops a press that was held across the slot disappearing", () => {
    const sdk = createFakeSdk();
    mountLayout(sdk, sampleLayout);
    const context = sdk.appear(counterSlot);
    sdk.keyDown(context);
    sdk.disappear(context);
    const again = sdk.appear(counterSlot);
    sdk.keyUp(again);
    expect(svgOf(sdk.imageAt(again))).toContain(">0</tspan>");
  });

  it("keeps the state of each slot's button apart", () => {
    const sdk = createFakeSdk();
    const other = { row: 3, column: 8 };
    mountLayout(sdk, {
      device: STREAM_DECK_PLUS_XL,
      keys: [
        { slot: counterSlot, button: recorder },
        { slot: other, button: recorder },
      ],
    });
    const a = sdk.appear(counterSlot);
    const b = sdk.appear(other);
    sdk.tap(a);
    expect(svgOf(sdk.imageAt(a))).toContain(">tap</tspan>");
    expect(svgOf(sdk.imageAt(b))).toContain("></tspan>");
  });

  describe("with a placement that names a source", () => {
    /** A key showing the count it was last fed, `?` before any, with `!` while the count is stale. */
    const overdueCount = defineButton({
      accepts: { overdue: "integer" },
      initialState: undefined as number | undefined,
      onInput: (count, event) => (event.type === "data" ? event.data.overdue : count),
      render: (count, { stale }) => ({ type: "text", text: `${count === undefined ? "?" : String(count)}${stale ? "!" : ""}` }),
    });

    /** A client whose answers the test scripts: each fetch returns the next, a thrown Error failing it. */
    function scripted(cadenceMs: number, answers: readonly (number | Error)[]) {
      let fetches = 0;
      const definition = defineSource({
        name: "task-counts",
        shape: { overdue: "integer" },
        cadenceMs,
        fetch: () => {
          const answer = answers[Math.min(fetches, answers.length - 1)];
          fetches += 1;
          return answer instanceof Error ? Promise.reject(answer) : Promise.resolve({ overdue: answer ?? 0 });
        },
      });
      return { definition, fetches: () => fetches };
    }

    /** A deck on a manual clock hosting the overdue key fed from a scripted client, with its source log recorded. */
    function hosted(answers: readonly (number | Error)[]) {
      const ticker = manualTicker();
      const sdk = createFakeSdk({ now: ticker.now });
      const client = scripted(1_000, answers);
      const logged: SourceLogEntry[] = [];
      mountLayout(
        sdk,
        { device: STREAM_DECK_PLUS_XL, keys: [{ slot: counterSlot, button: overdueCount, source: client.definition }] },
        {
          ticker,
          sourceLog: (entry) => {
            logged.push(entry);
          },
        },
      );
      return { ticker, sdk, client, logged };
    }

    it("refreshes the source as soon as the layout is mounted, so a slot that appears later shows the data", async () => {
      const { sdk, client } = hosted([3]);
      await settle();
      expect(client.fetches()).toBe(1);

      const context = sdk.appear(counterSlot);

      expect(svgOf(sdk.imageAt(context))).toContain(">3</tspan>");
    });

    it("draws what each refresh delivers on the visible key, once per cadence", async () => {
      const { ticker, sdk, client } = hosted([3, 4, 5]);
      const context = sdk.appear(counterSlot);
      await settle();
      expect(svgOf(sdk.imageAt(context))).toContain(">3</tspan>");

      ticker.run(999, 999);
      await settle();
      expect(client.fetches()).toBe(1);
      ticker.run(1, 1);
      await settle();
      expect(svgOf(sdk.imageAt(context))).toContain(">4</tspan>");

      ticker.run(1_000, 1_000);
      await settle();
      expect(svgOf(sdk.imageAt(context))).toContain(">5</tspan>");
      // The look at mount, then one image per delivery: nothing drawn between.
      expect(sdk.calls).toHaveLength(4);
    });

    it("keeps the last count on the key marked stale once the source fails, and logs the failure", async () => {
      const { ticker, sdk, logged } = hosted([3, new Error("OmniFocus is not running")]);
      const context = sdk.appear(counterSlot);
      await settle();

      ticker.run(1_000, 1_000);
      await settle();

      expect(svgOf(sdk.imageAt(context))).toContain(">3!</tspan>");
      expect(logged.map((entry) => entry.event)).toEqual([
        { type: "data", data: { overdue: 3 } },
        { type: "failure", message: "OmniFocus is not running" },
      ]);
    });

    it("keeps polling while the slot is hidden and shows the current data when it reappears", async () => {
      const { ticker, sdk, client } = hosted([3, 4]);
      const first = sdk.appear(counterSlot);
      await settle();
      sdk.disappear(first);

      ticker.run(1_000, 1_000);
      await settle();
      expect(client.fetches()).toBe(2);

      const second = sdk.appear(counterSlot);
      expect(svgOf(sdk.imageAt(second))).toContain(">4</tspan>");
    });

    it("reports a source whose subscriber threw instead of letting the rejection escape", async () => {
      const ticker = manualTicker();
      const sdk = createFakeSdk({ now: ticker.now });
      const throwing = defineButton({
        accepts: { overdue: "integer" },
        initialState: 0,
        onInput: (): number => {
          throw new Error("the key's onInput threw");
        },
        render: (n) => ({ type: "text", text: String(n) }),
      });
      const reported: unknown[] = [];
      mountLayout(
        sdk,
        { device: STREAM_DECK_PLUS_XL, keys: [{ slot: counterSlot, button: throwing, source: scripted(1_000, [3]).definition }] },
        {
          ticker,
          sourceLog: () => undefined,
          report: (error) => {
            reported.push(error);
          },
        },
      );
      await settle();
      expect(reported).toEqual([new Error("the key's onInput threw")]);
    });
  });

  it("refuses a layout with a slot outside the key grid", () => {
    const sdk = createFakeSdk();
    expect(() => {
      mountLayout(sdk, { device: STREAM_DECK_PLUS_XL, keys: [{ slot: { row: 4, column: 0 }, button: counter }] });
    }).toThrow(RangeError);
    expect(() => {
      mountLayout(sdk, { device: STREAM_DECK_PLUS_XL, keys: [{ slot: { row: 0, column: 9 }, button: counter }] });
    }).toThrow(RangeError);
  });

  it("refuses a layout that places two buttons on one slot", () => {
    const sdk = createFakeSdk();
    expect(() => {
      mountLayout(sdk, {
        device: STREAM_DECK_PLUS_XL,
        keys: [
          { slot: counterSlot, button: counter },
          { slot: { row: 0, column: 0 }, button: recorder },
        ],
      });
    }).toThrow(RangeError);
  });

  it("hosts a slot on a device core has no facts for, by coordinates, and logs it once", () => {
    const sdk = createFakeSdk();
    const logged: string[] = [];
    mountLayout(sdk, sampleLayout, {
      log: (message) => {
        logged.push(message);
      },
    });
    const first = sdk.appearOnDevice(counterSlot, 7);
    sdk.appearOnDevice({ row: 1, column: 1 }, 7);
    sdk.tap(first);
    expect(svgOf(sdk.imageAt(first))).toContain(">1</tspan>");
    expect(logged).toHaveLength(1);
    expect(logged[0]).toContain("type 7");
  });

  it("logs nothing for a device core knows", () => {
    const sdk = createFakeSdk();
    const logged: string[] = [];
    mountLayout(sdk, sampleLayout, {
      log: (message) => {
        logged.push(message);
      },
    });
    sdk.appear(counterSlot);
    sdk.appearOnDevice(counterSlot, 3);
    expect(logged).toEqual([]);
  });

  it("reports a failed image command instead of throwing", async () => {
    const sdk = createFakeSdk();
    const failure = new Error("socket closed");
    const failing = { ...sdk, setImage: () => Promise.reject(failure) };
    const reported: unknown[] = [];
    mountLayout(failing, sampleLayout, {
      report: (error) => {
        reported.push(error);
      },
    });
    sdk.appear(counterSlot);
    await Promise.resolve();
    expect(reported).toEqual([failure]);
  });

  describe("with the pulse running", () => {
    const attentionSlot = { row: 0, column: 2 };
    const layout: DeckLayout = { device: STREAM_DECK_PLUS_XL, keys: [{ slot: attentionSlot, button: attention }] };

    it("redraws the key at the scheduler's pace, within the fake's frame budget", () => {
      const ticker = manualTicker();
      const sdk = createFakeSdk({ now: ticker.now });
      mountLayout(sdk, layout, { ticker });
      const context = sdk.appear(attentionSlot);

      ticker.run(1200);

      const images = sdk.calls.filter((call) => call.context === context).map((call) => call.image);
      // 20 frames per second over one period, give or take the end points.
      expect(images.length).toBeGreaterThanOrEqual(20);
      expect(images.length).toBeLessThanOrEqual(26);
      expect(new Set(images).size).toBeGreaterThan(10);
      expect(svgOf(images[0])).toContain('stop-opacity="0"');
      expect(images.some((image) => svgOf(image).includes('stop-opacity="1"'))).toBe(true);
    });

    it("stops redrawing once a tap settles the key, and resumes on the next tap", () => {
      const ticker = manualTicker();
      const sdk = createFakeSdk({ now: ticker.now });
      mountLayout(sdk, layout, { ticker });
      const context = sdk.appear(attentionSlot);
      ticker.run(300);

      sdk.tap(context);
      const settledAt = sdk.calls.length;
      ticker.run(1000);
      expect(sdk.calls.length).toBeLessThanOrEqual(settledAt + 1);
      expect(svgOf(sdk.imageAt(context))).toContain('stop-opacity="0"');

      sdk.tap(context);
      ticker.run(500);
      expect(sdk.calls.length).toBeGreaterThan(settledAt + 5);
    });

    it("stops redrawing a key whose slot disappeared", () => {
      const ticker = manualTicker();
      const sdk = createFakeSdk({ now: ticker.now });
      mountLayout(sdk, layout, { ticker });
      const context = sdk.appear(attentionSlot);
      ticker.run(300);
      sdk.disappear(context);
      const count = sdk.calls.length;
      ticker.run(1000);
      expect(sdk.calls.length).toBe(count);
    });

    it("keeps every key on a full deck of pulses inside the frame budget", () => {
      const ticker = manualTicker();
      const sdk = createFakeSdk({ now: ticker.now });
      const keys = [];
      for (let row = 0; row < 4; row += 1) {
        for (let column = 0; column < 9; column += 1) {
          keys.push({ slot: { row, column }, button: attention });
        }
      }
      mountLayout(sdk, { device: STREAM_DECK_PLUS_XL, keys }, { ticker });
      for (const { slot } of keys) {
        sdk.appear(slot);
      }

      // The fake throws from setImage on any image that would wait over the
      // backlog limit; the adapter reports rather than throws, so count.
      ticker.run(2000, 0.5);
      expect(sdk.calls.length).toBeLessThanOrEqual(2000 / KEY_IMAGE_MS + 50 / KEY_IMAGE_MS);
      expect(sdk.calls.length).toBeGreaterThan(36 * 10);
    });
  });
});

describe("mountLayout measuring each press on the clock", () => {
  /** A button that opens something on a hold and ignores a tap, like a task count that opens its list. */
  const opener = defineButton({
    actions: { open: "string" },
    initialState: 0,
    onInput: (state, event, act) => {
      if (event.type === "hold") {
        act.open("past due");
      }
      return state;
    },
    render: (state) => ({ type: "text", text: String(state) }),
  });
  const openerSlot = { row: 2, column: 0 };

  /** The counter and the opener on a deck with a manual clock, with every press line the adapter logs recorded. */
  function withClock() {
    const opened: string[] = [];
    const logged: string[] = [];
    const layout = defineLayout({
      device: STREAM_DECK_PLUS_XL,
      keys: [
        { slot: counterSlot, button: counter },
        {
          slot: openerSlot,
          button: opener,
          actions: {
            open: (what: string) => {
              opened.push(what);
            },
          },
        },
      ],
    });
    const ticker = manualTicker();
    const sdk = createFakeSdk({ now: ticker.now });
    mountLayout(sdk, layout, {
      ticker,
      inputLog: (message) => {
        logged.push(message);
      },
    });
    return { sdk, ticker, opened, logged };
  }

  it("delivers a pair held just under the threshold as a tap and logs it with the length measured", () => {
    const { sdk, ticker, logged } = withClock();
    const context = sdk.appear(counterSlot);
    sdk.keyDown(context);
    ticker.run(LONG_PRESS_MS - 1);
    sdk.keyUp(context);
    expect(svgOf(sdk.imageAt(context))).toContain(">1</tspan>");
    expect(logged).toEqual(["key 0,0: tap (499 ms)"]);
  });

  it("delivers a pair held for the threshold as a hold, which fires the button's action, and logs it", () => {
    const { sdk, ticker, opened, logged } = withClock();
    const context = sdk.appear(openerSlot);
    sdk.keyDown(context);
    ticker.run(LONG_PRESS_MS);
    sdk.keyUp(context);
    expect(opened).toEqual(["past due"]);
    expect(logged).toEqual(["key 2,0: hold (500 ms)"]);
  });

  it("fires nothing for a tap on the button that acts on a hold", () => {
    const { sdk, ticker, opened, logged } = withClock();
    const context = sdk.appear(openerSlot);
    ticker.run(KEY_IMAGE_MS);
    sdk.tap(context);
    expect(opened).toEqual([]);
    expect(logged).toEqual(["key 2,0: tap (0 ms)"]);
  });

  it("hears a tap as a tap however many taps came before, each measured on its own", () => {
    const { sdk, ticker, logged } = withClock();
    const context = sdk.appear(counterSlot);
    ticker.run(KEY_IMAGE_MS);
    sdk.keyDown(context);
    ticker.run(120);
    sdk.keyUp(context);
    ticker.run(KEY_IMAGE_MS);
    sdk.keyDown(context);
    ticker.run(30);
    sdk.keyUp(context);
    expect(svgOf(sdk.imageAt(context))).toContain(">2</tspan>");
    expect(logged).toEqual(["key 0,0: tap (120 ms)", "key 0,0: tap (30 ms)"]);
  });

  it("logs nothing for a key-up with no key-down before it", () => {
    const { sdk, logged } = withClock();
    const context = sdk.appear(counterSlot);
    sdk.keyUp(context);
    expect(logged).toEqual([]);
  });

  it("logs nothing by default", () => {
    const ticker = manualTicker();
    const sdk = createFakeSdk({ now: ticker.now });
    mountLayout(sdk, sampleLayout, { ticker });
    const context = sdk.appear(counterSlot);
    sdk.keyDown(context);
    ticker.run(LONG_PRESS_MS);
    expect(() => {
      sdk.keyUp(context);
    }).not.toThrow();
    expect(svgOf(sdk.imageAt(context))).toContain(">1</tspan>");
  });
});

describe("mountLayout with a flow on a dial", () => {
  /** Which level the dial turns. */
  type Mode = "volume" | "brightness";
  const startMode = "volume" as Mode;
  const avDial = defineFlow({
    children: { volume: level({ from: 50 }), brightness: level({ from: 80 }) },
    initialState: startMode,
    onEvent: (mode, event) => (event.type === "press" ? (mode === "volume" ? "brightness" : "volume") : mode),
    route: (mode) => mode,
    surface: (mode, levels) => ({ strip: { type: "text", text: `${mode}\n${String(levels[mode])}` } }),
  });

  /** The dial on dial 1 beside the counter, with recorders as the layout's sinks and the press lines logged. */
  function withDial() {
    const fired: string[] = [];
    const logged: string[] = [];
    const record = (name: string) => (value: number) => {
      fired.push(`${name} ${String(value)}`);
    };
    const layout = defineLayout({
      device: STREAM_DECK_PLUS_XL,
      keys: [{ slot: counterSlot, button: counter }],
      flows: [{ flow: avDial, dial: 1, actions: { volume: { set: record("volume") }, brightness: { set: record("brightness") } } }],
    });
    const ticker = manualTicker();
    const sdk = createFakeSdk({ now: ticker.now });
    mountLayout(sdk, layout, {
      ticker,
      inputLog: (message) => {
        logged.push(message);
      },
    });
    return { sdk, ticker, fired, logged };
  }

  /** The lines of text in a slice image. */
  function linesOf(image: string | undefined): string[] {
    return [...svgOf(image).matchAll(/<tspan[^>]*>([^<]*)<\/tspan>/g)].map((match) => match[1] ?? "");
  }

  it("draws the flow's surface on the slice when the dial's slot appears, at the slice's size", () => {
    const { sdk } = withDial();
    const dial = sdk.appear({ row: 0, column: 1 }, "Encoder");
    expect(sdk.calls).toEqual([{ method: "setFeedback", context: dial, image: expect.any(String) as unknown }]);
    const svg = svgOf(sdk.imageAt(dial));
    expect(svg).toContain('width="200"');
    expect(svg).toContain('height="100"');
    expect(linesOf(sdk.imageAt(dial))).toEqual(["volume", "50"]);
  });

  it("turns one dial-rotate into one rotate for the flow and fires the bound sink", () => {
    const { sdk, ticker, fired } = withDial();
    const dial = sdk.appear({ row: 0, column: 1 }, "Encoder");
    ticker.run(KEY_IMAGE_MS);
    sdk.rotate(dial, 3);
    expect(linesOf(sdk.imageAt(dial))).toEqual(["volume", "53"]);
    expect(fired).toEqual(["volume 53"]);
  });

  it("turns a dial-down/dial-up pair into one press, which switches the mode", () => {
    const { sdk, ticker, fired, logged } = withDial();
    const dial = sdk.appear({ row: 0, column: 1 }, "Encoder");
    ticker.run(KEY_IMAGE_MS);
    sdk.dialDown(dial);
    expect(linesOf(sdk.imageAt(dial))).toEqual(["volume", "50"]);
    sdk.dialUp(dial);
    expect(linesOf(sdk.imageAt(dial))).toEqual(["brightness", "80"]);
    ticker.run(KEY_IMAGE_MS);
    sdk.rotate(dial, -1);
    expect(linesOf(sdk.imageAt(dial))).toEqual(["brightness", "79"]);
    expect(fired).toEqual(["brightness 79"]);
    expect(logged).toEqual(["dial 1: press (0 ms)"]);
  });

  it("turns a dial held past the threshold into one hold, which this flow leaves unread, and logs it", () => {
    const { sdk, ticker, fired, logged } = withDial();
    const dial = sdk.appear({ row: 0, column: 1 }, "Encoder");
    ticker.run(KEY_IMAGE_MS);
    sdk.dialDown(dial);
    ticker.run(LONG_PRESS_MS + 112);
    sdk.dialUp(dial);
    expect(linesOf(sdk.imageAt(dial))).toEqual(["volume", "50"]);
    expect(fired).toEqual([]);
    expect(logged).toEqual(["dial 1: hold (612 ms)"]);
  });

  it("switches the mode on a pair held just under the threshold", () => {
    const { sdk, ticker, logged } = withDial();
    const dial = sdk.appear({ row: 0, column: 1 }, "Encoder");
    ticker.run(KEY_IMAGE_MS);
    sdk.dialDown(dial);
    ticker.run(LONG_PRESS_MS - 1);
    sdk.dialUp(dial);
    expect(linesOf(sdk.imageAt(dial))).toEqual(["brightness", "80"]);
    expect(logged).toEqual(["dial 1: press (499 ms)"]);
  });

  it("ignores a dial-up with no dial-down before it", () => {
    const { sdk } = withDial();
    const dial = sdk.appear({ row: 0, column: 1 }, "Encoder");
    sdk.dialUp(dial);
    expect(sdk.calls).toHaveLength(1);
  });

  it("keeps the flow's state while its dial is hidden and redraws it when the dial reappears", () => {
    const { sdk, ticker } = withDial();
    const dial = sdk.appear({ row: 0, column: 1 }, "Encoder");
    ticker.run(KEY_IMAGE_MS);
    sdk.pressDial(dial);
    sdk.disappear(dial);
    ticker.run(KEY_IMAGE_MS);
    const again = sdk.appear({ row: 0, column: 1 }, "Encoder");
    expect(linesOf(sdk.imageAt(again))).toEqual(["brightness", "80"]);
  });

  it("leaves the counter's key as it was: a turn reaches no button and a tap reaches no flow", () => {
    const { sdk, ticker } = withDial();
    const dial = sdk.appear({ row: 0, column: 1 }, "Encoder");
    const key = sdk.appear(counterSlot);
    ticker.run(KEY_IMAGE_MS);
    sdk.rotate(dial, 1);
    ticker.run(KEY_IMAGE_MS);
    sdk.tap(key);
    expect(svgOf(sdk.imageAt(key))).toContain(">1</tspan>");
    expect(sdk.calls.filter((call) => call.context === key)).toHaveLength(2);
    expect(sdk.calls.filter((call) => call.context === dial)).toHaveLength(2);
  });

  it("refuses a flow on a dial the device lacks", () => {
    const layout: DeckLayout = {
      device: STREAM_DECK_PLUS_XL,
      keys: [],
      flows: [{ flow: avDial, dial: 6, actions: { volume: { set: () => undefined }, brightness: { set: () => undefined } } }],
    };
    expect(() => {
      mountLayout(createFakeSdk(), layout);
    }).toThrow(RangeError);
  });
});

describe("mountLayout with a flow on keys", () => {
  /** A one-step cascade over a fixed list: home toggles the row, a task key completes the task. */
  interface Task {
    readonly id: string;
    readonly title: string;
  }
  interface Cascade {
    readonly tasks: readonly Task[];
    readonly open: boolean;
  }
  /** Two tasks to start with, closed; no source here, so the flow owns its list. */
  const twoTasks: Cascade = { tasks: [{ id: "t1", title: "Pay rent" }, { id: "t2", title: "Call mum" }], open: false };
  const cascade = defineFlow({
    actions: { complete: "string" },
    initialState: twoTasks,
    onEvent: (state, event, act) => {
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
  const COVERED = { row: 1, column: 5 };

  /** The cascade on row 1 with a counter under the middle of its region and one outside; every slot on screen, every press logged. */
  function withCascade() {
    const completed: string[] = [];
    const logged: string[] = [];
    const layout = defineLayout({
      device: STREAM_DECK_PLUS_XL,
      keys: [
        { slot: counterSlot, button: counter },
        { slot: COVERED, button: counter },
      ],
      flows: [
        {
          flow: cascade,
          home: HOME,
          region: REGION,
          actions: {
            complete: (id: string) => {
              completed.push(id);
            },
          },
        },
      ],
    });
    const ticker = manualTicker();
    const sdk = createFakeSdk({ now: ticker.now });
    mountLayout(sdk, layout, {
      ticker,
      inputLog: (message) => {
        logged.push(message);
      },
    });
    const home = sdk.appear(HOME);
    const region = [4, 5, 6].map((column) => sdk.appear({ row: 1, column }));
    const [left = "", middle = "", right = ""] = region;
    return { sdk, ticker, completed, logged, home, left, middle, right };
  }

  /** Press and release a key. */
  function tap(sdk: ReturnType<typeof createFakeSdk>, context: string): void {
    sdk.keyDown(context);
    sdk.keyUp(context);
  }

  /** Whether a key image is a blank key: black with one empty line of text. */
  function isBlank(image: string | undefined): boolean {
    return /<tspan[^>]*><\/tspan>/.test(svgOf(image));
  }

  it("draws the home key, the covered button as itself, and a blank on an empty region slot when their slots appear", () => {
    const { sdk, home, left, middle } = withCascade();
    expect(svgOf(sdk.imageAt(home))).toContain(">2 tasks</tspan>");
    expect(svgOf(sdk.imageAt(middle))).toContain(">0</tspan>");
    // The profile put the plugin's action there, so the slot is drawn blank rather than left with the app's default icon.
    expect(isBlank(sdk.imageAt(left))).toBe(true);
  });

  it("lays the tasks over the region on a home tap, blank where no task is, and gives it back on the next", () => {
    const { sdk, home, left, middle, right } = withCascade();
    tap(sdk, home);
    expect(svgOf(sdk.imageAt(home))).toContain(">close</tspan>");
    expect(svgOf(sdk.imageAt(left))).toContain(">Pay rent</tspan>");
    expect(svgOf(sdk.imageAt(middle))).toContain(">Call mum</tspan>");
    expect(isBlank(sdk.imageAt(right))).toBe(true);
    tap(sdk, home);
    expect(svgOf(sdk.imageAt(home))).toContain(">2 tasks</tspan>");
    expect(svgOf(sdk.imageAt(middle))).toContain(">0</tspan>");
    expect(isBlank(sdk.imageAt(left))).toBe(true);
  });

  it("routes a tap on a borrowed slot to the flow by the key's name, and the covered button keeps its count", () => {
    const { sdk, completed, home, middle } = withCascade();
    tap(sdk, middle);
    expect(svgOf(sdk.imageAt(middle))).toContain(">1</tspan>");
    tap(sdk, home);
    tap(sdk, middle);
    expect(completed).toEqual(["t2"]);
    expect(svgOf(sdk.imageAt(middle))).toContain(">1</tspan>");
    expect(svgOf(sdk.imageAt(home))).toContain(">1 tasks</tspan>");
  });

  it("delivers a press held past the threshold on the flow's key as a tap, and logs the hold it measured", () => {
    const { sdk, ticker, completed, logged, home, middle } = withCascade();
    ticker.run(KEY_IMAGE_MS);
    tap(sdk, home);
    ticker.run(KEY_IMAGE_MS);
    sdk.keyDown(middle);
    ticker.run(LONG_PRESS_MS);
    sdk.keyUp(middle);
    expect(completed).toEqual(["t2"]);
    expect(logged).toEqual(["key 1,3: tap (0 ms)", "key 1,5: hold (500 ms)"]);
  });

  it("swallows a tap on a blank slot of the region", () => {
    const { sdk, completed, home, right } = withCascade();
    tap(sdk, home);
    const before = sdk.calls.length;
    tap(sdk, right);
    expect(completed).toEqual([]);
    expect(sdk.calls).toHaveLength(before);
  });

  it("draws the flow's current keys on a region slot that appears while the flow is open", () => {
    const { sdk, home, left } = withCascade();
    sdk.disappear(left);
    tap(sdk, home);
    const back = sdk.appear({ row: 1, column: 4 });
    expect(svgOf(sdk.imageAt(back))).toContain(">Pay rent</tspan>");
  });

  it("leaves the key outside the region alone", () => {
    const { sdk, home } = withCascade();
    const outside = sdk.appear(counterSlot);
    tap(sdk, home);
    expect(svgOf(sdk.imageAt(outside))).toContain(">0</tspan>");
  });
});
