/**
 * The source base: the one thing every per-app client is built on.
 *
 * A source is the only place a user project talks to the outside world. It
 * holds the business logic of one app ("overdue count", "tasks due today"),
 * knows nothing about keys or pixels, and hands its data out as events. A
 * client author writes three things, a name, the shape of the data and how
 * to fetch it, and the base supplies the rest to every client alike:
 *
 * - a published JSON Schema for the data, compiled from the shape, so a mock
 *   can generate conforming data and a test can check an event against it;
 * - one error shape: whatever the fetch does, throwing included, a
 *   subscriber hears a {@link FailureEvent}, a value the rest of the deck can
 *   render as stale, never an exception and never a silent zero; data that
 *   steps outside the client's own schema is a failure too;
 * - logging of every refresh, data or failure, in one shape;
 * - mockability: anything downstream holds a {@link Source}, and the testing
 *   package's mock is a `Source` too, so the real client and the mock are
 *   interchangeable with no change downstream;
 * - a cadence: how often the deck refreshes the client, named by the client
 *   when its data warrants one and {@link DEFAULT_CADENCE_MS} otherwise, so
 *   that nobody downstream decides when to fetch.
 *
 * This module imports nothing from the button model, render descriptions or
 * layouts, and a source never will: data leaves this layer as events and the
 * layer never reaches into UI state, presentation or layout. Nothing but the
 * layout boundary ever holds a source; a button sees only the events.
 */

import { schemaFor, schemaViolations } from "./schema.js";
import type { DataOf, DataShape, ObjectSchema } from "./schema.js";

/**
 * What a client author writes: the whole of a per-app client.
 *
 * @typeParam Shape - The shape of the data, inferred from `shape` so that
 * `fetch` is checked against it.
 *
 * @public
 */
export interface SourceClient<Shape extends DataShape> {
  /**
   * The client's name, as it appears in logs and failure messages. Unique
   * within a project.
   */
  readonly name: string;

  /** The shape of the data each fetch delivers; see {@link DataShape}. */
  readonly shape: Shape;

  /**
   * How often the deck refreshes this client, in ms; must be positive.
   *
   * The cadence is the client's because it is a fact about the data: how
   * fast it changes and what a fetch costs. A deck refreshes a source at
   * this interval wherever it is bound, and a source two keys share is
   * refreshed once. Most clients leave it out and get
   * {@link DEFAULT_CADENCE_MS}; a client names one when its data moves
   * faster than that or its fetch is too dear to make that often.
   */
  readonly cadenceMs?: number;

  /**
   * Get the data once from the outside world.
   *
   * This is where the business logic lives and the only place a user project
   * reaches an app. It may reject or throw freely: the base turns any failure
   * into a {@link FailureEvent}. It must resolve to data of exactly `shape`;
   * anything else is reported as a failure, never delivered.
   *
   * @returns The data, as the shape describes it.
   */
  fetch(): Promise<DataOf<Shape>>;
}

/**
 * A client on the base: what `defineSource` makes of a {@link SourceClient}.
 *
 * The shape has been compiled into the published {@link SourceDefinition.schema};
 * the name and fetch are the author's. Like a `ButtonDefinition`, a source
 * definition holds no state and can be mounted many times, each `createSource`
 * giving an independent live source. It is what the layout will name and what
 * the mock stands in for.
 *
 * @typeParam Data - The type of the data a fetch delivers.
 *
 * @public
 */
export interface SourceDefinition<Data> {
  /** The client's name, for logs and failure messages. */
  readonly name: string;

  /**
   * The JSON Schema of the data, published for tools: a closed object with
   * every field of the client's shape required.
   */
  readonly schema: ObjectSchema;

  /**
   * How often the deck refreshes the client, in ms: the client's own cadence,
   * or {@link DEFAULT_CADENCE_MS} when it named none.
   */
  readonly cadenceMs: number;

