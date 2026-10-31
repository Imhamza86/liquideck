/**
 * The fake SDK fails loudly on what the real Stream Deck app gets wrong
 * silently (`findings/01-animation-stress.md`, `findings/03-dials-and-touch-strip.md`):
 * out-of-bounds slots and layout items, inline SVG, and images over the
 * frame budget. It also records what a well-behaved adapter sends.
 */
import { describe, expect, it } from "vitest";

import type { DeckListeners } from "../src/sdk.js";
import { createFakeSdk } from "./fake-sdk.js";

/** Listeners that do nothing, so a test can drive the fake directly. */
const silent: DeckListeners = {
  slotAppeared: () => undefined,
  slotDisappeared: () => undefined,
  keyDown: () => undefined,
  keyUp: () => undefined,
};

const SVG = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"/>').toString("base64");
const GOOD_IMAGE = `data:image/svg+xml;base64,${SVG}`;

describe("createFakeSdk", () => {
  it("records each image sent to a visible slot", async () => {
    const sdk = createFakeSdk();
    sdk.listen(silent);
    const context = sdk.appear({ row: 1, column: 2 });
    await sdk.setImage(context, GOOD_IMAGE);
    expect(sdk.calls).toEqual([{ method: "setImage", context, image: GOOD_IMAGE }]);
    expect(sdk.imageAt(context)).toBe(GOOD_IMAGE);
  });

  it("fails on a slot outside the key grid", () => {
    const sdk = createFakeSdk();
    sdk.listen(silent);
    expect(() => sdk.appear({ row: 4, column: 0 })).toThrow(RangeError);
    expect(() => sdk.appear({ row: 0, column: 9 })).toThrow(RangeError);
    expect(() => sdk.appear({ row: 0, column: 6 }, "Encoder")).toThrow(RangeError);
  });

  it("fails on inline SVG, which the app does not render", () => {
    const sdk = createFakeSdk();
    sdk.listen(silent);
    const context = sdk.appear({ row: 0, column: 0 });
    expect(() => sdk.setImage(context, '<svg xmlns="http://www.w3.org/2000/svg"/>')).toThrow(/inline SVG/);
    expect(() => sdk.setImage(context, "data:image/svg+xml;utf8,<svg/>")).toThrow(/inline SVG/);
  });

  it("fails on an image for a slot that is not visible", () => {
    const sdk = createFakeSdk();
    sdk.listen(silent);
    const context = sdk.appear({ row: 0, column: 0 });
    sdk.disappear(context);
    expect(() => sdk.setImage(context, GOOD_IMAGE)).toThrow(/No visible slot/);
  });

  it("fails when images arrive faster than the app's FIFO drains", async () => {
    const clock = { now: 0 };
    const sdk = createFakeSdk({ now: () => clock.now, maxBacklogMs: 50 });
    sdk.listen(silent);
    const context = sdk.appear({ row: 0, column: 0 });
    for (let index = 0; index < 37; index += 1) {
      await sdk.setImage(context, GOOD_IMAGE);
    }
    expect(() => sdk.setImage(context, GOOD_IMAGE)).toThrow(/frame budget/);
  });

  it("accepts the same number of images when time passes between them", async () => {
    const clock = { now: 0 };
    const sdk = createFakeSdk({ now: () => clock.now, maxBacklogMs: 50 });
    sdk.listen(silent);
    const context = sdk.appear({ row: 0, column: 0 });
    for (let index = 0; index < 100; index += 1) {
      clock.now += 2;
      await sdk.setImage(context, GOOD_IMAGE);
    }
    expect(sdk.calls).toHaveLength(100);
  });

  it("fails on a touch-strip layout item past the slice edge", () => {
    const sdk = createFakeSdk();
    sdk.listen(silent);
    const dial = sdk.appear({ row: 0, column: 2 }, "Encoder");
    expect(() => {
      sdk.setFeedbackLayout(dial, { items: [{ key: "title", rect: [0, 0, 200, 100] }] });
    }).not.toThrow();
    expect(() => {
      sdk.setFeedbackLayout(dial, { items: [{ key: "bar", rect: [150, 0, 60, 20] }] });
    }).toThrow(RangeError);
    expect(() => {
      sdk.setFeedbackLayout(dial, { items: [{ key: "bar", rect: [0, 90, 20, 20] }] });
    }).toThrow(RangeError);
  });

  it("refuses events before anything listens", () => {
    const sdk = createFakeSdk();
    expect(() => sdk.appear({ row: 0, column: 0 })).toThrow(/mount a layout first/);
  });
});
