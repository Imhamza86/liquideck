/**
 * The overdue key shows the count its source delivers, with nobody asking
 * for it. Proven on the headless deck with the layout mounted as the deck
 * would mount it and a mock supplied in place of the task counts: once the
 * clock has passed one cadence the key shows the mock's generated `overdue`
 * value as text, and once the mock fails and another cadence passes the key
 * keeps that value marked stale.
 */
import type { SourceEvent } from "@liquideck/core";
import { createHeadlessDeck, mockSource } from "@liquideck/testing";
import { describe, expect, it } from "vitest";

import layout from "../src/layout.js";
import { taskCounts } from "../src/sources/task-counts.js";

const OVERDUE_KEY = { row: 0, column: 3 };

/** The `overdue` value of the data event a source served, so the test can say what the key must show. */
function overdueOf(served: SourceEvent<{ readonly overdue: number }> | undefined): number {
  if (served?.type !== "data") {
    throw new Error("the mock was expected to deliver data");
  }
  return served.data.overdue;
}

describe("the overdue key", () => {
  it("shows … until the first count arrives", () => {
    const deck = createHeadlessDeck(layout, { sources: [mockSource(taskCounts, { seed: 1 })] });
    expect(deck.key(OVERDUE_KEY).renders).toEqual([{ type: "text", text: "…" }]);
  });

  it("shows the count the mock serves once a cadence has passed, then the same count marked stale once the mock fails", async () => {
    const tasks = mockSource(taskCounts, { seed: 1, log: () => undefined });
    const served: SourceEvent<{ readonly overdue: number }>[] = [];
    tasks.subscribe((event) => served.push(event));
    const deck = createHeadlessDeck(layout, { sources: [tasks] });

    await deck.advance(taskCounts.cadenceMs);
    const count = overdueOf(served[0]);
    expect(deck.key(OVERDUE_KEY).renders.at(-1)).toEqual({ type: "text", text: String(count) });

    tasks.fail("OmniFocus is not running");
    await deck.advance(taskCounts.cadenceMs);
    expect(served.at(-1)).toEqual({ type: "failure", message: "OmniFocus is not running" });
    expect(deck.key(OVERDUE_KEY).renders.at(-1)).toEqual({ type: "text", text: `${String(count)} (stale)` });
  });
});