  /**
   * The client's fetch, exactly as written. Callers other than the base
   * should prefer a live source's `refresh`, which adds the error shape and
   * the logging.
   *
   * @returns The data for one fetch.
   */
  fetch(): Promise<Data>;
}

/**
 * Author a client on the source base.
 *
 * The shape is compiled into the published schema and the data type is
 * inferred from it, so a client declares its fields once and the compiler
 * holds `fetch` to them. A user project reads this as "this file defines a
 * source"; nothing else about the client is written here.
 *
 * @example
 * ```ts
 * export const taskCounts = defineSource({
 *   name: "task-counts",
 *   shape: { overdue: "integer", dueToday: "integer" },
 *   fetch: async () => ({ overdue: await countOverdue(), dueToday: await countDueToday() }),
 * });
 * ```
 *
 * @param client - The client's name, data shape and fetch, and its cadence
 * if the default will not do.
 * @returns The definition, with its schema published and its cadence settled,
 * ready to mount or mock.
 * @throws RangeError when `cadenceMs` is given and is not a positive number.
 *
 * @public
 */
export function defineSource<const Shape extends DataShape>(
  client: SourceClient<Shape>,
): SourceDefinition<DataOf<Shape>> {
  const cadenceMs = client.cadenceMs ?? DEFAULT_CADENCE_MS;
  if (!(cadenceMs > 0)) {
    throw new RangeError(`Source ${JSON.stringify(client.name)} needs a positive number of ms as its cadence; got ${String(client.cadenceMs)}.`);
  }
  return {
    name: client.name,
    schema: schemaFor(client.shape),
    cadenceMs,
    fetch: () => client.fetch(),
  };
}

/**
 * How often the deck refreshes a source whose client named no cadence: every
 * thirty seconds.
 *
 * Chosen for the data a deck key usually shows, counts and states from apps
 * on the same machine, which a person reads at a glance and does not expect
 * to move by the second; a fetch that often costs nothing noticeable. A
 * client whose data warrants another rate names its own `cadenceMs`.
 *
 * @public
 */
export const DEFAULT_CADENCE_MS = 30_000;

/**
 * One delivery of data from a source.
 *
 * @typeParam Data - The type of the data, as the source's shape describes it.
 *
 * @public
 */
export interface DataEvent<Data> {
  /** Discriminates a data event from a failure. */
  readonly type: "data";
  /** The data, conforming to the source's schema. */
  readonly data: Data;
}

/**
 * The one error shape: a refresh that produced no data.
 *
 * A failure is a value, not an exception. It reaches subscribers the same way
 * data does, so whatever is downstream can show that its last data is stale
 * rather than crash or show a zero it never received. The event is plain
 * JSON-serialisable data, so a scenario can record one; the thrown value
 * itself goes to the log, not here.
 *
 * @public
 */
export interface FailureEvent {
  /** Discriminates a failure from a data event. */
  readonly type: "failure";
  /** Why there is no data, for a log or a person: the error's own message. */
  readonly message: string;
}

/**
 * Everything a source emits: data, or a failure. Every refresh produces
 * exactly one of these.
 *
 * @typeParam Data - The type of the data, as the source's shape describes it.
 *
 * @public
 */
export type SourceEvent<Data> = DataEvent<Data> | FailureEvent;

/**
 * One line of a source's log: which source, what it emitted, and for a
 * failure, what was thrown or which violations were found.
 *
 * The event is the same value subscribers received, so the log and the deck
 * never disagree about what happened.
 *
 * @public
 */
export interface SourceLogEntry {
  /** The name of the source. */
  readonly source: string;
  /** The event the refresh produced. */
  readonly event: SourceEvent<unknown>;
  /**
   * For a failure, the reason as the runtime saw it: the value the fetch
   * threw, or the list of schema violations in the data. Absent for data.
   */
  readonly cause?: unknown;
}

/**
 * Where a source's log lines go. The default writes to the console.
 *
 * @public
 */
export type SourceLog = (entry: SourceLogEntry) => void;

