/**
 * The counter shows one more on each tap. Proven headless: two taps delivered
 * through the headless surface emit descriptions reading `1` then `2`.
 */
import { createHeadlessSurface } from "@liquideck/testing";
import { describe, expect, it } from "vitest";

import { counter } from "../src/buttons/counter.js";

describe("counter", () => {
  it("shows 1 then 2 after two taps", () => {
    const surface = createHeadlessSurface(counter);

    const afterFirstTap = surface.deliver({ type: "tap" });
    const afterSecondTap = surface.deliver({ type: "tap" });

    expect(afterFirstTap).toEqual({ type: "text", text: "1" });
    expect(afterSecondTap).toEqual({ type: "text", text: "2" });
  });

  it("starts at 0 before any tap", () => {
    const surface = createHeadlessSurface(counter);
    expect(surface.renders).toEqual([{ type: "text", text: "0" }]);
  });
});
