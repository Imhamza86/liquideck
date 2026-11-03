/**
 * Sources: definitions of how data reaches a deck. Polled sources fetch on
 * their own cadence; event sources hold a connection that pushes reports.
 *
 * A source is a definition: it holds no data. A running deck holds what
 * each source last reported, so the same module run by two test decks gives
 * each its own. The runtime reaches a definition's fetch, cadence and
 * secrets through {@link sourceInternals}, which is not part of the
 * authoring API.
 */
import { defineClient, type SourceDefinition } from "./source-client.js";
import type { DataOf, DataShape } from "./shape.js";
import type { EventSource, Patch, Source, Stamped } from "./types.js";

/** What the runtime needs of a polled source: the client definition, which carries the fetch, cadence and secrets. */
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
      patches.set(patch, { source: source, change: change as (data: unknown) => unknown });
      return patch;
    },
  };
  return Object.freeze(source);
}

/**
 * A polled source as its author writes it, for {@link defineSource}.
 *
 * @typeParam Shape - The shape of the data, inferred from `shape` so that
 * `fetch` is checked against it.
 * @typeParam Secret - The names of the secrets the source declares,
 * inferred from `secrets` so that `fetch` can read only those.
 *
 * @public
 */
export interface SourceSpec<Shape extends DataShape, Secret extends string = never> {
  /** The source's name, as logs, refusals and a patch's `source` show it. Unique within a deck. */
  readonly name: string;
  /** The shape of the data each fetch resolves to; data outside it is a failed fetch. */
  readonly shape: Shape;
  /**
   * How often the deck fetches, in milliseconds; a positive number. Left
   * out, every 30 000 ms (30 s), which suits counts and states a person
   * reads at a glance.
   */
  readonly cadenceMs?: number;
  /**
   * The names of the secrets the fetch needs, such as an API key. Each is 1
   * to 64 letters and digits, starting with a letter, and declared once.
   * Left out, the source needs none.
   */
  readonly secrets?: readonly Secret[];
  /**
   * Get the data once from the outside world. It may reject or throw: a
   * failure leaves the last data in place, marked stale. The live world
   * runs it only when every declared secret is stored.
   *
   * @param context - The value of every secret the source declares, by name.
   * @returns The data, as the shape describes it.
   */
  fetch(context: { readonly secrets: Readonly<Record<Secret, string>> }): Promise<DataOf<Shape>>;
}

/**
 * An event source as its author writes it, for {@link defineEventSource}.
 *
 * @typeParam Shape - The shape of one event, inferred from `shape` so that
 * `emit` is checked against it.
 * @typeParam Secret - The names of the secrets the connection needs.
 *
 * @public
 */
export interface EventSourceSpec<Shape extends DataShape, Secret extends string = never> {
  /** The source's name, as logs, refusals and a patch's `source` show it. Unique within a deck. */
  readonly name: string;
  /** The shape of one event; an event outside it is dropped and logged, and the events kept are unchanged. */
  readonly shape: Shape;
  /** How many of the latest events the deck keeps, oldest dropped first; a whole number, at least 1. */
  readonly keep: number;
  /** The names of the secrets the connection needs, such as an API key. Left out, it needs none. */
  readonly secrets?: readonly Secret[];
  /**
   * Open the connection and call `emit` for each event. Resolve when the
   * connection ends and reject when it fails; either way the deck connects
   * again, after 1 s, doubling to 60 s while it fails.
   *
   * @param context - `emit` for each event, the `signal` aborted when the
   * deck no longer wants the connection, and the declared secrets by name.
   * @returns A promise that settles when the connection ends.
   */
  connect(context: {
    readonly emit: (event: DataOf<Shape>) => void;
    readonly signal: AbortSignal;
    readonly secrets: Readonly<Record<Secret, string>>;
  }): Promise<void>;
}

/**
 * Define a polled source: data the deck fetches on a cadence. A source is a
 * definition and holds no data; each running deck keeps what it last
 * fetched. Data outside the shape is a failed fetch, including a value
 * outside a `oneOf`.
 *
 * @example
 * ```ts
 * export const tasks = defineSource({
 *   name: "tasks",
 *   shape: { overdue: "integer" },
 *   cadenceMs: 60_000,
 *   fetch: async () => ({ overdue: await countOverdue() }),
 * });
 * ```
 *
 * @param spec - The source's name, shape, fetch, cadence and secrets.
 * @returns The source, for `view.data(source)` and an action's `expect`.
 * @throws RangeError for a cadence that is not positive, a secret's name
 * that is malformed or declared twice, or a malformed shape.
 *
 * @public
 */
export function defineSource<const Shape extends DataShape, const Secret extends string = never>(spec: SourceSpec<Shape, Secret>): Source<DataOf<Shape>> {
  const definition = defineClient({
    name: spec.name,
    shape: spec.shape,
    ...(spec.cadenceMs === undefined ? {} : { cadenceMs: spec.cadenceMs }),
    ...(spec.secrets === undefined ? {} : { secrets: spec.secrets }),
    fetch: (context) => spec.fetch(context),
  });
  const source = sourceFace<DataOf<Shape>>(spec.name, spec.shape);
  sources.set(source, { kind: "polled", definition });
  return source;
}

/**
 * Define an event source: one pushed to (a WebSocket, a file watch) rather
 * than polled. Its data is the last `keep` events, oldest first, each
 * stamped with when it arrived on the deck clock and numbered.
 *
 * - Before the first connection the data is `undefined`; connected with
 *   nothing yet it is `[]`.
 * - Stale means not connected now. The events already received stay.
 *
 * @param spec - The source's name, event shape, how many events to keep,
 * how to connect, and the secrets the connection needs.
 * @returns The event source.
 * @throws RangeError when `keep` is not a whole number of at least 1.
 *
 * @public
 */
export function defineEventSource<const Shape extends DataShape, const Secret extends string = never>(spec: EventSourceSpec<Shape, Secret>): EventSource<DataOf<Shape>> {
  if (!Number.isInteger(spec.keep) || spec.keep < 1) {
    throw new RangeError(`Event source ${JSON.stringify(spec.name)} must keep at least one event; got ${String(spec.keep)}.`);
  }
  const source = sourceFace<readonly Stamped<DataOf<Shape>>[]>(spec.name, spec.shape) as EventSource<DataOf<Shape>>;
  sources.set(source, {
    kind: "event",
    keep: spec.keep,
    secrets: spec.secrets ?? [],
    connect: (context) => spec.connect(context),
  });
  return source;
}
