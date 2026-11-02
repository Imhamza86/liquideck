/**
 * The data schema: what a source says about the shape of its data.
 *
 * A client on the source base publishes a JSON Schema for the data it
 * delivers, so that a mock can generate conforming data mechanically and a
 * test can check an event against it, with no fixture written by hand. This
 * module holds the small, hand-written subset of JSON Schema the framework
 * uses: four scalar kinds and a date, closed objects of them nested as deep
 * as a client likes, lists of such objects, and fields that may be missing.
 * It is deliberately not a general JSON Schema implementation; the subset
 * grows only when a client's data needs a keyword it lacks, as the list did
 * when the first flow showed one key per record of a source's data, and the
 * date and the missing field did when a key first showed a task's due date.
 *
 * A client author never writes the schema itself. They write a
 * {@link DataShape}, the shorthand `{ overdue: "integer" }`, and
 * `defineSource` compiles it into the {@link DataSchema} that is published
 * and typed through {@link DataOf}. The three are one fact in three forms:
 * the shorthand an author reads, the standard document a tool reads, and the
 * type the compiler checks a fetch against.
 *
 * The data itself never leaves the process: a source's data reaches its keys
 * as the very values the fetch returned. A date is therefore a `Date` in the
 * data and the type, and the published schema describes it as JSON writes a
 * `Date`, an ISO 8601 date-time string.
 */

/**
 * The scalar kinds a field can hold. These are JSON Schema's own type names;
 * `integer` is a `number` with no fractional part. A date is not among them,
 * because JSON has no date type: a shape names it `"date"` beside these, and
 * it is published as a string (see {@link DateSchema}).
 *
 * @public
 */
export type ScalarKind = "integer" | "number" | "string" | "boolean";

/**
 * The shorthand for a list of records: the record's shape in square
 * brackets, as a JSON example of the list would be written with one element.
 * `{ tasks: [{ id: "string", title: "string" }] }` is a field holding any
 * number of tasks, each with an id and a title.
 *
 * Only records can be listed, because a list exists to put one key per
 * record on the deck; a list of bare scalars has had no need yet.
 *
 * @public
 */
export type ListShape = readonly [DataShape];

/**
 * The shorthand a client author writes for the shape of its data: a field
 * name to a scalar kind, to `"date"`, to a nested shape, or to a list of
 * records.
 *
 * No field but those named may appear; a shape says exactly what a data
 * event carries. Two counts are described whole by
 * `{ overdue: "integer", dueToday: "integer" }`.
 *
 * A field is present in every event unless its name ends in `?`, which
 * says it may be missing: `{ title: "string", "due?": "date" }` is a task
 * whose due date may be missing. The `?` is not part of the field's name:
 * the data's `due` is a `Date`, or is absent or `undefined` when the task
 * has none. Any kind may be marked so, a nested shape or a list included.
 *
 * A `"date"` is a moment in time, with a time of day, not a calendar day:
 * it is published as {@link DateSchema}, `format: "date-time"`. The field
 * holds a `Date` that names a real moment, never an invalid one.
 *
 * @public
 */
export interface DataShape {
  /**
   * The field's {@link FieldKind}: a scalar kind, `"date"`, the shape of the
   * object it holds, or the shape of the records it lists. A name written
   * with `?` marks a field that may be missing. A name is never empty and
   * never given twice, with and without the `?`: `defineSource` refuses a
   * shape that breaks either with a `RangeError` naming the field.
   */
  readonly [field: string]: FieldKind;
}

/**
 * What one field of a {@link DataShape} holds, as the shorthand names it: a
 * scalar kind, `"date"`, the shape of the object it holds, or the shape of
 * the records it lists. `"integer"` holds a whole number, such as a count;
 * `[{ title: "string" }]` holds a list of titled records. Whether a field
 * may be missing is not part of its kind: that is the `?` on the field's
 * name.
 *
 * It is what a {@link DataShape} maps each field's name to, named on its own
 * for a definition about one field, such as
 * {@link DataButtonSetDefinition.kind}.
 *
 * @public
 */
export type FieldKind = ScalarKind | "date" | DataShape | ListShape;

/**
 * The TypeScript type of the value a field of kind `Kind` holds: `number`
 * for `"integer"` and `"number"`, `string`, `boolean`, a `Date` for `"date"`,
 * the type a nested shape describes, or a read-only list of the type a
 * listed record's shape describes.
 *
 * This is the type of one field; {@link DataOf} applies it to every field of
 * a shape, and adds `undefined` to a field written with `?`.
 *
 * @typeParam Kind - The field's kind, as a {@link DataShape} names it.
 *
 * @public
 */
export type FieldValue<Kind extends FieldKind> = Kind extends "integer" | "number"
  ? number
  : Kind extends "string"
    ? string
    : Kind extends "boolean"
      ? boolean
      : Kind extends "date"
        ? Date
        : Kind extends readonly [infer Item extends DataShape]
          ? readonly DataOf<Item>[]
          : Kind extends DataShape
            ? DataOf<Kind>
            : never;

