/**
 * A date, and a field that may be missing, on the headless deck and from
 * the mock.
 *
 * A key fed from a source with a `"date"` field is handed the very `Date`
 * the fetch returned, and freshness treats it as any field: the last date
 * is kept and marked stale after a failed refresh. Data outside the schema
 * (an invalid `Date`, a `Date` where the shape says a number, a field the
 * shape does not mark as possibly missing left out) is never delivered: the
 * refresh fails, the key shows its stale marker, and the source log names
 * the field. The mock generates data for such a shape that passes the
 * source's own check, with a field that may be missing left out on some
 * draws.
 *
 * @see https://json-schema.org/draft/2020-12/json-schema-validation for
 * `required` (§6.5.3), which a field that may be missing is left out of,
 * and `format: "date-time"` (§7.3.1), which a date is published as.
 */
import { DEFAULT_CADENCE_MS, STREAM_DECK_PLUS_XL, createSource, defineDataButton, defineLayout, defineSource, schemaViolations } from "@liquideck/core";
import type { DataOf, SourceLogEntry } from "@liquideck/core";
import { describe, expect, it } from "vitest";

import { createHeadlessDeck, mockSource } from "../src/index.js";

/** The moment the test's task is due: fixed, never the clock's. */
const DUE = new Date("2026-11-02T17:00:00.000Z");

/** The shape of a task a row key shows: its title, and a due date it may not have. */
const TASK = { title: "string", "due?": "date" } as const;

/** One task as the row key receives it. */
type Task = DataOf<typeof TASK>;

/**
 * The next task, served by a fetch the test steers through `serving`: data
 * to return, or an error to throw. No real app is reached.
 */
function steeredTask(first: Task) {
  const serving: { next: Task | Error } = { next: first };
  const definition = defineSource({
    name: "next-task",
    shape: TASK,
    fetch: () => (serving.next instanceof Error ? Promise.reject(serving.next) : Promise.resolve(serving.next)),
  });
  return { definition, serving };
}

/** A row key that records every task its render is handed, and shows the title, the due date or "no date", and `!` when stale. */
function recordingRow() {
  const received: (Task | undefined)[] = [];
  const button = defineDataButton({
    accepts: TASK,
    render: (task, { stale }) => {
      received.push(task);
      const due = task?.due === undefined ? "no date" : task.due.toISOString();
      return { type: "text", text: task === undefined ? "…" : `${task.title}, ${due}${stale ? "!" : ""}` };
    },
  });
  return { button, received };
}

/** A deck with the row key at 0,0 fed from the steered task, mounted with its log captured. */
function deckWithRow(first: Task) {
  const { definition, serving } = steeredTask(first);
  const { button, received } = recordingRow();
  const layout = defineLayout({ device: STREAM_DECK_PLUS_XL, keys: [{ slot: { row: 0, column: 0 }, button, source: definition }] });
  const logged: SourceLogEntry[] = [];
  const deck = createHeadlessDeck(layout, { sources: [createSource(definition, { log: (entry) => logged.push(entry) })] });
  const shown = () => deck.key(button).renders.at(-1);
  return { deck, serving, received, logged, shown };
}

describe("a date on the headless deck", () => {
  it("hands the render the very Date the fetch returned, and keeps it marked stale after a failure", async () => {
    const { deck, serving, received, shown } = deckWithRow({ title: "Pay rent", due: DUE });

    await deck.advance(0);
    expect(received.at(-1)?.due).toBe(DUE);
    expect(shown()).toEqual({ type: "text", text: "Pay rent, 2026-11-02T17:00:00.000Z" });

    serving.next = new Error("macts is not running");
    await deck.advance(DEFAULT_CADENCE_MS);
    expect(received.at(-1)?.due).toBe(DUE);
    expect(shown()).toEqual({ type: "text", text: "Pay rent, 2026-11-02T17:00:00.000Z!" });

    const later = new Date("2026-11-03T09:00:00.000Z");
    serving.next = { title: "Pay rent", due: later };
    await deck.advance(DEFAULT_CADENCE_MS);
    expect(received.at(-1)?.due).toBe(later);
    expect(shown()).toEqual({ type: "text", text: "Pay rent, 2026-11-03T09:00:00.000Z" });
  });

  it("refuses an invalid Date: the key shows its stale marker and the log names the field", async () => {
    const { deck, serving, logged, shown } = deckWithRow({ title: "Pay rent", due: DUE });
    await deck.advance(0);

    serving.next = { title: "Pay rent", due: new Date("next Tuesday-ish") };
    await deck.advance(DEFAULT_CADENCE_MS);

    expect(shown()).toEqual({ type: "text", text: "Pay rent, 2026-11-02T17:00:00.000Z!" });
    expect(logged.at(-1)?.event).toEqual({ type: "failure", message: "next-task returned data outside its schema: $.due: expected a date, got Date(invalid)" });
  });

  it("refuses a Date where the shape says a number: the key shows its stale marker and the log names the field", async () => {
    let pastDue: unknown = 3;
    // The fetch is typed `Promise<{ pastDue: number }>`; the test hands back what a loosely typed client might.
    const counts = defineSource({ name: "counts", shape: { pastDue: "integer" }, fetch: () => Promise.resolve({ pastDue: pastDue as number }) });
    const pastDueKey = defineDataButton({
      accepts: { pastDue: "integer" },
      render: (data, { stale }) => ({ type: "text", text: `${data === undefined ? "…" : String(data.pastDue)}${stale ? "!" : ""}` }),
    });
    const logged: SourceLogEntry[] = [];
    const deck = createHeadlessDeck(defineLayout({ device: STREAM_DECK_PLUS_XL, keys: [{ slot: { row: 0, column: 0 }, button: pastDueKey, source: counts }] }), {
      sources: [createSource(counts, { log: (entry) => logged.push(entry) })],
    });
    await deck.advance(0);

    pastDue = DUE;
    await deck.advance(DEFAULT_CADENCE_MS);

    expect(deck.key(pastDueKey).renders.at(-1)).toEqual({ type: "text", text: "3!" });
    expect(logged.at(-1)?.cause).toEqual(["$.pastDue: expected an integer, got Date(2026-11-02T17:00:00.000Z)"]);
  });
});

