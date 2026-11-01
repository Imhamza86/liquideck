/**
 * The mock source stands in for a client built on the source base. Its
 * events conform to the client's published schema, repeat exactly for the
 * same seed, and once it is told to fail the next event is the base's
 * failure shape and the failure is logged, all without a button in sight.
 *
 * @see https://json-schema.org/draft/2020-12/json-schema-validation for the
 * `type`, `properties`, `required`, `additionalProperties` and `items`
 * keywords the published schema uses.
 */
import { defineSource, schemaViolations } from "@liquideck/core";
import type { Source, SourceEvent, SourceLogEntry } from "@liquideck/core";
import { describe, expect, it } from "vitest";

import { mockSource } from "../src/index.js";

/**
 * A small client on the base: the two counts the OmniFocus keys will want.
 * Its real `fetch` is never reached here; the mock replaces it.
 */
const taskCounts = defineSource({
  name: "task-counts",
  shape: { overdue: "integer", dueToday: "integer" },
  fetch: () => Promise.resolve({ overdue: 3, dueToday: 5 }),
});

/** Refresh a source `times` times and collect what its subscriber heard. */
async function collect<Data>(source: Source<Data>, times: number): Promise<SourceEvent<Data>[]> {
  const heard: SourceEvent<Data>[] = [];
  const unsubscribe = source.subscribe((event) => heard.push(event));
  for (let i = 0; i < times; i += 1) {
    await source.refresh();
  }
  unsubscribe();
  return heard;
}

describe("mockSource", () => {
  it("carries the client's name, schema and cadence, so a deck polls it as it would the client", () => {
    const brisk = defineSource({ name: "brisk", shape: { n: "integer" }, cadenceMs: 5_000, fetch: () => Promise.resolve({ n: 1 }) });
    const mock = mockSource(brisk);
    expect(mock.name).toBe("brisk");
    expect(mock.schema).toBe(brisk.schema);
    expect(mock.cadenceMs).toBe(5_000);
  });

  it("emits data events that validate against the client's published schema", async () => {
    const mock = mockSource(taskCounts, { seed: 1 });

    const events = await collect(mock, 3);

    expect(events).toHaveLength(3);
    for (const event of events) {
      expect(event.type).toBe("data");
      if (event.type === "data") {
        expect(schemaViolations(taskCounts.schema, event.data)).toEqual([]);
      }
    }
  });

  it("gives the same events for the same seed and other events for another", async () => {
    const first = await collect(mockSource(taskCounts, { seed: 7 }), 4);
    const again = await collect(mockSource(taskCounts, { seed: 7 }), 4);
    const other = await collect(mockSource(taskCounts, { seed: 8 }), 4);

    expect(again).toEqual(first);
    expect(other).not.toEqual(first);
  });

  it("emits the base's failure shape once told to fail, and logs the failure", async () => {
    const logged: SourceLogEntry[] = [];
    const mock = mockSource(taskCounts, { seed: 1, log: (entry) => logged.push(entry) });
    const heard: SourceEvent<{ readonly overdue: number; readonly dueToday: number }>[] = [];
    mock.subscribe((event) => heard.push(event));

    await mock.refresh();
    mock.fail("OmniFocus is not running");
    const afterFailing = await mock.refresh();

    expect(heard[0]?.type).toBe("data");
    expect(afterFailing).toEqual({ type: "failure", message: "OmniFocus is not running" });
    expect(heard[1]).toEqual(afterFailing);
    expect(logged).toContainEqual({
      source: "task-counts",
      event: { type: "failure", message: "OmniFocus is not running" },
      cause: expect.any(Error) as unknown,
    });
  });

  it("keeps failing on every refresh after being told to", async () => {
    const mock = mockSource(taskCounts, { log: () => undefined });
    mock.fail();

    const events = await collect(mock, 2);

    expect(events.map((event) => event.type)).toEqual(["failure", "failure"]);
  });

  it("serves fixed data in place of generated data when a test hands it some, still checked against the schema", async () => {
    const mock = mockSource(taskCounts, { data: { overdue: 7, dueToday: 2 } });
    expect(await collect(mock, 2)).toEqual([
      { type: "data", data: { overdue: 7, dueToday: 2 } },
      { type: "data", data: { overdue: 7, dueToday: 2 } },
    ]);
    const logged: SourceLogEntry[] = [];
    // A fixture the client could not serve: a fraction where an integer goes.
    const wrong = mockSource(taskCounts, { data: { overdue: 2.5, dueToday: 2 }, log: (entry) => logged.push(entry) });
    const [event] = await collect(wrong, 1);
    expect(event?.type).toBe("failure");
    expect(logged[0]?.cause).toEqual(["$.overdue: expected an integer, got 2.5"]);
  });

  it("serves new data from the next refresh once told to serve it, replacing generated or fixed data", async () => {
    const mock = mockSource(taskCounts, { data: { overdue: 7, dueToday: 2 } });
    const [before] = await collect(mock, 1);
    mock.serve({ overdue: 0, dueToday: 9 });
    const [after] = await collect(mock, 1);
    expect(before).toEqual({ type: "data", data: { overdue: 7, dueToday: 2 } });
    expect(after).toEqual({ type: "data", data: { overdue: 0, dueToday: 9 } });
  });

  it("answers again once told to serve after it was told to fail", async () => {
    const mock = mockSource(taskCounts, { log: () => undefined });
    mock.fail("gone");
    const [failed] = await collect(mock, 1);
    mock.serve({ overdue: 1, dueToday: 1 });
    const [recovered] = await collect(mock, 1);
    expect(failed).toEqual({ type: "failure", message: "gone" });
    expect(recovered).toEqual({ type: "data", data: { overdue: 1, dueToday: 1 } });
  });

  it("still checks data it is told to serve against the schema", async () => {
    const logged: SourceLogEntry[] = [];
    const mock = mockSource(taskCounts, { log: (entry) => logged.push(entry) });
    mock.serve({ overdue: 2.5, dueToday: 2 });
    const [event] = await collect(mock, 1);
    expect(event?.type).toBe("failure");
    expect(logged[0]?.cause).toEqual(["$.overdue: expected an integer, got 2.5"]);
  });

  it("generates a list of one to four items for a list field, each conforming to the item schema", async () => {
    const taskList = defineSource({
      name: "task-list",
      shape: { tasks: [{ id: "string", title: "string" }] },
      fetch: () => Promise.resolve({ tasks: [] }),
    });
    const heard = await collect(mockSource(taskList, { seed: 3 }), 8);
    for (const event of heard) {
      expect(event.type).toBe("data");
      if (event.type === "data") {
        expect(event.data.tasks.length).toBeGreaterThanOrEqual(1);
        expect(event.data.tasks.length).toBeLessThanOrEqual(4);
        expect(schemaViolations(taskList.schema, event.data)).toEqual([]);
      }
    }
  });

  it("carries the client's name and schema so downstream sees the same source", () => {
    const mock = mockSource(taskCounts);

    expect(mock.name).toBe("task-counts");
    expect(mock.schema).toBe(taskCounts.schema);
  });
});
