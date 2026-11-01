/**
 * The toggle flips between on and off on each tap. Proven headless: it
 * starts off, and two taps delivered through the headless surface emit
 * descriptions reading `on` then `off`.
 */
import { createHeadlessSurface } from "@liquideck/testing";
import { describe, expect, it } from "vitest";

import { toggle } from "../src/buttons/toggle.js";

describe("toggle", () => {
  it("starts off before any tap", () => {
    const surface = createHeadlessSurface(toggle);
    expect(surface.renders).toEqual([{ type: "text", text: "off" }]);
  });

  it("reads on then off after two taps", () => {
    const surface = createHeadlessSurface(toggle);

    const afterFirstTap = surface.deliver({ type: "tap" });
    const afterSecondTap = surface.deliver({ type: "tap" });

    expect(afterFirstTap).toEqual({ type: "text", text: "on" });
    expect(afterSecondTap).toEqual({ type: "text", text: "off" });
  });
});
