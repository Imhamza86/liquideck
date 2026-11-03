/**
 * The fake SDK fails loudly on what the real Stream Deck app gets wrong
 * silently (`findings/01-animation-stress.md`, `findings/03-dials-and-touch-strip.md`):
 * out-of-bounds slots and layout items, inline SVG, images over the frame
 * budget, and page requests the app ignores (`findings/08-device-checks.md`).
 * It also records what a well-behaved surface sends.
 */
import { IMAGES_PER_SECOND } from "@liquideck/core";
import { describe, expect, it } from "vitest";

import type { DeckListeners } from "../src/sdk.js";
import { FAKE_DEVICE_ID, createFakeSdk } from "./fake-sdk.js";

/** Listeners that do nothing, so a test can drive the fake directly. */
const silent: DeckListeners = {
  slotAppeared: () => undefined,
  slotDisappeared: () => undefined,
  keyDown: () => undefined,
  keyUp: () => undefined,
  dialRotated: () => undefined,
  dialDown: () => undefined,
  dialUp: () => undefined,
  touched: () => undefined,
  deviceConnected: () => undefined,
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
    // The queue takes IMAGES_PER_SECOND images a second, so this many sent at once drain inside 49 of the 50 ms, and the next waits past the limit.
    const fits = Math.floor((49 * IMAGES_PER_SECOND) / 1000);
    for (let index = 0; index < fits; index += 1) {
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
    expect(() => sdk.appear({ row: 0, column: 0 })).toThrow(/host a deck first/);
  });
});

describe("createFakeSdk dials", () => {
  it("records a slice image sent to a visible dial, and refuses one for a key", async () => {
    const sdk = createFakeSdk();
    sdk.listen(silent);
    const dial = sdk.appear({ row: 0, column: 2 }, "Encoder");
    const key = sdk.appear({ row: 0, column: 0 });
    await sdk.setFeedback(dial, GOOD_IMAGE);
    expect(sdk.calls).toEqual([{ method: "setFeedback", context: dial, image: GOOD_IMAGE }]);
    expect(sdk.imageAt(dial)).toBe(GOOD_IMAGE);
    expect(() => sdk.setFeedback(key, GOOD_IMAGE)).toThrow(/only dials/);
    expect(() => sdk.setImage(dial, GOOD_IMAGE)).toThrow(/is a dial/);
  });

  it("fails on inline SVG for a slice, which the app does not render", () => {
    const sdk = createFakeSdk();
    sdk.listen(silent);
    const dial = sdk.appear({ row: 0, column: 0 }, "Encoder");
    expect(() => sdk.setFeedback(dial, '<svg xmlns="http://www.w3.org/2000/svg"/>')).toThrow(/inline SVG/);
  });

  it("delivers turns and presses to the listeners for a dial, and refuses them for a key", () => {
    const seen: string[] = [];
    const sdk = createFakeSdk();
    sdk.listen({
      ...silent,
      dialRotated: (context, ticks) => {
        seen.push(`rotate ${context} ${String(ticks)}`);
      },
      dialDown: (context) => {
        seen.push(`down ${context}`);
      },
      dialUp: (context) => {
        seen.push(`up ${context}`);
      },
    });
    const dial = sdk.appear({ row: 0, column: 1 }, "Encoder");
    const key = sdk.appear({ row: 0, column: 0 });
    sdk.rotate(dial, -3);
    sdk.pressDial(dial);
    expect(seen).toEqual([`rotate ${dial} -3`, `down ${dial}`, `up ${dial}`]);
    expect(() => {
      sdk.rotate(key, 1);
    }).toThrow(/cannot turn/);
    expect(() => {
      sdk.pressDial(key);
    }).toThrow(/not a dial/);
  });

  it("fails on a dial the device lacks", () => {
    const sdk = createFakeSdk();
    sdk.listen(silent);
    expect(() => sdk.appear({ row: 0, column: 6 }, "Encoder")).toThrow(RangeError);
  });

  it("records a page request for a device a slot appeared on, and does not answer it", async () => {
    const sdk = createFakeSdk();
    const seen: string[] = [];
    sdk.listen({ ...silent, slotAppeared: (slot) => { seen.push(`${slot.device} ${slot.page ?? ""}`); } });
    sdk.appear({ row: 0, column: 0 }, "Keypad", "home");
    await sdk.showDevicePage(FAKE_DEVICE_ID, 2);
    expect(sdk.pageRequests).toEqual([{ device: FAKE_DEVICE_ID, pageIndex: 2 }]);
    expect(seen).toEqual([`${FAKE_DEVICE_ID} home`]);
  });

  it("fails on a page request for a device the app never reported", () => {
    const sdk = createFakeSdk();
    sdk.listen(silent);
    expect(() => sdk.showDevicePage(FAKE_DEVICE_ID, 0)).toThrow(/never reported/);
  });

  it("fails on a page index that is not a whole number from 0", () => {
    const sdk = createFakeSdk();
    sdk.listen(silent);
    sdk.appear({ row: 0, column: 0 });
    expect(() => sdk.showDevicePage(FAKE_DEVICE_ID, -1)).toThrow(RangeError);
    expect(() => sdk.showDevicePage(FAKE_DEVICE_ID, 1.5)).toThrow(RangeError);
    expect(sdk.pageRequests).toEqual([]);
  });
});
