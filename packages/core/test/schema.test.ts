/**
 * The data schema subset: `defineSource` compiles a client's shape into a
 * JSON Schema, and `schemaViolations` checks a value against one, naming
 * every place the value departs from it.
 *
 * @see https://json-schema.org/draft/2020-12/json-schema-validation for the
 * keywords used: `type`, `properties`, `required`, `additionalProperties`.
 */
import { describe, expect, it } from "vitest";

import { defineSource, schemaViolations } from "../src/index.js";
import type { DataSchema } from "../src/index.js";

/** A schema with every scalar kind and one nested object. */
const everyKind: DataSchema = {
  type: "object",
  properties: {
    count: { type: "integer" },
    ratio: { type: "number" },
    label: { type: "string" },
    on: { type: "boolean" },
    nested: {
      type: "object",
      properties: { inner: { type: "integer" } },
      required: ["inner"],
      additionalProperties: false,
    },
  },
  required: ["count", "ratio", "label", "on", "nested"],
  additionalProperties: false,
};

describe("defineSource's published schema", () => {
  it("is a JSON Schema object with every field required and no others allowed", () => {
    const source = defineSource({
      name: "counts",
      shape: { overdue: "integer", dueToday: "integer" },
      fetch: () => Promise.resolve({ overdue: 0, dueToday: 0 }),
    });

    expect(source.schema).toEqual({
      type: "object",
      properties: { overdue: { type: "integer" }, dueToday: { type: "integer" } },
      required: ["overdue", "dueToday"],
      additionalProperties: false,
    });
  });

  it("compiles a nested shape into a nested object schema", () => {
    const source = defineSource({
      name: "nested",
      shape: { name: "string", counts: { overdue: "integer" }, ok: "boolean", load: "number" },
      fetch: () => Promise.resolve({ name: "", counts: { overdue: 0 }, ok: true, load: 0.5 }),
    });

    expect(source.schema.properties["counts"]).toEqual({
      type: "object",
      properties: { overdue: { type: "integer" } },
      required: ["overdue"],
      additionalProperties: false,
    });
    expect(source.schema.properties["name"]).toEqual({ type: "string" });
    expect(source.schema.properties["ok"]).toEqual({ type: "boolean" });
    expect(source.schema.properties["load"]).toEqual({ type: "number" });
  });

  it("types the fetched data from the shape", () => {
    defineSource({
      name: "typed",
      shape: { overdue: "integer" },
      // @ts-expect-error a string is not what an integer field holds
      fetch: () => Promise.resolve({ overdue: "three" }),
    });
    defineSource({
      name: "typed",
      shape: { overdue: "integer" },
      // @ts-expect-error every field in the shape must be fetched
      fetch: () => Promise.resolve({}),
    });
  });
});

describe("schemaViolations", () => {
  it("finds nothing wrong with a conforming value", () => {
    const value = { count: 2, ratio: 0.5, label: "x", on: false, nested: { inner: 1 } };
    expect(schemaViolations(everyKind, value)).toEqual([]);
  });

  it("names a field of the wrong type", () => {
    const value = { count: 2.5, ratio: "half", label: 1, on: "yes", nested: { inner: 1 } };
    expect(schemaViolations(everyKind, value)).toEqual([
      "$.count: expected an integer, got 2.5",
      '$.ratio: expected a number, got "half"',
      "$.label: expected a string, got 1",
      '$.on: expected a boolean, got "yes"',
    ]);
  });

  it("names a missing field and an unexpected one", () => {
    const value = { count: 2, ratio: 0.5, label: "x", nested: { inner: 1 }, extra: true };
    expect(schemaViolations(everyKind, value)).toEqual([
      "$.on: missing",
      "$.extra: not in the schema",
    ]);
  });

  it("names a violation inside a nested object", () => {
    const value = { count: 2, ratio: 0.5, label: "x", on: true, nested: { inner: "one" } };
    expect(schemaViolations(everyKind, value)).toEqual(['$.nested.inner: expected an integer, got "one"']);
  });

  it("rejects a non-object where an object is expected", () => {
    expect(schemaViolations(everyKind, null)).toEqual(["$: expected an object, got null"]);
    expect(schemaViolations(everyKind, [1])).toEqual(["$: expected an object, got [1]"]);
    expect(schemaViolations(everyKind, undefined)).toEqual(["$: expected an object, got undefined"]);
  });

  it("rejects non-finite numbers, which JSON cannot carry", () => {
    const schema: DataSchema = { type: "number" };
    expect(schemaViolations(schema, Number.NaN)).toEqual(["$: expected a number, got NaN"]);
    expect(schemaViolations(schema, Number.POSITIVE_INFINITY)).toEqual(["$: expected a number, got Infinity"]);
    expect(schemaViolations(schema, 1.5)).toEqual([]);
  });
});
