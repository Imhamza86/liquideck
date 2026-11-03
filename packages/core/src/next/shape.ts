/**
 * The shape of a source's data: today's shorthand (../schema.ts) with one
 * kind added, a closed set of strings, so a status read from the world is
 * typed as its values and a lookup table keyed by it needs no cast.
 *
 * The published schema and the check of delivered data are today's: a
 * shape is compiled by turning each `oneOf` into today's `"string"`, and the
 * closed set is then checked on its own, so a value outside it is a
 * violation named by its place like any other.
 */
import { schemaFor, schemaViolations, type DataShape as TodayShape, type FieldKind as TodayKind, type ObjectSchema } from "../schema.js";

/**
 * The scalar kinds, as today.
 *
 * @public
 */
export type ScalarKind = "integer" | "number" | "string" | "boolean";

/**
 * A string that is one of these values. Published as a JSON Schema `enum`.
 *
 * @typeParam Value - The values the string may take.
 *
 * @public
 */
export interface OneOf<Value extends string> {
  /** The values, in the order they were given. */
  readonly oneOf: readonly Value[];
}

/**
 * A field that holds one of a closed set of strings.
 *
 * @param values - The values the field may take, at least one.
 * @returns The kind, for a shape: `{ state: oneOf("allow", "asks") }`.
 *
 * @public
 */
export function oneOf<const Values extends readonly [string, ...string[]]>(...values: Values): OneOf<Values[number]> {
  return { oneOf: values };
}

/**
 * A list of records, written as one record in brackets, as today.
 *
 * @public
 */
export type ListShape = readonly [DataShape];

/**
 * A field name to its kind; a name ending in `?` may be missing, as today.
 *
 * @public
 */
export interface DataShape {
  /** The field's kind. */
  readonly [field: string]: FieldKind;
}

/**
 * What one field of a {@link DataShape} holds.
 *
 * @public
 */
export type FieldKind = ScalarKind | "date" | OneOf<string> | DataShape | ListShape;

/**
 * The TypeScript type of the value a field of kind `Kind` holds.
 *
 * @typeParam Kind - The field's kind.
 *
 * @public
 */
export type FieldValue<Kind extends FieldKind> =
  Kind extends OneOf<infer Value>
    ? Value
    : Kind extends "integer" | "number"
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
 * The data a shape describes, as today.
 *
 * @typeParam Shape - The shape.
 *
 * @public
 */
export type DataOf<Shape extends DataShape> = {
  readonly [Field in keyof Shape as Field extends `${infer Name}?` ? Name : Field]:
    | FieldValue<Shape[Field]>
    | (Field extends `${string}?` ? undefined : never);
};

/** Whether a kind is the closed set of strings this module adds. */
function isOneOf(kind: FieldKind): kind is OneOf<string> {
  return typeof kind === "object" && !Array.isArray(kind) && "oneOf" in kind && Array.isArray((kind as { readonly oneOf?: unknown }).oneOf);
}

/** Whether a kind is a list of records. */
function isList(kind: FieldKind): kind is ListShape {
  return Array.isArray(kind);
}

/** A field's name without the `?` that marks it as possibly missing. */
const fieldName = (written: string) => (written.endsWith("?") ? written.slice(0, -1) : written);

/**
 * The shape in today's terms, every `oneOf` a `"string"`, for today's
 * schema compiler, checker and source base.
 *
 * @param shape - A v2 shape.
 * @returns The same shape with each closed set of strings widened to a string.
 */
export function asTodayShape(shape: DataShape): TodayShape {
  const out: Record<string, TodayKind> = {};
  for (const [written, kind] of Object.entries(shape)) {
    out[written] = asTodayKind(kind);
  }
  return out;
}

function asTodayKind(kind: FieldKind): TodayKind {
  if (typeof kind === "string") return kind;
  if (isOneOf(kind)) return "string";
  if (isList(kind)) return [asTodayShape(kind[0])];
  return asTodayShape(kind);
}

/**
 * The JSON Schema a shape publishes: today's, with each closed set of
 * strings an `enum`.
 *
 * @param shape - The shape a source declared.
 * @returns The closed object schema.
 * @throws RangeError as today's compiler does, for a field named only `?`
 * or named twice.
 *
 * @public
 */
export function schemaOf(shape: DataShape): ObjectSchema {
  const schema = schemaFor(asTodayShape(shape));
  addEnums(shape, schema);
  return schema;
}

/** Write each `oneOf` into the compiled schema as an `enum` beside today's `type: "string"`. */
function addEnums(shape: DataShape, schema: ObjectSchema): void {
  for (const [written, kind] of Object.entries(shape)) {
    const property = schema.properties[fieldName(written)];
    if (property === undefined) continue;
    if (isOneOf(kind)) Object.assign(property, { enum: [...kind.oneOf] });
    else if (isList(kind) && property.type === "array") addEnums(kind[0], property.items);
    else if (typeof kind === "object" && !isList(kind) && property.type === "object") addEnums(kind, property);
  }
}

/**
 * Every way a value departs from a shape, named by its place (`$.a[2].b`),
 * as today's checker names them, with a value outside a closed set named
 * the same way.
 *
 * @param shape - The shape a source declared.
 * @param value - Data a source is about to deliver.
 * @returns The violations, empty when the value conforms.
 *
 * @public
 */
export function shapeViolations(shape: DataShape, value: unknown): readonly string[] {
  return [...schemaViolations(schemaFor(asTodayShape(shape)), value), ...oneOfViolations(shape, value)];
}

/**
 * The values outside a closed set of strings, named by their place. Only
 * the closed sets are checked: everything else is today's checker's.
 *
 * @param shape - A v2 shape.
 * @param value - Data a source is about to deliver.
 * @returns The violations, empty when every closed set holds.
 */
export function oneOfViolations(shape: DataShape, value: unknown): readonly string[] {
  const violations: string[] = [];
  collectEnumViolations(shape, value, "$", violations);
  return violations;
}

function collectEnumViolations(shape: DataShape, value: unknown, path: string, out: string[]): void {
  if (typeof value !== "object" || value === null) return;
  const record = value as Readonly<Record<string, unknown>>;
  for (const [written, kind] of Object.entries(shape)) {
    const field = fieldName(written);
    const at = `${path}.${field}`;
    const held = record[field];
    if (held === undefined) continue;
    if (isOneOf(kind)) {
      if (typeof held === "string" && !kind.oneOf.includes(held)) {
        out.push(`${at}: expected one of ${kind.oneOf.map((each) => JSON.stringify(each)).join(", ")}, got ${JSON.stringify(held)}`);
      }
    } else if (isList(kind)) {
      if (Array.isArray(held)) held.forEach((item: unknown, index) => { collectEnumViolations(kind[0], item, `${at}[${String(index)}]`, out); });
    } else if (typeof kind === "object") {
      collectEnumViolations(kind, held, at, out);
    }
  }
}
