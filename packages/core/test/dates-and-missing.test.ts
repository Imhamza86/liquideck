/**
 * A date, and a field that may be missing, in a source's data shape.
 *
 * A `"date"` field is a `Date` in the data and the type, and is published as
 * JSON writes a `Date`: a string in RFC 3339's date-time form. A field whose
 * name ends in `?` may be missing: it is named without the `?`, typed as its
 * kind or `undefined`, and left out of the published `required`. The base
 * refuses a date that names no moment, a missing field the shape did not
 * mark, `null` for any field, and a field the shape does not name, as it
 * refuses any other data outside the schema.
 *
 * @see https://json-schema.org/draft/2020-12/json-schema-validation for the
 * keywords the published schema uses: `type` (§6.1.1), `required` (§6.5.3),
 * and `format` with its `date-time` (§7.3.1).
 * @see https://json-schema.org/draft/2020-12/json-schema-core for
 * `properties` (§10.3.2.1) and `additionalProperties` (§10.3.2.3).
 * @see https://www.rfc-editor.org/rfc/rfc3339#section-5.6 for the
 * `date-time` production that `format: "date-time"` names.
 */
import { describe, expect, expectTypeOf, it } from "vitest";

import { STREAM_DECK_PLUS_XL, createButton, createSource, defineDataButton, defineLayout, defineSource, schemaViolations } from "../src/index.js";
import type { DataOf, SourceDefinition, SourceLogEntry } from "../src/index.js";

/** The moment the tests' tasks are due: fixed, never the clock's. */
const DUE = new Date("2026-11-02T17:00:00.000Z");

/** A task as a source hands it to a key: a title, and a due date it may not have. */
const nextTask = defineSource({
  name: "next-task",
  shape: { title: "string", "due?": "date" },
  fetch: () => Promise.resolve({ title: "Pay rent", due: DUE }),
});

/** Mount a definition, refresh it once, and return the event and what was logged. */
async function refreshOnce<Data>(definition: SourceDefinition<Data>) {
  const logged: SourceLogEntry[] = [];
  const event = await createSource(definition, { log: (entry) => logged.push(entry) }).refresh();
  return { event, logged };
}

describe("the published schema of a shape with a date and a field that may be missing", () => {
  it("publishes a date as an RFC 3339 date-time string and leaves the field that may be missing out of required", () => {
    expect(nextTask.schema).toEqual({
      // validation §6.1.1: the value is an object; core §10.3.2.3: and carries no property but these.
      type: "object",
      // core §10.3.2.1: each named property is checked against its own schema.
      properties: {
        title: { type: "string" },
        // validation §7.3.1: `date-time` is RFC 3339's date-time, the form JSON gives a Date.
        due: { type: "string", format: "date-time" },
      },
      // validation §6.5.3: only names listed here must be present, so `due` may be absent.
      required: ["title"],
      additionalProperties: false,
    });
  });

  it("marks a nested shape, a list and a scalar as possibly missing the same way", () => {
    const project = defineSource({
      name: "project",
      shape: { "folder?": { name: "string" }, "tasks?": [{ id: "string" }], "flagged?": "boolean" },
      fetch: () => Promise.resolve({ folder: undefined, tasks: undefined, flagged: undefined }),
    });
    expect(project.schema).toEqual({
      type: "object",
      properties: {
        folder: { type: "object", properties: { name: { type: "string" } }, required: ["name"], additionalProperties: false },
        tasks: { type: "array", items: { type: "object", properties: { id: { type: "string" } }, required: ["id"], additionalProperties: false } },
        flagged: { type: "boolean" },
      },
      required: [],
      additionalProperties: false,
    });
  });
});

describe("defineSource and a field's ?", () => {
  it("refuses a field named only ?", () => {
    expect(() => defineSource({ name: "blank", shape: { "?": "date" }, fetch: () => Promise.resolve({ "": undefined }) })).toThrow(
      new RangeError('A data shape names a field "?"; a field needs a name before its "?".'),
    );
  });

  it("refuses a field named twice, with and without ?, at any depth", () => {
    const twice = new RangeError('A data shape names the field "due" twice, with and without "?"; name it once.');
    expect(() => defineSource({ name: "twice", shape: { due: "date", "due?": "date" }, fetch: () => Promise.resolve({ due: DUE }) })).toThrow(twice);
    expect(() =>
      defineSource({ name: "nested", shape: { task: { "due?": "date", due: "date" } }, fetch: () => Promise.resolve({ task: { due: DUE } }) }),
    ).toThrow(twice);
  });
});

