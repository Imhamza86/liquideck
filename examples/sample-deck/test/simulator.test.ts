/**
 * The sample deck on the simulator, in memory: the layout puts the counter on
 * the top-left key, a click on that slot becomes a tap, and once the image
 * FIFO delivers the resulting description the key shows `1`. The attention
 * key on the third slot pulses: its frames change as the clock moves. The
 * overdue key on the fourth shows the count the simulator's own polling
 * fetches from the mock supplied in place of the task counts. These are the
 * same frames the viewer draws.
 */
import type { SourceEvent } from "@liquideck/core";
import { createSimulator } from "@liquideck/simulator";
import { mockSource } from "@liquideck/testing";
import { describe, expect, it } from "vitest";

import layout from "../src/layout.js";
import { taskCounts } from "../src/sources/task-counts.js";

/** The sample deck on a clock the test moves, fed from a quiet mock of the task counts. */
function sampleDeck() {
  const clock = { now: 0 };
  const tasks = mockSource(taskCounts, { seed: 1, log: () => undefined });
  const served: SourceEvent<{ readonly overdue: number }>[] = [];
  tasks.subscribe((event) => served.push(event));
  const simulator = createSimulator({ layout, now: () => clock.now, sources: [tasks] });
  return { clock, simulator, served };
}

describe("the sample deck on the simulator", () => {
  it("shows 1 on the counter's key after one click", () => {
    const { clock, simulator } = sampleDeck();
    const slot = { row: 0, column: 0 };

    clock.now = 10;
    simulator.tick();
    expect(simulator.displayed(slot)).toEqual({ type: "text", text: "0" });

    simulator.click(slot);
    clock.now = 20;
    simulator.tick();
    expect(simulator.displayed(slot)).toEqual({ type: "text", text: "1" });
  });

  it("pulses the attention key: the glow at 600 ms differs from the glow at 0", () => {
    const { clock, simulator } = sampleDeck();
    const slot = { row: 0, column: 2 };
    expect(simulator.isAnimating(slot)).toBe(true);

    clock.now = 10;
    simulator.tick();
    const atRest = simulator.displayed(slot);
    expect(atRest).toEqual({ type: "icon", icon: "bell", color: "#ff3b30", glow: 0 });

    for (; clock.now <= 610; clock.now += 10) {
      simulator.tick();
    }
    expect(simulator.displayed(slot)).toMatchObject({ type: "icon", icon: "bell", glow: 1 });
  });

  it("shows the overdue count the simulator fetched from the mock at its first tick", async () => {
    const { clock, simulator, served } = sampleDeck();
    const slot = { row: 0, column: 3 };

    clock.now = 10;
    simulator.tick();
    expect(simulator.displayed(slot)).toEqual({ type: "text", text: "…" });

    await simulator.settled();
    const first = served[0];
    if (first?.type !== "data") {
      throw new Error("the mock was expected to deliver data");
    }
    clock.now = 20;
    simulator.tick();
    expect(simulator.displayed(slot)).toEqual({ type: "text", text: String(first.data.overdue) });
  });
});