describe("a field that may be missing on the headless deck", () => {
  it("hands the render nothing for a due date the task does not have", async () => {
    const { deck, received, shown } = deckWithRow({ title: "Someday", due: undefined });

    await deck.advance(0);

    expect(received.at(-1)).toEqual({ title: "Someday", due: undefined });
    expect(shown()).toEqual({ type: "text", text: "Someday, no date" });
  });

  it("refuses the same field missing where the shape does not mark it: the key shows its stale marker and the log names the field", async () => {
    const dated = { title: "string", due: "date" } as const;
    let task: DataOf<typeof dated> = { title: "Pay rent", due: DUE };
    const strict = defineSource({ name: "strict-task", shape: dated, fetch: () => Promise.resolve(task) });
    const row = defineDataButton({
      accepts: dated,
      render: (data, { stale }) => ({ type: "text", text: `${data === undefined ? "…" : data.due.toISOString()}${stale ? "!" : ""}` }),
    });
    const logged: SourceLogEntry[] = [];
    const deck = createHeadlessDeck(defineLayout({ device: STREAM_DECK_PLUS_XL, keys: [{ slot: { row: 0, column: 0 }, button: row, source: strict }] }), {
      sources: [createSource(strict, { log: (entry) => logged.push(entry) })],
    });
    await deck.advance(0);

    // What a client typed to `Date` hands back for a task with no due date.
    task = { title: "Someday" } as DataOf<typeof dated>;
    await deck.advance(DEFAULT_CADENCE_MS);

    expect(deck.key(row).renders.at(-1)).toEqual({ type: "text", text: "2026-11-02T17:00:00.000Z!" });
    expect(logged.at(-1)?.cause).toEqual(["$.due: missing"]);
  });
});

describe("the mock of a shape with a date and fields that may be missing", () => {
  /** A task with a date that is always there and fields of every kind that may be missing. */
  const SHAPE = { title: "string", deferred: "date", "due?": "date", "project?": { name: "string" }, "tags?": [{ name: "string" }] } as const;
  const task = defineSource({ name: "task", shape: SHAPE, fetch: () => Promise.reject(new Error("never fetched: the mock replaces it")) });

  /** The data the mock serves over `count` refreshes from one seed. */
  async function draws(count: number, seed: number) {
    const mock = mockSource(task, { seed });
    const data: DataOf<typeof SHAPE>[] = [];
    for (let i = 0; i < count; i += 1) {
      const event = await mock.refresh();
      if (event.type !== "data") {
        throw new Error(`the mock failed: ${event.message}`);
      }
      data.push(event.data);
    }
    return data;
  }

  it("generates data that passes the source's own check on every draw", async () => {
    for (const data of await draws(200, 11)) {
      expect(schemaViolations(task.schema, data)).toEqual([]);
    }
  });

  it("generates a date as a Date that names a moment", async () => {
    for (const data of await draws(50, 12)) {
      expect(data.deferred).toBeInstanceOf(Date);
      expect(Number.isNaN(data.deferred.getTime())).toBe(false);
    }
  });

  it("leaves each field that may be missing out on some draws and fills it on others", async () => {
    const drawn = await draws(200, 13);
    for (const field of ["due", "project", "tags"] as const) {
      expect(drawn.some((data) => !(field in data))).toBe(true);
      expect(drawn.some((data) => data[field] !== undefined)).toBe(true);
    }
    expect(drawn.every((data) => "title" in data && "deferred" in data)).toBe(true);
  });

  it("repeats the same draws for the same seed", async () => {
    expect(await draws(20, 14)).toEqual(await draws(20, 14));
  });
});