describe("schemaViolations on a date", () => {
  const schema = nextTask.schema;

  it("accepts a Date that names a moment", () => {
    expect(schemaViolations(schema, { title: "x", due: DUE })).toEqual([]);
    expect(schemaViolations(schema, { title: "x", due: new Date(0) })).toEqual([]);
  });

  it("refuses an invalid Date, naming the field (#85: an unreadable due date)", () => {
    expect(schemaViolations(schema, { title: "x", due: new Date("not a date") })).toEqual(["$.due: expected a date, got Date(invalid)"]);
  });

  it("refuses a date's string form, which is how JSON carries it but not how a source delivers it", () => {
    expect(schemaViolations(schema, { title: "x", due: "2026-11-02T17:00:00.000Z" })).toEqual(['$.due: expected a date, got "2026-11-02T17:00:00.000Z"']);
  });

  it("refuses a Date where the shape says a number or an object, and shows it as a Date", () => {
    const counts = defineSource({ name: "counts", shape: { overdue: "integer", nested: { n: "integer" } }, fetch: () => Promise.resolve({ overdue: 0, nested: { n: 0 } }) });
    expect(schemaViolations(counts.schema, { overdue: DUE, nested: DUE })).toEqual([
      "$.overdue: expected an integer, got Date(2026-11-02T17:00:00.000Z)",
      "$.nested: expected an object, got Date(2026-11-02T17:00:00.000Z)",
    ]);
  });
});

describe("schemaViolations on a field that may be missing", () => {
  const schema = nextTask.schema;

  it("accepts the field absent or undefined where the shape marks it", () => {
    expect(schemaViolations(schema, { title: "x" })).toEqual([]);
    expect(schemaViolations(schema, { title: "x", due: undefined })).toEqual([]);
  });

  it("refuses null: a missing value is absent, never null", () => {
    expect(schemaViolations(schema, { title: "x", due: null })).toEqual(["$.due: expected a date, got null"]);
  });

  it("refuses the same field missing where the shape does not mark it", () => {
    const strict = defineSource({ name: "strict", shape: { title: "string", due: "date" }, fetch: () => Promise.resolve({ title: "x", due: DUE }) });
    expect(schemaViolations(strict.schema, { title: "x" })).toEqual(["$.due: missing"]);
    expect(schemaViolations(strict.schema, { title: "x", due: undefined })).toEqual(["$.due: expected a date, got undefined"]);
  });

  it("still refuses a field the shape does not name", () => {
    expect(schemaViolations(schema, { title: "x", due: DUE, project: "Home" })).toEqual(["$.project: not in the schema"]);
  });

  it("checks a marked field that is present like any other", () => {
    expect(schemaViolations(schema, { title: "x", due: 1_700_000_000_000 })).toEqual(["$.due: expected a date, got 1700000000000"]);
  });
});

describe("a refresh of a source with a date and a field that may be missing", () => {
  it("delivers the very Date the fetch returned", async () => {
    const { event } = await refreshOnce(nextTask);
    expect(event).toEqual({ type: "data", data: { title: "Pay rent", due: DUE } });
    expect(event.type === "data" && event.data.due).toBe(DUE);
  });

  it("delivers a task with no due date where the shape marks it", async () => {
    const someday = defineSource({ name: "someday", shape: { title: "string", "due?": "date" }, fetch: () => Promise.resolve({ title: "Someday", due: undefined }) });
    expect((await refreshOnce(someday)).event).toEqual({ type: "data", data: { title: "Someday", due: undefined } });
  });

  it("fails a refresh whose task has no due date where the shape does not mark it, naming the field", async () => {
    // A client whose typings promise every task a due date, handing back a task with none.
    const promised = { title: "Someday" } as { title: string; due: Date };
    const strict = defineSource({ name: "strict", shape: { title: "string", due: "date" }, fetch: () => Promise.resolve(promised) });
    const { event, logged } = await refreshOnce(strict);
    expect(event).toEqual({ type: "failure", message: "strict returned data outside its schema: $.due: missing" });
    expect(logged).toEqual([{ source: "strict", event, cause: ["$.due: missing"] }]);
  });

  it("fails a refresh whose fetch returns an invalid Date, naming the field", async () => {
    const unreadable = defineSource({ name: "unreadable", shape: { "due?": "date" }, fetch: () => Promise.resolve({ due: new Date("not a date") }) });
    const { event, logged } = await refreshOnce(unreadable);
    expect(event).toEqual({ type: "failure", message: "unreadable returned data outside its schema: $.due: expected a date, got Date(invalid)" });
    expect(logged).toEqual([{ source: "unreadable", event, cause: ["$.due: expected a date, got Date(invalid)"] }]);
  });

  it("fails a refresh whose client hands back null where its typings promise a Date", async () => {
    // `@macts/omnifocus` types a due date as `Date`, with no null, so a task with none arrives as something its typings do not admit.
    const promised = null as unknown as Date;
    const nullish = defineSource({ name: "nullish", shape: { "due?": "date" }, fetch: () => Promise.resolve({ due: promised }) });
    const { event } = await refreshOnce(nullish);
    expect(event).toEqual({ type: "failure", message: "nullish returned data outside its schema: $.due: expected a date, got null" });
  });
});

