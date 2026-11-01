/**
 * The pulse effect, given parameters and a sequence of times, produces the
 * expected frames. Written once for the effect: every button that pulses
 * relies on this, none repeats it. The expected glows follow the raised
 * cosine the effect documents: at rest at the start of a period, brightest
 * halfway, at rest again at the end.
 */
import { describe, expect, it } from "vitest";

import { pulse } from "../src/index.js";
import type { FrameDescription } from "../src/index.js";

const params = { frame: { type: "icon", icon: "bell", color: "#ff3b30" }, periodMs: 1200 } as const;

/** A ring at rest, for the pulse to breathe. */
const ring = { type: "ring", color: "#ff9500", text: "3", label: "past due" } as const;

/** The glow of a frame, which for the pulse is always a frame that carries one. */
function glowOf(frame: FrameDescription): number {
  expect(frame.type).not.toBe("text");
  return frame.type === "text" ? Number.NaN : frame.glow;
}

describe("pulse", () => {
  it("is named pulse", () => {
    expect(pulse.name).toBe("pulse");
  });

  it("glows from rest to brightest and back over one period", () => {
    const frames = [0, 300, 600, 900, 1200].map((timeMs) => pulse.frame(params, timeMs));
    expect(frames).toEqual([
      { type: "icon", icon: "bell", color: "#ff3b30", glow: 0 },
      { type: "icon", icon: "bell", color: "#ff3b30", glow: 0.5 },
      { type: "icon", icon: "bell", color: "#ff3b30", glow: 1 },
      { type: "icon", icon: "bell", color: "#ff3b30", glow: 0.5 },
      { type: "icon", icon: "bell", color: "#ff3b30", glow: 0 },
    ]);
  });

  it("repeats every period", () => {
    expect(pulse.frame(params, 1200 + 600)).toEqual(pulse.frame(params, 600));
    expect(pulse.frame(params, 5 * 1200 + 150)).toEqual(pulse.frame(params, 150));
  });

  it("breathes faster with a shorter period", () => {
    const fast = { ...params, periodMs: 400 };
    expect(glowOf(pulse.frame(fast, 200))).toBe(1);
    expect(glowOf(pulse.frame(params, 200))).toBeLessThan(1);
  });

  it("passes the icon and colour through unchanged", () => {
    const frame = pulse.frame({ frame: { type: "icon", icon: "bell", color: "gold" }, periodMs: 1000 }, 250);
    expect(frame).toEqual({ type: "icon", icon: "bell", color: "gold", glow: 0.5 });
  });

  it("breathes a ring the same way, passing its colour, text and label through", () => {
    const frames = [0, 600, 1200].map((timeMs) => pulse.frame({ frame: ring, periodMs: 1200 }, timeMs));
    expect(frames).toEqual([
      { type: "ring", color: "#ff9500", text: "3", label: "past due", glow: 0 },
      { type: "ring", color: "#ff9500", text: "3", label: "past due", glow: 1 },
      { type: "ring", color: "#ff9500", text: "3", label: "past due", glow: 0 },
    ]);
  });

  it("never carries the period into the frame it produces", () => {
    expect(Object.keys(pulse.frame({ frame: ring, periodMs: 1200 }, 0))).toEqual(["type", "color", "text", "label", "glow"]);
  });

  it("throws RangeError for a period that is not positive, instead of a NaN glow", () => {
    for (const periodMs of [0, -1200, Number.NaN]) {
      expect(() => pulse.frame({ ...params, periodMs }, 100)).toThrow(RangeError);
    }
  });

  it("quantises the glow to hundredths so nearby times give equal frames", () => {
    expect(glowOf(pulse.frame(params, 1))).toBe(0);
    expect(glowOf(pulse.frame(params, 2))).toBe(0);
    expect(glowOf(pulse.frame(params, 1199))).toBe(0);
  });
});
