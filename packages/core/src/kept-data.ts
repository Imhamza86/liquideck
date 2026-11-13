/**
 * Kept data in its two forms: the data a key reads, with `Date`s, and the
 * plain JSON a world keeps, with dates as ISO 8601 strings and an undefined
 * optional field left out. This module turns one into the other by a kept
 * source's shape. Raw data is checked before conversion can evaluate a
 * getter, discard a field or erase class identity. It is internal to core, so `"date"` keeps its single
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
 * record position has enumerable string data fields; lists are dense and
 * use the built-in Array prototype, and Dates use the built-in Date
 * prototype without attached fields. Accessors, symbols, class instances
 * and negative zero cannot survive the storage conversion as given.
 *
 * @param schema - The kept source's compiled shape.
 * @param value - An initial value or the result of a patch or run's write.
 * @returns Shape or plain-record violations; empty when the data can be kept.
 */
export function keptViolations(schema: ObjectSchema, value: unknown): readonly string[] {
  const plain = plainDataViolations(value);
  return plain.length > 0 ? plain : schemaViolations(schema, value);
}

/** Explain data that storage cannot preserve without exposing its contents. */
function refusePlain(path: string, reason: string): string {
  return `${path}: kept data must be plain data matching its shape (plain objects with enumerable string data fields, dense ordinary lists of plain objects, strings, finite numbers other than negative zero, booleans and valid ordinary Dates without attached fields; optional fields may be absent or undefined); ${reason}`;
}

/** Check the raw graph before schema checks or conversion can evaluate or flatten it. */
function plainDataViolations(value: unknown): readonly string[] {
  const violations: string[] = [];
  checkPlainData(value, "$", violations, new Set());
  return violations;
}

/**
 * Inspect every own descriptor, including values whose kind or field name
 * does not fit the shape. Shape diagnostics must never evaluate a getter
 * while trying to explain another error. Ancestors detect cycles while
 * permitting shared, immutable subtrees.
 */
function checkPlainData(value: unknown, path: string, violations: string[], ancestors: Set<object>): void {
  if (typeof value !== "object" || value === null) {
    if (Object.is(value, -0)) violations.push(refusePlain(path, "negative zero was given"));
    else if (typeof value === "bigint" || typeof value === "symbol" || typeof value === "function") violations.push(refusePlain(path, `a ${typeof value} value was given`));
    return;
  }
  if (value instanceof Date) {
    if (Object.getPrototypeOf(value) !== Date.prototype) violations.push(refusePlain(path, "a Date with a custom prototype was given"));
    else if (Reflect.ownKeys(value).length > 0) violations.push(refusePlain(path, "a Date with attached fields was given"));
    return;
  }
  if (ancestors.has(value)) {
    violations.push(refusePlain(path, "a cyclic value was given"));
    return;
  }
  ancestors.add(value);
  try {
    if (Array.isArray(value)) {
      if (Object.getPrototypeOf(value) !== Array.prototype) {
        violations.push(refusePlain(path, "a list with a custom prototype was given"));
        return;
      }
      // JSON keeps list indices, but not attached fields or symbol keys.
      const extra = Reflect.ownKeys(value).some((field) => field !== "length" && (typeof field === "symbol" || !Number.isInteger(Number(field)) || Number(field) < 0 || Number(field) >= value.length || String(Number(field)) !== field));
      if (extra) violations.push(refusePlain(path, "a list with attached fields was given"));
      for (let index = 0; index < value.length; index += 1) {
        const itemPath = `${path}[${String(index)}]`;
        const descriptor = Object.getOwnPropertyDescriptor(value, String(index));
        if (descriptor === undefined) {
          violations.push(refusePlain(itemPath, "a list item was missing"));
        } else if (!Object.hasOwn(descriptor, "value") || descriptor.enumerable !== true) {
          violations.push(refusePlain(itemPath, "a list item was not an enumerable data field"));
        } else {
          const data: unknown = descriptor.value;
          checkPlainData(data, itemPath, violations, ancestors);
        }
      }
    } else if (isPlainRecord(value)) {
      for (const field of Reflect.ownKeys(value)) {
        if (typeof field === "symbol") {
          violations.push(refusePlain(path, "a symbol-keyed field was given"));
          continue;
        }
        const descriptor = Object.getOwnPropertyDescriptor(value, field);
        if (descriptor === undefined) continue;
        const fieldPath = `${path}.${field}`;
        if (!Object.hasOwn(descriptor, "value")) violations.push(refusePlain(fieldPath, "an accessor field was given"));
        else if (descriptor.enumerable !== true) violations.push(refusePlain(fieldPath, "a non-enumerable field was given"));
        else {
          const data: unknown = descriptor.value;
          checkPlainData(data, fieldPath, violations, ancestors);
        }
      }
    } else violations.push(refusePlain(path, "a non-plain object such as a class instance was given"));
  } finally {
    ancestors.delete(value);
  }
}

/**
 * An ISO 8601 date-time with a zone, as JSON writes a `Date`
 * (`2026-11-02T11:05:00.000Z`), including the signed six-digit year native
 * Dates use outside 0000–9999; an offset is accepted too, for a hand edit.
 */
const ISO_DATE_TIME = /^(?:\d{4}|[+-]\d{6})-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:\d{2})$/;

/**
 * Validate the raw stored or served value, then read it by its schema: each date-time field's ISO
 * string becomes a `Date`, then the result is checked as a source's data
 * is. A string that is not an ISO date-time is left a string, so the check
 * names it as "expected a date".
 *
 * @param schema - The kept source's compiled shape.
 * @param json - What a world kept as JSON, or unconverted test-deck starting data.
 * @returns The data, or the violations that keep it from fitting.
 */
export function readKept(schema: ObjectSchema, json: unknown): KeptReading {
  const plain = plainDataViolations(json);
  if (plain.length > 0) return { violations: plain };
  const data = withDates(schema, json);
  const violations = keptViolations(schema, data);
  // A test may supply Date values directly. Validate before converting,
  // then use the same JSON form as storage, including omitted optionals.
  return violations.length === 0 ? { data: withDates(schema, keptJson(data)) } : { violations };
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
    if (!isPlainRecord(value)) return value;
    return Object.fromEntries(
      Object.entries(value).map(([field, each]) => {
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
