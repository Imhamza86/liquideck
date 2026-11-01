/**
 * The data schema: what a source says about the shape of its data.
 *
 * A client on the source base publishes a JSON Schema for the data it
 * delivers, so that a mock can generate conforming data mechanically and a
 * test can check an event against it, with no fixture written by hand. This
 * module holds the small, hand-written subset of JSON Schema the framework
 * uses: four scalar kinds, closed objects of them nested as deep as a client
 * likes, and lists of such objects. It is deliberately not a general JSON
 * Schema implementation; the subset grows only when a client's data needs a
 * keyword it lacks, as the list did when the first flow showed one key per
 * record of a source's data.
 *
 * A client author never writes the schema itself. They write a
 * {@link DataShape}, the shorthand `{ overdue: "integer" }`, and
 * `defineSource` compiles it into the {@link DataSchema} that is published
 * and typed through {@link DataOf}. The three are one fact in three forms:
 * the shorthand an author reads, the standard document a tool reads, and the
 * type the compiler checks a fetch against.
 */

/**
 * The scalar kinds a field can hold. These are JSON Schema's own type names;
 * `integer` is a `number` with no fractional part.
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
 * name to a scalar kind, to a nested shape, or to a list of records.
 *
 * Every field named is required, and no other field may appear; a shape
 * says exactly what a data event carries. Two counts are described whole by
 * `{ overdue: "integer", dueToday: "integer" }`.
 *
 * @public
 */
export interface DataShape {
  /** A field's kind, the shape of the object it holds, or the shape of the records it lists. */
  readonly [field: string]: ScalarKind | DataShape | ListShape;
}

/**
 * The TypeScript type of the data a {@link DataShape} describes, so a
 * client's `fetch` is checked against the shape it declared and nothing
 * downstream needs a second declaration of the same fields.
 *
 * @typeParam Shape - The shape, as `defineSource` infers it from the client.
 *
 * @public
 */
export type DataOf<Shape extends DataShape> = {
  readonly [Field in keyof Shape]: Shape[Field] extends "integer" | "number"
    ? number
    : Shape[Field] extends "string"
      ? string
      : Shape[Field] extends "boolean"
        ? boolean
        : Shape[Field] extends readonly [infer Item extends DataShape]
          ? readonly DataOf<Item>[]
          : Shape[Field] extends DataShape
            ? DataOf<Shape[Field]>
            : never;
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
 * A JSON Schema for a closed object: every property listed is required and
 * no other property is allowed. This is the shape every source publishes at
 * its root, and the shape a nested {@link DataShape} compiles to.
 *
 * @public
 */
export interface ObjectSchema {
  /** Discriminates an object schema from a scalar one. */
  readonly type: "object";
  /** The schema of each property, by name. */
  readonly properties: Readonly<Record<string, DataSchema>>;
  /** Every property name, in declaration order: all of them are required. */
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
 * closed object of scalars, objects and lists, or a list of such objects. A
 * document in this subset is a valid JSON Schema any standard tool can read;
 * the framework's own validator and mock read nothing more than this.
 *
 * @public
 */
export type DataSchema = ScalarSchema | ObjectSchema | ArraySchema;

/**
 * Whether a field's shape is a list: the one-item tuple, as against the
 * object a nested shape is. `Array.isArray` alone cannot narrow a readonly
 * tuple, so the check is named here.
 */
function isListShape(kind: DataShape | ListShape): kind is ListShape {
  return Array.isArray(kind);
}

/**
 * Compile a client's shorthand shape into the JSON Schema it publishes.
 *
 * @param shape - The shape a client author wrote.
 * @returns A closed object schema with every field required, nested shapes
 * compiled the same way.
 */
export function schemaFor(shape: DataShape): ObjectSchema {
  const properties: Record<string, DataSchema> = {};
  for (const [field, kind] of Object.entries(shape)) {
    properties[field] = typeof kind === "string" ? { type: kind } : isListShape(kind) ? { type: "array", items: schemaFor(kind[0]) } : schemaFor(kind);
  }
  return {
    type: "object",
    properties,
    required: Object.keys(shape),
    additionalProperties: false,
  };
}

/**
 * Check a value against a schema and name every way it departs from it.
 *
 * Each violation names the place in the value (`$` is the root, `$.a.b` a
 * nested field, `$.a[2]` the third item of a list) and what was expected
 * there, so a failure message can quote the list as it is. A conforming
 * value yields an empty list.
 *
 * @example
 * ```ts
 * schemaViolations(taskCounts.schema, { overdue: 1.5 });
 * // ["$.overdue: expected an integer, got 1.5", "$.dueToday: missing"]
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
    if (typeof value !== "object" || value === null || Array.isArray(value)) {
      violations.push(`${path}: expected an object, got ${show(value)}`);
      return;
    }
    const record: Record<string, unknown> = { ...value };
    for (const field of schema.required) {
      const property = schema.properties[field];
      if (property === undefined) {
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
  if (!isScalar(schema.type, value)) {
    violations.push(`${path}: expected ${describeKind(schema.type)}, got ${show(value)}`);
  }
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
 * names, since those are exactly the ones worth seeing in a message.
 */
function show(value: unknown): string {
  if (value === undefined || (typeof value === "number" && !Number.isFinite(value))) {
    return String(value);
  }
  return JSON.stringify(value);
}