/** A key that shows a task's title and when it is due, or that it has no due date. */
const dueRow = defineDataButton({
  accepts: { title: "string", "due?": "date" },
  render: (task, { stale }) => ({
    type: "text",
    text: task === undefined ? "…" : `${task.title} ${task.due === undefined ? "(no date)" : task.due.toISOString()}${stale ? "!" : ""}`,
  }),
});

describe("a data button accepting a date and a field that may be missing", () => {
  it("renders the date, keeps it marked stale after a failure, and renders nothing for a missing one", () => {
    const button = createButton(dueRow);
    expect(button.deliver({ type: "data", data: { title: "Pay rent", due: DUE } })).toEqual({ type: "text", text: "Pay rent 2026-11-02T17:00:00.000Z" });
    expect(button.deliver({ type: "failure", message: "macts is not running" })).toEqual({ type: "text", text: "Pay rent 2026-11-02T17:00:00.000Z!" });
    expect(button.deliver({ type: "data", data: { title: "Someday", due: undefined } })).toEqual({ type: "text", text: "Someday (no date)" });
  });
});

describe("the types of a date and a field that may be missing", () => {
  it("types a date field as Date and a marked field as its kind or undefined, named without the ?", () => {
    type Task = DataOf<{ title: "string"; at: "date"; "due?": "date"; "tags?": [{ name: "string" }] }>;
    expectTypeOf<Task>().toEqualTypeOf<{
      readonly title: string;
      readonly at: Date;
      readonly due: Date | undefined;
      readonly tags: readonly { readonly name: string }[] | undefined;
    }>();
  });

  it("hands the render a Date for a date field, and undefined beside it only for a marked one", () => {
    defineDataButton({
      accepts: { at: "date", "due?": "date" },
      render: (task) => {
        if (task !== undefined) {
          expectTypeOf(task.at).toEqualTypeOf<Date>();
          expectTypeOf(task.due).toEqualTypeOf<Date | undefined>();
        }
        return { type: "text", text: "" };
      },
    });
  });

  it("refuses a render that treats a field that may be missing as always present", () => {
    defineDataButton({
      accepts: { "due?": "date" },
      render: (task) => ({
        type: "text",
        // @ts-expect-error `due` may be undefined, so reading it as a Date is refused.
        text: task === undefined ? "" : task.due.toISOString(),
      }),
    });
  });

  it("refuses a fetch that leaves out a field that may be missing rather than saying it is undefined", () => {
    defineSource({
      name: "forgetful",
      shape: { title: "string", "due?": "date" },
      // @ts-expect-error `due` is missing: a fetch says `due: undefined` where a task has none.
      fetch: () => Promise.resolve({ title: "Someday" }),
    });
  });

  it("refuses a fetch that returns null or a string for a date", () => {
    defineSource({
      name: "loose",
      shape: { "due?": "date" },
      // @ts-expect-error null is not how a missing value is said.
      fetch: () => Promise.resolve({ due: null }),
    });
    defineSource({
      name: "stringly",
      shape: { due: "date" },
      // @ts-expect-error a date is a Date, not its ISO string.
      fetch: () => Promise.resolve({ due: "2026-11-02T17:00:00.000Z" }),
    });
  });

  it("binds a source whose date is always present to a key that allows it missing, and refuses the reverse", () => {
    const alwaysDated = defineSource({ name: "dated", shape: { title: "string", due: "date" }, fetch: () => Promise.resolve({ title: "x", due: DUE }) });
    const needsDate = defineDataButton({ accepts: { due: "date" }, render: (task) => ({ type: "text", text: task ? task.due.toISOString() : "" }) });
    defineLayout({ device: STREAM_DECK_PLUS_XL, keys: [{ slot: { row: 0, column: 0 }, button: dueRow, source: alwaysDated }] });
    defineLayout({
      device: STREAM_DECK_PLUS_XL,
      // @ts-expect-error the source may have no due date, and this key needs one.
      keys: [{ slot: { row: 0, column: 0 }, button: needsDate, source: nextTask }],
    });
  });
});
