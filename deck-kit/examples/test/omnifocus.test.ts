/**
 * The OmniFocus source's own logic, run on a stand-in for the client's
 * call: what the three lists ask OmniFocus for, and what they make of its
 * answer. The test deck never runs a source's fetch (it serves the data),
 * so this is the one place the call into the client is exercised.
 *
 * @see https://github.com/mike-north/ofocus (`queryTasks`, `TaskQueryOptions`)
 */
import type { OFTask, QueryResult, TaskQueryOptions } from "@ofocus/sdk";
import { describe, expect, it } from "vitest";
import { listsAt } from "../src/sources/omnifocus.js";

const NOW = new Date("2026-11-02T10:40");

/** A task as the client answers it; only the fields the source reads vary. */
const found = (id: string, dueDate: string | null): OFTask => ({ id, name: id, note: null, flagged: false, completed: false, dueDate, deferDate: null, completionDate: null, projectId: null, projectName: null, tags: [], estimatedMinutes: null });

/** The client answering every query with these tasks, and recording what it was asked. */
const answering = (items: OFTask[]) => {
  const asked: TaskQueryOptions[] = [];
  const query = (options?: TaskQueryOptions) => {
    asked.push(options ?? {});
    const data: QueryResult<OFTask> = { kind: "list", items, totalCount: items.length, returnedCount: items.length, hasMore: false, offset: 0, limit: 100 };
    return Promise.resolve({ success: true, data, error: null });
  };
  return { asked, query };
};

describe("the OmniFocus lists", () => {
  it("ask for open tasks due before now, from now to the end of today, and in the three days after today", async () => {
    const client = answering([]);
    await listsAt(NOW, client.query);
    const open = { notCompleted: true, notDropped: true, limit: 100 };
    // `days` ends a day at the next local midnight (core's calendar: a span is at or after start, before end).
    expect(client.asked).toEqual([
      { ...open, dueBefore: NOW.toISOString() },
      { ...open, dueAfter: NOW.toISOString(), dueBefore: new Date("2026-11-03T00:00").toISOString() },
      { ...open, dueAfter: new Date("2026-11-03T00:00").toISOString(), dueBefore: new Date("2026-11-06T00:00").toISOString() },
    ]);
  });

  it("make a task with no due date a task whose due is missing, and a due date a Date", async () => {
    const client = answering([found("none", null), found("late", "2026-11-01T17:00:00.000Z")]);
    const { pastDue } = await listsAt(NOW, client.query);
    expect(pastDue.map((each) => each.due)).toEqual([undefined, new Date("2026-11-01T17:00:00.000Z")]);
  });

  it.each(["", "not a date", "task 12"])("reject an unreadable due date before returning lists: %s", async (dueDate) => {
    const client = answering([found("unreadable", dueDate)]);
    await expect(listsAt(NOW, client.query)).rejects.toThrow(RangeError);
  });

  it("reject when OmniFocus does not answer, so the deck keeps the last lists and marks them stale", async () => {
    const refusing = () => Promise.resolve({ success: false, data: null, error: { code: "NOT_RUNNING", message: "OmniFocus is not running" } });
    await expect(listsAt(NOW, refusing)).rejects.toThrow("OmniFocus is not running");
  });
});
