/**
 * The overdue key shows the count its source delivers, with nobody asking
 * for it. Proven on the headless deck with the layout mounted and started as
 * the deck would start it: given the count the task counts source serves,
 * the key shows it as text, and once the source fails and a cadence passes
 * the key keeps that count marked stale.
 */
import { createHeadlessDeck, serving, startHeadlessDeck } from "@liquideck/testing";
import { describe, expect, it } from "vitest";

import { overdueCount } from "../src/buttons/overdue-count.js";
import layout from "../src/layout.js";
import { taskCounts } from "../src/sources/task-counts.js";

describe("the overdue key", () => {
  it("shows … until the first count arrives", () => {
    const deck = createHeadlessDeck(layout);
    expect(deck.key(overdueCount).renders).toEqual([{ type: "text", text: "…" }]);
  });

  it("shows the count its source serves, then the same count marked stale once the source fails", async () => {
    const deck = await startHeadlessDeck(layout, { data: [serving(taskCounts, { overdue: 7, dueToday: 2 })] });
    expect(deck.key(overdueCount).rendered("text").text).toBe("7");

    deck.source(taskCounts).fail("OmniFocus is not running");
    await deck.advance(taskCounts.cadenceMs);
    expect(deck.key(overdueCount).rendered("text").text).toBe("7 (stale)");
  });
});
