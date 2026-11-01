/**
 * The adapter hosts a layout on a deck: a key slot that appears gets its
 * button's image, a key-down/key-up pair on it is one tap, and every image
 * is a base64 SVG. Proven against the fake SDK, which also fails on anything
 * the real app would get wrong silently.
 */
import { KEY_IMAGE_MS, STREAM_DECK_PLUS_XL, defineButton, defineSource, pulse } from "@liquideck/core";
import type { DeckLayout, InputEvent } from "@liquideck/core";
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
      ? { type: "effect", effect: pulse, params: { icon: "bell", color: "#ff3b30", periodMs: 1200 } }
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
    expect(svg).toContain(">1</text>");
  });

  it("draws the button's initial look when its slot appears", () => {
    const sdk = createFakeSdk();
    mountLayout(sdk, sampleLayout);
    const context = sdk.appear(counterSlot);
    expect(sdk.calls).toHaveLength(1);
    expect(svgOf(sdk.imageAt(context))).toContain(">0</text>");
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
    expect(svgOf(sdk.imageAt(context))).toContain(">3</text>");
  });

  it("ignores a key-up with no key-down before it", () => {
    const sdk = createFakeSdk();
    mountLayout(sdk, sampleLayout);
    const context = sdk.appear(counterSlot);
    sdk.keyUp(context);
    expect(sdk.calls).toHaveLength(1);
    expect(svgOf(sdk.imageAt(context))).toContain(">0</text>");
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

  it("leaves dials and multi-action slots alone", () => {
    const sdk = createFakeSdk();
    mountLayout(sdk, sampleLayout);
    sdk.appear({ row: 0, column: 0 }, "Encoder");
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
    expect(svgOf(sdk.imageAt(second))).toContain(">1</text>");
  });

  it("drops a press that was held across the slot disappearing", () => {
    const sdk = createFakeSdk();
    mountLayout(sdk, sampleLayout);
    const context = sdk.appear(counterSlot);
    sdk.keyDown(context);
    sdk.disappear(context);
    const again = sdk.appear(counterSlot);
    sdk.keyUp(again);
    expect(svgOf(sdk.imageAt(again))).toContain(">0</text>");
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
    expect(svgOf(sdk.imageAt(a))).toContain(">tap</text>");
    expect(svgOf(sdk.imageAt(b))).toContain("></text>");
  });

  it("hosts a placement that names a source, showing the button's look at mount", () => {
    const taskCounts = defineSource({ name: "task-counts", shape: { overdue: "integer" }, fetch: () => Promise.resolve({ overdue: 3 }) });
    const overdueCount = defineButton({
      accepts: { overdue: "integer" },
      initialState: "?",
      onInput: (shown, event) => (event.type === "data" ? String(event.data.overdue) : shown),
      render: (shown) => ({ type: "text", text: shown }),
    });
    const sdk = createFakeSdk();
    mountLayout(sdk, { device: STREAM_DECK_PLUS_XL, keys: [{ slot: counterSlot, button: overdueCount, source: taskCounts }] });
    const context = sdk.appear(counterSlot);
    expect(svgOf(sdk.imageAt(context))).toContain(">?</text>");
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
    expect(svgOf(sdk.imageAt(first))).toContain(">1</text>");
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
