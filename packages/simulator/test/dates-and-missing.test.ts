/**
 * A date, and a field that may be missing, on the simulator.
 *
 * The simulator polls a supplied source as it would any other. A key fed
 * from a source with a `"date"` field is handed the very `Date` the fetch
 * returned, and the last date is kept and marked stale after a failed
 * refresh. A refresh whose data is outside the schema (an invalid `Date`,
 * or a `Date` where the shape says a number) is never delivered: the key
 * shows its stale marker, and the source log names the field.
 */
import { STREAM_DECK_PLUS_XL, createSource, defineDataButton, defineSource } from "@liquideck/core";
import type { DataOf, SourceLogEntry } from "@liquideck/core";
import { describe, expect, it } from "vitest";

import { createSimulator } from "../src/index.js";

/** The moment the test's task is due: fixed, never the clock's. */
const DUE = new Date("2026-11-02T17:00:00.000Z");

/** How often the test's sources are worth fetching: short, so the test moves the clock by little. */
const CADENCE_MS = 1_000;

/** The shape of a task a row key shows: its title, and a due date it may not have. */
const TASK = { title: "string", "due?": "date" } as const;

/** The slot the row key is placed at. */
const slot = { row: 0, column: 0 };

/**
 * A row key fed from a task source whose fetch the test steers, on a
 * simulated + XL whose clock the test moves, with what the key's render
 * was handed and what the source logged.
 */
function simulatedRow(first: DataOf<typeof TASK>) {
  const serving: { next: DataOf<typeof TASK> | Error } = { next: first };
  const nextTask = defineSource({
    name: "next-task",
    shape: TASK,
    cadenceMs: CADENCE_MS,
    fetch: () => (serving.next instanceof Error ? Promise.reject(serving.next) : Promise.resolve(serving.next)),
  });
  const received: (DataOf<typeof TASK> | undefined)[] = [];
  const row = defineDataButton({
    accepts: TASK,
    render: (task, { stale }) => {
      received.push(task);
      const due = task?.due === undefined ? "no date" : task.due.toISOString();
      return { type: "text", text: task === undefined ? "…" : `${task.title}, ${due}${stale ? "!" : ""}` };
    },
  });
  const logged: SourceLogEntry[] = [];
  const clock = { now: 0 };
  const simulator = createSimulator({
    layout: { device: STREAM_DECK_PLUS_XL, keys: [{ slot, button: row, source: nextTask }] },
    now: () => clock.now,
    sources: [createSource(nextTask, { log: (entry) => logged.push(entry) })],
  });

  /** Move the clock to `ms`, refresh whatever is due, and let the key show what the refresh delivered. */
  async function at(ms: number) {
    clock.now = ms;
    simulator.tick();
    await simulator.settled();
    clock.now = ms + 10;
    simulator.tick();
    return simulator.displayed(slot);
  }

  return { at, serving, received, logged };
}

describe("a date on the simulator", () => {
  it("hands the render the very Date the fetch returned, and keeps it marked stale after a failure", async () => {
    const { at, serving, received } = simulatedRow({ title: "Pay rent", due: DUE });

    expect(await at(0)).toEqual({ type: "text", text: "Pay rent, 2026-11-02T17:00:00.000Z" });
    expect(received.at(-1)?.due).toBe(DUE);

    serving.next = new Error("macts is not running");
    expect(await at(CADENCE_MS)).toEqual({ type: "text", text: "Pay rent, 2026-11-02T17:00:00.000Z!" });
    expect(received.at(-1)?.due).toBe(DUE);
  });

  it("refuses an invalid Date: the key shows its stale marker and the log names the field", async () => {
    const { at, serving, logged } = simulatedRow({ title: "Pay rent", due: DUE });
    await at(0);

    serving.next = { title: "Pay rent", due: new Date("next Tuesday-ish") };

    expect(await at(CADENCE_MS)).toEqual({ type: "text", text: "Pay rent, 2026-11-02T17:00:00.000Z!" });
    expect(logged.at(-1)?.cause).toEqual(["$.due: expected a date, got Date(invalid)"]);
  });

  it("refuses a Date where the shape says a number: the key shows its stale marker and the log names the field", async () => {
    let pastDue: unknown = 3;
    // The fetch is typed `Promise<{ pastDue: number }>`; the test hands back what a loosely typed client might.
    const counts = defineSource({ name: "counts", shape: { pastDue: "integer" }, cadenceMs: CADENCE_MS, fetch: () => Promise.resolve({ pastDue: pastDue as number }) });
    const pastDueKey = defineDataButton({
      accepts: { pastDue: "integer" },
      render: (data, { stale }) => ({ type: "text", text: `${data === undefined ? "…" : String(data.pastDue)}${stale ? "!" : ""}` }),
    });
    const logged: SourceLogEntry[] = [];
    const clock = { now: 0 };
    const simulator = createSimulator({
      layout: { device: STREAM_DECK_PLUS_XL, keys: [{ slot, button: pastDueKey, source: counts }] },
      now: () => clock.now,
      sources: [createSource(counts, { log: (entry) => logged.push(entry) })],
    });
    simulator.tick();
    await simulator.settled();

    pastDue = DUE;
    clock.now = CADENCE_MS;
    simulator.tick();
    await simulator.settled();
    clock.now = CADENCE_MS + 10;
    simulator.tick();

    expect(simulator.displayed(slot)).toEqual({ type: "text", text: "3!" });
    expect(logged.at(-1)?.cause).toEqual(["$.pastDue: expected an integer, got Date(2026-11-02T17:00:00.000Z)"]);
  });

  it("hands the render nothing for a due date the task does not have", async () => {
    const { at, received } = simulatedRow({ title: "Someday", due: undefined });

    expect(await at(0)).toEqual({ type: "text", text: "Someday, no date" });
    expect(received.at(-1)).toEqual({ title: "Someday", due: undefined });
  });
});
