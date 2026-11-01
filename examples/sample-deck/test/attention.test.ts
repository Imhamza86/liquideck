/**
 * The attention key pulses until tapped, then shows a still bell. Proven
 * headless: the first description is the pulse effect with the key's own
 * parameters; a tap emits the still icon; another tap pulses again. The
 * frames the pulse produces over time are the effect's business, proven once
 * in core's effect test, not here.
 */
import { pulse } from "@liquideck/core";
import { createHeadlessSurface } from "@liquideck/testing";
import { describe, expect, it } from "vitest";

import { attention, attentionPulse } from "../src/buttons/attention.js";

describe("attention", () => {
  it("asks for attention with the pulse effect before any tap", () => {
    const surface = createHeadlessSurface(attention);
    expect(surface.renders).toEqual([{ type: "effect", effect: pulse, params: attentionPulse }]);
  });

  it("settles to a still bell when tapped, and asks again on the next tap", () => {
    const surface = createHeadlessSurface(attention);

    const afterFirstTap = surface.deliver({ type: "tap" });
    const afterSecondTap = surface.deliver({ type: "tap" });

    expect(afterFirstTap).toEqual({ type: "icon", icon: "bell", color: "#ff3b30", glow: 0 });
    expect(afterSecondTap).toEqual({ type: "effect", effect: pulse, params: attentionPulse });
  });
});
