/**
 * Kept data in its two forms: the data a key reads, with `Date`s, and the
 * plain JSON a world keeps, with dates as ISO 8601 strings and an undefined
 * optional field left out. This module turns one into the other by a kept
 * source's shape. It is internal to core, so `"date"` keeps its single
 * public meaning: a `Date` in the data a source delivers. The runtime reads
 * what a world kept with it, and the live world uses it to tell when text it
 * read no longer fits, so it can set that text aside.
 */
import { isPlainRecord } from "./plain-record.js";
import { schemaViolations, type DataSchema, type ObjectSchema } from "./schema.js";

/** What reading kept JSON by a shape comes to: the data, or why it does not fit. */
export type KeptReading = { readonly data: unknown } | { readonly violations: readonly string[] };

/**
 * Check kept data without changing what a reader would observe. Every
 * record position must be plain, including nested records and list items:
 * accepting a class and stripping its prototype on save/reload would change
 * its meaning. Date fields retain their declared Date values.
 *
 * @param schema - The kept source's compiled shape.
 * @param value - An initial value or the result of a patch or run's write.
 * @returns Shape or plain-record violations; empty when the data can be kept.
 */
export function keptViolations(schema: ObjectSchema, value: unknown): readonly string[] {
  const violations = schemaViolations(schema, value);
  if (violations.length > 0) return violations;
  const plain: string[] = [];
  checkRecords(schema, value, "$", plain);
  return plain;
}

/** Shape-conforming data still must have plain records wherever its shape names an object. */
function checkRecords(schema: DataSchema, value: unknown, path: string, violations: string[]): void {
  if (schema.type === "object") {
    if (!isPlainRecord(value)) {
      violations.push(`${path}: kept data must be plain data matching its shape (plain objects, lists of plain objects, strings, finite numbers, booleans and valid Dates; optional fields may be absent or undefined); a non-plain object such as a class instance was given`);
      return;
    }
    for (const [field, property] of Object.entries(schema.properties)) {
      if (!Object.hasOwn(value, field) || value[field] === undefined) continue;
      checkRecords(property, value[field], `${path}.${field}`, violations);
    }
  } else if (schema.type === "array" && Array.isArray(value)) {
    value.forEach((item: unknown, index) => { checkRecords(schema.items, item, `${path}[${String(index)}]`, violations); });
  }
}

/**
 * An ISO 8601 date-time with a zone, as JSON writes a `Date`
 * (`2026-11-02T11:05:00.000Z`); an offset is accepted too, for a hand edit.
 */
const ISO_DATE_TIME = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:\d{2})$/;

/**
 * Read kept JSON by a kept source's schema: each date-time field's ISO
 * string becomes a `Date`, then the result is checked as a source's data
 * is. A string that is not an ISO date-time is left a string, so the check
 * names it as "expected a date".
 *
 * @param schema - The kept source's compiled shape.
 * @param json - What a world kept, as plain JSON.
 * @returns The data, or the violations that keep it from fitting.
 */
export function readKept(schema: ObjectSchema, json: unknown): KeptReading {
  const data = withDates(schema, json);
  const violations = schemaViolations(schema, data);
  return violations.length === 0 ? { data } : { violations };
}

/**
 * Kept data as the plain JSON a world keeps: dates as ISO strings, an
 * undefined optional field left out, exactly as `JSON.stringify` writes it.
 *
 * @param data - Data inside its kept source's shape.
 * @returns The same data as plain JSON values.
 */
export function keptJson(data: unknown): unknown {
  return JSON.parse(JSON.stringify(data)) as unknown;
}

/** A JSON value with each date-time field the schema names turned into a `Date`; anything it does not recognise is left as it is. */
function withDates(schema: DataSchema, value: unknown): unknown {
  if (schema.type === "object") {
    if (typeof value !== "object" || value === null || Array.isArray(value)) return value;
    const record = value as Record<string, unknown>;
    return Object.fromEntries(
      Object.entries(record).map(([field, each]) => {
        const property = Object.hasOwn(schema.properties, field) ? schema.properties[field] : undefined;
        return [field, property === undefined ? each : withDates(property, each)];
      }),
    );
  }
  if (schema.type === "array") return Array.isArray(value) ? value.map((item: unknown) => withDates(schema.items, item)) : value;
  if ("format" in schema && typeof value === "string" && ISO_DATE_TIME.test(value)) {
    const moment = new Date(value);
    return Number.isNaN(moment.getTime()) ? value : moment;
  }
  return value;
}
