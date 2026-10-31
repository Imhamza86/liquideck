/**
 * The counter on the simulator, in memory: a click on the counter's slot
 * becomes a tap, and once the image FIFO delivers the resulting description
 * the key shows `1`. This is the same description the viewer draws.
 */
import { STREAM_DECK_PLUS_XL, deviceFacts } from "@liquideck/core";
import { createSimulator } from "@liquideck/simulator";
import { describe, expect, it } from "vitest";

import { counter } from "../src/counter.js";

describe("counter on the simulator", () => {
  it("shows 1 on its key after one click", () => {
    const clock = { now: 0 };
    const simulator = createSimulator({ device: deviceFacts(STREAM_DECK_PLUS_XL), now: () => clock.now });
    const slot = { row: 0, column: 0 };
    simulator.place(slot, counter);

    clock.now = 10;
    simulator.tick();
    expect(simulator.displayed(slot)).toEqual({ type: "text", text: "0" });

    simulator.click(slot);
    clock.now = 20;
    simulator.tick();
    expect(simulator.displayed(slot)).toEqual({ type: "text", text: "1" });
  });
});
