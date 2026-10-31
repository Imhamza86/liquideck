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

const params = { icon: "bell", color: "#ff3b30", periodMs: 1200 } as const;

/** The glow of a frame, which for the pulse is always an icon frame. */
function glowOf(frame: FrameDescription): number {
  expect(frame.type).toBe("icon");
  return frame.type === "icon" ? frame.glow : Number.NaN;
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
    const frame = pulse.frame({ icon: "bell", color: "gold", periodMs: 1000 }, 250);
    expect(frame).toMatchObject({ type: "icon", icon: "bell", color: "gold" });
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
