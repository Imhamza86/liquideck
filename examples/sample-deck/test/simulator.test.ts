/**
 * The sample deck on the simulator, in memory: the layout puts the counter on
 * the top-left key, a click on that slot becomes a tap, and once the image
 * FIFO delivers the resulting description the key shows `1`. This is the same
 * description the viewer draws.
 */
import { createSimulator } from "@liquideck/simulator";
import { describe, expect, it } from "vitest";

import layout from "../src/layout.js";

describe("the sample deck on the simulator", () => {
  it("shows 1 on the counter's key after one click", () => {
    const clock = { now: 0 };
    const simulator = createSimulator({ layout, now: () => clock.now });
    const slot = { row: 0, column: 0 };

    clock.now = 10;
    simulator.tick();
    expect(simulator.displayed(slot)).toEqual({ type: "text", text: "0" });

    simulator.click(slot);
    clock.now = 20;
    simulator.tick();
    expect(simulator.displayed(slot)).toEqual({ type: "text", text: "1" });
  });
});
