/**
 * The overdue key shows the count a source delivers. Proven on the headless
 * deck with the layout mounted as the deck would mount it and a mock
 * supplied in place of the task counts: a refresh of the mock puts its
 * generated `overdue` value on the key as text, and once the mock fails the
 * key keeps that value marked stale.
 */
import { createHeadlessDeck, mockSource } from "@liquideck/testing";
import { describe, expect, it } from "vitest";

import layout from "../src/layout.js";
import { taskCounts } from "../src/sources/task-counts.js";

const OVERDUE_KEY = { row: 0, column: 3 };

describe("the overdue key", () => {
  it("shows … until the first count arrives", () => {
    const deck = createHeadlessDeck(layout, { sources: [mockSource(taskCounts, { seed: 1 })] });
    expect(deck.key(OVERDUE_KEY).renders).toEqual([{ type: "text", text: "…" }]);
  });

  it("shows the overdue count the mock delivers, then the same count marked stale after the mock fails", async () => {
    const tasks = mockSource(taskCounts, { seed: 1, log: () => undefined });
    const deck = createHeadlessDeck(layout, { sources: [tasks] });

    const delivered = await tasks.refresh();
    if (delivered.type !== "data") {
      throw new Error("the mock was expected to deliver data");
    }
    expect(deck.key(OVERDUE_KEY).renders.at(-1)).toEqual({ type: "text", text: String(delivered.data.overdue) });

    tasks.fail("OmniFocus is not running");
    await tasks.refresh();
    expect(deck.key(OVERDUE_KEY).renders.at(-1)).toEqual({ type: "text", text: `${String(delivered.data.overdue)} (stale)` });
  });
});
