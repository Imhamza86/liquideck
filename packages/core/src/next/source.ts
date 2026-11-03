/**
 * Sources: where data comes from. A polled source is today's
 * `defineSource` (../source.ts), with a shape that may hold a closed set of
 * strings; an event source is pushed to rather than polled.
 *
 * A source is a definition: it holds no data. A running deck holds what
 * each source last reported, so the same module run by two test decks gives
 * each its own. The runtime reaches a definition's fetch, cadence and
 * secrets through {@link sourceInternals}, which is not part of the
 * authoring API.
 */
import type { DataShape as TodayShape } from "../schema.js";
import { defineSource as defineTodaySource, type SourceDefinition } from "../source.js";
import { asTodayShape, oneOfViolations, type DataOf, type DataShape } from "./shape.js";
import type { EventSource, Patch, Source, Stamped } from "./types.js";

/** What the runtime needs of a polled source: today's definition, which carries the fetch, cadence and secrets. */
export interface PolledInternals {
  readonly kind: "polled";
  readonly definition: SourceDefinition<unknown>;
}

/** What the runtime needs of an event source. */
export interface EventInternals {
  readonly kind: "event";
  readonly keep: number;
  readonly secrets: readonly string[];
  connect(context: { emit(event: unknown): void; readonly signal: AbortSignal; readonly secrets: Readonly<Record<string, string>> }): Promise<void>;
}

/** What the runtime knows of a source beyond the authoring API. */
export type SourceInternals = PolledInternals | EventInternals;

/** What a patch carries for the runtime: its source and its change. */
export interface PatchInternals {
  readonly source: Source<unknown>;
  readonly change: (data: unknown) => unknown;
}

const sources = new WeakMap<object, SourceInternals>();
const patches = new WeakMap<object, PatchInternals>();

/**
 * The runtime's view of a source.
 *
 * @param source - A source made by `defineSource` or `defineEventSource`.
 * @returns Its internals.
 * @throws TypeError for an object no `define…Source` made.
 */
export function sourceInternals(source: Source<unknown>): SourceInternals {
  const found = sources.get(source);
  if (found === undefined) throw new TypeError(`${JSON.stringify(source.name)} is not a source made by defineSource or defineEventSource.`);
  return found;
}

/**
 * The runtime's view of an expected change.
 *
 * @param patch - A patch made by `source.patch`.
 * @returns Its source and change.
 * @throws TypeError for an object no `patch` made.
 */
export function patchInternals(patch: Patch): PatchInternals {
  const found = patches.get(patch);
  if (found === undefined) throw new TypeError(`An expected change for ${JSON.stringify(patch.source)} was not made by its source's patch.`);
  return found;
}

/** The authoring face of a source: its name, its shape and `patch`. */
function sourceFace<Data>(name: string, shape: DataShape): Source<Data> {
  const source: Source<Data> = {
    name,
    shape,
    patch(change) {
      const patch: Patch = Object.freeze({ source: name });
      patches.set(patch, { source: source as Source<unknown>, change: change as (data: unknown) => unknown });
      return patch;
    },
  };
  return Object.freeze(source);
}

/**
 * Define a polled source, as today's `defineSource`: a name, the shape of
 * the data, how to fetch it, how often, and the secrets the fetch needs.
 *
 * Data outside the shape is a failed refresh, as today, and so is a value
 * outside a `oneOf`.
 *
 * @param client - The source's name, shape, fetch, cadence and secrets.
 * @returns The source.
 * @throws RangeError as today's `defineSource` does: a cadence that is not
 * positive, a malformed or repeated secret's name, a malformed shape.
 *
 * @public
 */
export function defineSource<const Shape extends DataShape, const Secret extends string = never>(client: {
  readonly name: string;
  readonly shape: Shape;
  readonly cadenceMs?: number;
  readonly secrets?: readonly Secret[];
  fetch(context: { readonly secrets: Readonly<Record<Secret, string>> }): Promise<DataOf<Shape>>;
}): Source<DataOf<Shape>> {
  const definition = defineTodaySource<TodayShape, string>({
    name: client.name,
    shape: asTodayShape(client.shape),
    ...(client.cadenceMs === undefined ? {} : { cadenceMs: client.cadenceMs }),
    ...(client.secrets === undefined ? {} : { secrets: client.secrets }),
    fetch: async (context) => {
      const data = await client.fetch(context as { readonly secrets: Readonly<Record<Secret, string>> });
      const outside = oneOfViolations(client.shape, data);
      if (outside.length > 0) throw new Error(`${client.name} delivered data outside its shape: ${outside.join("; ")}`);
      return data as never;
    },
  }) as SourceDefinition<unknown>;
  const source = sourceFace<DataOf<Shape>>(client.name, client.shape);
  sources.set(source, { kind: "polled", definition });
  return source;
}

/**
 * Define an event source: one pushed to (a WebSocket, a file watch) rather
 * than polled. Its data is the last `keep` events, oldest first, each
 * stamped with when it arrived on the deck clock and numbered.
 *
 * - `connect` opens the connection and calls `emit` for each event; it
 *   resolves when the connection ends and rejects when it fails. Either way
 *   the runtime connects again, after 1 s, doubling to 60 s while it fails.
 * - Before the first connection the data is `undefined`; connected with
 *   nothing yet it is `[]`.
 * - Stale means not connected now. The events already received stay.
 *
 * @param client - The source's name, event shape, how many events to keep,
 * how to connect, and the secrets the connection needs.
 * @returns The event source.
 * @throws RangeError when `keep` is not a whole number of at least 1.
 *
 * @public
 */
export function defineEventSource<const Shape extends DataShape, const Secret extends string = never>(client: {
  readonly name: string;
  readonly shape: Shape;
  readonly keep: number;
  readonly secrets?: readonly Secret[];
  connect(context: {
    emit(event: DataOf<Shape>): void;
    readonly signal: AbortSignal;
    readonly secrets: Readonly<Record<Secret, string>>;
  }): Promise<void>;
}): EventSource<DataOf<Shape>> {
  if (!Number.isInteger(client.keep) || client.keep < 1) {
    throw new RangeError(`Event source ${JSON.stringify(client.name)} must keep at least one event; got ${String(client.keep)}.`);
  }
  const source = sourceFace<readonly Stamped<DataOf<Shape>>[]>(client.name, client.shape) as EventSource<DataOf<Shape>>;
  sources.set(source, {
    kind: "event",
    keep: client.keep,
    secrets: client.secrets ?? [],
    connect: (context) => client.connect(context as Parameters<typeof client.connect>[0]),
  });
  return source;
}
