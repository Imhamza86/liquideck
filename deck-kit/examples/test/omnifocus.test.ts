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
const found = (id: string, dueDate: string | null, effectiveDueDate = dueDate): OFTask & { effectiveDueDate: string | null } => ({ id, name: id, note: null, flagged: false, completed: false, dueDate, effectiveDueDate, deferDate: null, completionDate: null, projectId: null, projectName: null, tags: [], estimatedMinutes: null });

/** The client answering every query with these tasks, and recording what it was asked. */
const answering = (items: OFTask[], hasMore = false) => {
  const asked: TaskQueryOptions[] = [];
  const query = (options?: TaskQueryOptions) => {
    asked.push(options ?? {});
    const data: QueryResult<OFTask> = { kind: "list", items, totalCount: items.length, returnedCount: items.length, hasMore, offset: 0, limit: items.length };
    return Promise.resolve({ success: true, data, error: null });
  };
  return { asked, query };
};

describe("the OmniFocus lists", () => {
  it("request every effectively open task and its effective date, without an own-date filter", async () => {
    const client = answering([]);
    await listsAt(NOW, client.query);
    expect(client.asked).toEqual([
      { all: true, effectivelyCompleted: false, effectivelyDropped: false, fields: ["id", "name", "effectiveDueDate"] },
    ]);
  });

  it("count inherited deadlines in disjoint local windows and exclude tasks without a deadline", async () => {
    const client = answering([
      found("none", null),
      found("inherited", null, "2026-11-01T17:00:00"),
      found("now", null, NOW.toISOString()),
      found("tomorrow", null, "2026-11-03T00:00"),
      found("beyond", null, "2026-11-06T00:00"),
    ]);
    const lists = await listsAt(NOW, client.query);
    expect(lists).toEqual({
      pastDue: [{ id: "inherited", title: "inherited", due: new Date("2026-11-01T17:00:00") }],
      dueToday: [{ id: "now", title: "now", due: NOW }],
      dueSoon: [{ id: "tomorrow", title: "tomorrow", due: new Date("2026-11-03T00:00") }],
    });
  });

  it("include more than 100 tasks and reject a list that still has another page", async () => {
    const tasks = Array.from({ length: 101 }, (_, index) => found(String(index), null, "2026-11-01T17:00:00"));
    expect((await listsAt(NOW, answering(tasks).query)).pastDue).toHaveLength(101);
    await expect(listsAt(NOW, answering(tasks, true).query)).rejects.toThrow(/incomplete/);
  });

  it("reject a projection missing the effective field instead of silently omitting deadlines", async () => {
    const { effectiveDueDate: _date, ...ownDateOnly } = found("own", "2026-11-01T17:00:00");
    await expect(listsAt(NOW, answering([ownDateOnly]).query)).rejects.toThrow(/effectiveDueDate/);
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