/**
 * Choices for mounting a source.
 *
 * @public
 */
export interface SourceOptions {
  /**
   * Where log lines go. Defaults to the console: data at debug level, a
   * failure with its cause at error level.
   */
  readonly log?: SourceLog;
}

/**
 * A live source: one mounted client, delivering events to its subscribers.
 *
 * This is the whole of what anything downstream of a source may hold, and the
 * mock in the testing package is one too. On the deck the surface's poller
 * calls `refresh` on the source's cadence (see `createSourcePoller`); a test
 * may call it directly to make a particular event happen now.
 *
 * @typeParam Data - The type of the data, as the source's shape describes it.
 *
 * @public
 */
export interface Source<Data> {
  /** The client's name. */
  readonly name: string;

  /** The client's published JSON Schema. */
  readonly schema: ObjectSchema;

  /** How often the deck refreshes this source, in ms; the definition's. */
  readonly cadenceMs: number;

  /**
   * Hear every event the source emits from now on.
   *
   * @param listener - Called once per refresh with the event it produced.
   * @returns A function that stops the listener hearing further events.
   */
  subscribe(listener: (event: SourceEvent<Data>) => void): () => void;

  /**
   * Fetch once and emit exactly one event: data when the fetch delivered data
   * inside the schema, a failure otherwise. The event is logged, delivered to
   * every subscriber, and returned. Never rejects on the fetch's account.
   *
   * @returns The event this refresh produced.
   */
  refresh(): Promise<SourceEvent<Data>>;
}

/**
 * Mount a source definition as a live source.
 *
 * Each call is an independent instance with its own subscribers; mounting the
 * same definition twice shares nothing but the client.
 *
 * @param definition - The client to mount.
 * @param options - Where the log goes.
 * @returns A live source.
 *
 * @public
 */
export function createSource<Data>(definition: SourceDefinition<Data>, options: SourceOptions = {}): Source<Data> {
  const log = options.log ?? logToConsole;
  const listeners = new Set<(event: SourceEvent<Data>) => void>();

  async function refresh(): Promise<SourceEvent<Data>> {
    const outcome = await fetchOutcome(definition);
    log(outcome.cause === undefined ? { source: definition.name, event: outcome.event } : { source: definition.name, ...outcome });
    for (const listener of listeners) {
      listener(outcome.event);
    }
    return outcome.event;
  }

  return {
    name: definition.name,
    schema: definition.schema,
    cadenceMs: definition.cadenceMs,
    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    refresh,
  };
}

/** What one fetch came to: the event to emit and, for a failure, why. */
interface FetchOutcome<Data> {
  readonly event: SourceEvent<Data>;
  readonly cause?: unknown;
}

/**
 * Run the client's fetch and turn whatever happens into one event. A throw,
 * synchronous or rejected, becomes a failure with the error's message; data
 * outside the schema becomes a failure quoting the violations.
 */
async function fetchOutcome<Data>(definition: SourceDefinition<Data>): Promise<FetchOutcome<Data>> {
  let data: Data;
  try {
    data = await definition.fetch();
  } catch (error: unknown) {
    return { event: { type: "failure", message: describeError(error) }, cause: error };
  }
  const violations = schemaViolations(definition.schema, data);
  if (violations.length > 0) {
    return {
      event: {
        type: "failure",
        message: `${definition.name} returned data outside its schema: ${violations.join("; ")}`,
      },
      cause: violations,
    };
  }
  return { event: { type: "data", data } };
}

/** A thrown value as a failure message: an Error's message, anything else as text. */
function describeError(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/** The default log: data at debug level, failures with their cause at error level. */
function logToConsole(entry: SourceLogEntry): void {
  if (entry.event.type === "failure") {
    console.error(`[liquideck] source ${entry.source} failed: ${entry.event.message}`, ...("cause" in entry ? [entry.cause] : []));
  } else {
    console.debug(`[liquideck] source ${entry.source} delivered data`);
  }
}