/**
 * The TypeScript type of the data a {@link DataShape} describes, each field
 * typed by {@link FieldValue}, so a client's `fetch` is checked against the
 * shape it declared and nothing downstream needs a second declaration of the
 * same fields.
 *
 * A field written with `?` is named without it and is its kind's type or
 * `undefined`, so code reading it must say what a missing one looks like,
 * and a fetch says `undefined` where it has none: `{ "due?": "date" }` is
 * `{ readonly due: Date | undefined }`.
 * At run time a marked field may be absent as well as `undefined`:
 * {@link schemaViolations} accepts either, so read it with
 * `data.due === undefined`, never with `in`. A `"date"` field is a `Date`
 * that names a real moment; an invalid one fails the refresh and is logged
 * by its field.
 *
 * @typeParam Shape - The shape: a source's, as `defineSource` infers it from
 * the client, or a button's `accepts`.
 *
 * @public
 */
export type DataOf<Shape extends DataShape> = {
  readonly [Field in keyof Shape as Field extends `${infer Name}?` ? Name : Field]:
    | FieldValue<Shape[Field]>
    | (Field extends `${string}?` ? undefined : never);
};

/**
 * A JSON Schema for one scalar value.
 *
 * @public
 */
export interface ScalarSchema {
  /** The JSON Schema type of the value. */
  readonly type: ScalarKind;
}

/**
 * A JSON Schema for a date: a string in the ISO 8601 date-time form of
 * RFC 3339, as JSON writes a JavaScript `Date`. This is what a `"date"`
 * field of a {@link DataShape} compiles to.
 *
 * In the data a source delivers the value is a `Date`, and
 * {@link schemaViolations} checks it as one: a `Date` naming a real moment
 * conforms, and a string, even a well-formed one, does not.
 *
 * @public
 */
export interface DateSchema {
  /**
   * The JSON type of the value, a string, as JSON carries a date. This is
   * the same `type` as a {@link ScalarSchema} for a string, so `type` alone
   * does not tell the two apart; `format` does.
   */
  readonly type: "string";
  /**
   * The string is an RFC 3339 date-time, such as `2026-11-02T17:00:00.000Z`.
   * This is what tells a date from a {@link ScalarSchema} of type
   * `"string"`, which has no `format`: narrow a {@link DataSchema} with
   * `"format" in schema`.
   */
  readonly format: "date-time";
}

/**
 * A JSON Schema for a closed object: the properties in `required` must be
 * present, the rest may be missing, and no other property is allowed. This
 * is the shape every source publishes at its root, and the shape a nested
 * {@link DataShape} compiles to.
 *
 * @public
 */
export interface ObjectSchema {
  /** Discriminates an object schema from a scalar one. */
  readonly type: "object";
  /** The schema of each property, by name: every property the value may carry. */
  readonly properties: Readonly<Record<string, DataSchema>>;
  /**
   * The properties a value must carry, in declaration order: every field of
   * the shape but those whose name ends in `?`. A property listed here may
   * not be missing; one in `properties` alone may be absent.
   */
  readonly required: readonly string[];
  /** Properties outside `properties` make a value non-conforming. */
  readonly additionalProperties: false;
}

/**
 * A JSON Schema for a list of records: any number of items, each a closed
 * object. This is what a {@link ListShape} compiles to.
 *
 * @public
 */
export interface ArraySchema {
  /** Discriminates a list from a scalar and an object. */
  readonly type: "array";
  /** The schema every item conforms to. */
  readonly items: ObjectSchema;
}

/**
 * The subset of JSON Schema a source's data is described in: a scalar, a
 * date, a closed object of scalars, dates, objects and lists, or a list of
 * such objects. A document in this subset is a valid JSON Schema any
 * standard tool can read; the framework's own validator and mock read
 * nothing more than this.
 *
 * @public
 */
export type DataSchema = ScalarSchema | DateSchema | ObjectSchema | ArraySchema;

/**
 * Whether a field's shape is a list: the one-item tuple, as against the
 * object a nested shape is. `Array.isArray` alone cannot narrow a readonly
 * tuple, so the check is named here.
 */
function isListShape(kind: DataShape | ListShape): kind is ListShape {
  return Array.isArray(kind);
}

/** The mark at the end of a field's name in a shape that says the field may be missing. */
const MAY_BE_MISSING = "?";

/**
 * Compile a client's shorthand shape into the JSON Schema it publishes.
 *
 * @param shape - The shape a client author wrote.
 * @returns A closed object schema whose `required` lists every field not
 * marked as possibly missing, nested shapes compiled the same way.
 * @throws RangeError when a field's name is only the `?`, or the same name
 * is given twice, once with the `?` and once without.
 */
export function schemaFor(shape: DataShape): ObjectSchema {
  const properties: Record<string, DataSchema> = {};
  const required: string[] = [];
  for (const [written, kind] of Object.entries(shape)) {
    const mayBeMissing = written.endsWith(MAY_BE_MISSING);
    const field = mayBeMissing ? written.slice(0, -MAY_BE_MISSING.length) : written;
    if (field === "") {
      throw new RangeError(`A data shape names a field ${JSON.stringify(written)}; a field needs a name before its "?".`);
    }
    if (field in properties) {
      throw new RangeError(`A data shape names the field ${JSON.stringify(field)} twice, with and without "?"; name it once.`);
    }
    properties[field] = schemaOfKind(kind);
    if (!mayBeMissing) {
      required.push(field);
    }
  }
  return { type: "object", properties, required, additionalProperties: false };
}

/** The schema one field's kind compiles to. */
function schemaOfKind(kind: DataShape[string]): DataSchema {
  if (kind === "date") {
    return { type: "string", format: "date-time" };
  }
  if (typeof kind === "string") {
    return { type: kind };
  }
  return isListShape(kind) ? { type: "array", items: schemaFor(kind[0]) } : schemaFor(kind);
}

/**
 * Check a value against a schema and name every way it departs from it.
 *
 * Each violation names the place in the value (`$` is the root, `$.a.b` a
 * nested field, `$.a[2]` the third item of a list) and what was expected
 * there, so a failure message can quote the list as it is. A conforming
 * value yields an empty list.
 *
 * The value is checked as a source delivers it, not as JSON carries it: a
 * date-time field holds a `Date` naming a real moment, and an invalid
 * `Date` or a string is a violation. A property `required` does not list
 * may be absent or `undefined`; `null` is never a missing value.
 *
 * @example
 * ```ts
 * schemaViolations(taskCounts.schema, { overdue: 1.5 });
 * // ["$.overdue: expected an integer, got 1.5", "$.dueToday: missing"]
 * schemaViolations(tasks.schema, { title: "Pay rent", due: new Date("soon") });
 * // ["$.due: expected a date, got Date(invalid)"]
 * ```
 *
 * @param schema - The schema to check against.
 * @param value - Any value, usually data a source is about to deliver.
 * @returns The violations found, in document order; empty when the value
 * conforms.
 *
 * @public
 */
export function schemaViolations(schema: DataSchema, value: unknown): readonly string[] {
  const violations: string[] = [];
  collectViolations(schema, value, "$", violations);
  return violations;
}

/** Walk a value beside its schema, appending each violation found. */
function collectViolations(schema: DataSchema, value: unknown, path: string, violations: string[]): void {
  if (schema.type === "object") {
    if (typeof value !== "object" || value === null || Array.isArray(value) || value instanceof Date) {
      violations.push(`${path}: expected an object, got ${show(value)}`);
      return;
    }
    const record: Record<string, unknown> = { ...value };
    for (const [field, property] of Object.entries(schema.properties)) {
      if (record[field] === undefined && !schema.required.includes(field)) {
        continue;
      }
      if (!(field in record)) {
        violations.push(`${path}.${field}: missing`);
        continue;
      }
      collectViolations(property, record[field], `${path}.${field}`, violations);
    }
    for (const field of Object.keys(record)) {
      if (!(field in schema.properties)) {
        violations.push(`${path}.${field}: not in the schema`);
      }
    }
    return;
  }
  if (schema.type === "array") {
    if (!Array.isArray(value)) {
      violations.push(`${path}: expected a list, got ${show(value)}`);
      return;
    }
    value.forEach((item: unknown, index) => {
      collectViolations(schema.items, item, `${path}[${String(index)}]`, violations);
    });
    return;
  }
  if ("format" in schema) {
    if (!isMoment(value)) {
      violations.push(`${path}: expected a date, got ${show(value)}`);
    }
    return;
  }
  if (!isScalar(schema.type, value)) {
    violations.push(`${path}: expected ${describeKind(schema.type)}, got ${show(value)}`);
  }
}

/** Whether a value is a `Date` that names a real moment, not the invalid `Date` a bad parse makes. */
function isMoment(value: unknown): value is Date {
  return value instanceof Date && !Number.isNaN(value.getTime());
}

/** Whether a value is one JSON value of the given scalar kind. */
function isScalar(kind: ScalarKind, value: unknown): boolean {
  switch (kind) {
    case "integer":
      return Number.isInteger(value);
    case "number":
      return typeof value === "number" && Number.isFinite(value);
    case "string":
      return typeof value === "string";
    case "boolean":
      return typeof value === "boolean";
  }
}

/** The kind as it reads in a violation: "an integer", "a number". */
function describeKind(kind: ScalarKind): string {
  return kind === "integer" ? "an integer" : `a ${kind}`;
}

/**
 * A value as it reads in a violation. JSON where JSON can say it; the
 * values JSON cannot carry (`undefined`, `NaN`, infinities) by their own
 * names, since those are exactly the ones worth seeing in a message; and a
 * `Date` as `Date(...)` around its ISO string, or `Date(invalid)`, so it
 * never reads as the string JSON would make of it.
 */
function show(value: unknown): string {
  if (value instanceof Date) {
    return `Date(${isMoment(value) ? value.toISOString() : "invalid"})`;
  }
  if (value === undefined || (typeof value === "number" && !Number.isFinite(value))) {
    return String(value);
  }
  return JSON.stringify(value);
}
