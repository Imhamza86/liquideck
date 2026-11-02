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
 *   that nobody downstream decides when to fetch;
 * - secrets: a client names the secrets its fetch needs, such as an API key,
 *   and the base reads them from the surface's {@link SecretStore} and hands
 *   them to the fetch, so a client never reads a file, a path or the
 *   environment for one. A secret that is not stored is a failure like any
 *   other, naming the secret and how to store it, and a secret's value never
 *   reaches a log line or a failure.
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
 * @typeParam Name - The names of the secrets the client declares, inferred
 * from `secrets` so that `fetch` can read only those.
 *
 * @public
 */
export interface SourceClient<Shape extends DataShape, Name extends string = never> {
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
   * The names of the secrets the fetch needs, such as an API key:
   * `secrets: ["mactsApiKey"]`. The user stores each one once, outside the
   * project, and the base hands its value to every fetch in
   * {@link FetchContext.secrets}. A name is 1 to 64 letters and digits,
   * starting with a letter, and each is declared once; `defineSource` throws
   * a `RangeError` otherwise. Most clients need none and leave this out.
   */
  readonly secrets?: readonly Name[];

  /**
   * Get the data once from the outside world.
   *
   * This is where the business logic lives and the only place a user project
   * reaches an app. It may reject or throw freely: the base turns any failure
   * into a {@link FailureEvent}. It must resolve to data of exactly `shape`;
   * anything else is reported as a failure, never delivered. The base runs
   * it only when every secret the client declares is stored.
   *
   * @param context - What the base hands the fetch: the secrets the client
   * declares.
   * @returns The data, as the shape describes it.
   */
  fetch(context: FetchContext<Name>): Promise<DataOf<Shape>>;
}

/**
 * What the base hands a client's fetch: what the fetch needs from outside
 * the client that the client must not read for itself.
 *
 * @typeParam Name - The names of the secrets the client declares.
 *
 * @public
 */
export interface FetchContext<Name extends string> {
  /**
   * The value of every secret the client declares, by name, read from the
   * surface's {@link SecretStore} for this fetch: `secrets.mactsApiKey`.
   * Has a value for every name the client declares and no other; no value
   * is empty, because the base does not run the fetch while a secret is
   * missing or stored empty. Empty for a client that declares none.
   */
  readonly secrets: Readonly<Record<Name, string>>;
}

/**
 * Where a surface reads the secrets its sources declare.
 *
 * The deck and the dev run read the user's own store, which lives outside
 * every project, so a secret is never under version control and never
 * packed into the plugin. A test hands in values of its own. Deck code
 * never reads a store: the source base reads it for a refresh of a client
 * that declares secrets, and the dev server reads it for the simulator
 * page's sources.
 *
 * @public
 */
export interface SecretStore {
  /**
   * The value stored under a name.
   *
   * @param name - A secret's name, as a client declares it: 1 to 64 letters
   * and digits starting with a letter.
   * @returns The value, or `undefined` when nothing is stored under the
   * name. Rejects when the store cannot be read. The base passes only
   * names `defineSource` has checked, so a store need not check them; a
   * store may reject a name that is not a secret's name, as `userSecrets`
   * does.
   */
  read(name: string): Promise<string | undefined>;

  /**
   * How a person stores a secret in this store, as a sentence for the
   * failure a missing one causes: the command to run, never a value.
   *
   * @param name - The missing secret's name.
   * @returns One sentence a person can follow to store the secret, such as
   * the command to pipe it into; it never contains a value. The base
   * appends it to the failure for a missing secret.
   */
  howToStore(name: string): string;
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
   * The JSON Schema of the data, published for tools: a closed object
   * requiring every field of the client's shape but those marked as
   * possibly missing.
   */
  readonly schema: ObjectSchema;

  /**
   * How often the deck refreshes the client, in ms: the client's own cadence,
   * or {@link DEFAULT_CADENCE_MS} when it named none.
   */
  readonly cadenceMs: number;

  /**
   * The names of the secrets the client declares, in the order declared,
   * each 1 to 64 letters and digits starting with a letter and none twice;
   * empty when it needs none.
   */
  readonly secrets: readonly string[];

  /**
   * The client's fetch, exactly as written. Callers other than the base
   * should prefer a live source's `refresh`, which reads the secrets and
   * adds the error shape and the logging.
   *
   * @param context - The secrets the client declares, by name. Must hold a
   * value for every name in {@link SourceDefinition.secrets}: the client's
   * fetch reads each as present, and the type here cannot check it.
   * @returns The data for one fetch.
   */
  fetch(context: FetchContext<string>): Promise<Data>;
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
 * A client that needs a secret names it, and its fetch is handed the value:
 *
 * ```ts
 * export const omnifocus = defineSource({
 *   name: "omnifocus",
 *   shape: { pastDue: "integer" },
 *   secrets: ["mactsApiKey"],
 *   fetch: async ({ secrets }) => ({ pastDue: await countPastDue(secrets.mactsApiKey) }),
 * });
 * ```
 *
 * @param client - The client's name, data shape and fetch, the secrets its
 * fetch needs, and its cadence if the default will not do.
 * @returns The definition, with its schema published and its cadence settled,
 * ready to mount or mock.
 * @throws RangeError when `cadenceMs` is given and is not a positive number,
 * or a secret's name is not 1 to 64 letters and digits starting with a
 * letter, or is named twice, or the shape names a field only `?` or names
 * one field twice, with and without its `?`.
 *
 * @public
 */
export function defineSource<const Shape extends DataShape, const Name extends string = never>(
  client: SourceClient<Shape, Name>,
): SourceDefinition<DataOf<Shape>> {
  const cadenceMs = client.cadenceMs ?? DEFAULT_CADENCE_MS;
  if (!(cadenceMs > 0)) {
    throw new RangeError(`Source ${JSON.stringify(client.name)} needs a positive number of ms as its cadence; got ${String(client.cadenceMs)}.`);
  }
  const secrets: readonly string[] = client.secrets ?? [];
  for (const [index, name] of secrets.entries()) {
    if (!SECRET_NAME.test(name)) {
      throw new RangeError(
        `Source ${JSON.stringify(client.name)} declares the secret ${JSON.stringify(name)}; a secret's name is letters and digits, starting with a letter, such as "mactsApiKey".`,
      );
    }
    if (secrets.indexOf(name) !== index) {
      throw new RangeError(`Source ${JSON.stringify(client.name)} declares the secret ${JSON.stringify(name)} twice.`);
    }
  }
  return {
    name: client.name,
    schema: schemaFor(client.shape),
    cadenceMs,
    secrets,
    fetch: (context) => client.fetch(context),
  };
}

/**
 * What a secret's name may be: letters and digits, starting with a letter,
 * at most 64 of them. Such a name reads as a property in a fetch
 * (`secrets.mactsApiKey`) and is safe for any store to keep it under, as a
 * file name or a key, unchanged.
 */
const SECRET_NAME = /^[A-Za-z][A-Za-z0-9]{0,63}$/;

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

  /**
   * Where the secrets the client declares are read, on every refresh, so a
   * secret stored while the deck runs is used from the next one. Defaults
   * to a store holding nothing, so a client that declares secrets fails
   * every refresh until a surface hands in a store.
   */
  readonly secretStore?: SecretStore;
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
 * @param options - Where the log goes and where the client's declared
 * secrets are read; by default the console and a store that holds nothing.
 * @returns A live source.
 *
 * @public
 */
export function createSource<Data>(definition: SourceDefinition<Data>, options: SourceOptions = {}): Source<Data> {
  const log = options.log ?? logToConsole;
  const store = options.secretStore ?? NO_SECRETS;
  const listeners = new Set<(event: SourceEvent<Data>) => void>();

  async function refresh(): Promise<SourceEvent<Data>> {
    const outcome = await fetchOutcome(definition, store);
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

/** The store a source mounted without one reads: nothing is ever stored in it. */
const NO_SECRETS: SecretStore = {
  read: () => Promise.resolve(undefined),
  howToStore: () => "This source was mounted with no secret store, so nothing can hand it one.",
};

/**
 * Run the client's fetch and turn whatever happens into one event. A secret
 * the client declares that is not stored, or a store that cannot be read,
 * becomes a failure naming the secret, and the fetch does not run. A throw,
 * synchronous or rejected, becomes a failure with the error's message; data
 * outside the schema becomes a failure quoting the violations. Every value
 * a secret has is scrubbed from what a failure says and from its cause.
 */
async function fetchOutcome<Data>(definition: SourceDefinition<Data>, store: SecretStore): Promise<FetchOutcome<Data>> {
  const secrets: Record<string, string> = {};
  for (const name of definition.secrets) {
    let value: string | undefined;
    try {
      value = await store.read(name);
    } catch (error: unknown) {
      return {
        event: { type: "failure", message: `${definition.name} could not read the secret ${JSON.stringify(name)}: ${describeError(error)}` },
        cause: error,
      };
    }
    if (value === undefined || value === "") {
      return {
        event: {
          type: "failure",
          message: `${definition.name} needs the secret ${JSON.stringify(name)}, which is not stored. ${store.howToStore(name)}`,
        },
      };
    }
    secrets[name] = value;
  }
  const scrub = scrubberOf(secrets);

  let data: Data;
  try {
    data = await definition.fetch({ secrets });
  } catch (error: unknown) {
    return { event: { type: "failure", message: scrub.text(describeError(error)) }, cause: scrub.cause(error) };
  }
  const violations = schemaViolations(definition.schema, data);
  if (violations.length > 0) {
    return {
      event: {
        type: "failure",
        message: scrub.text(`${definition.name} returned data outside its schema: ${violations.join("; ")}`),
      },
      cause: scrub.cause(violations),
    };
  }
  return { event: { type: "data", data } };
}

/**
 * What keeps a fetch's secrets out of a failure: text with every value
 * replaced by the secret's name, and a cause cut down to text.
 */
interface Scrubber {
  /** The text with every secret's value replaced by `[secret <name>]`. */
  text(text: string): string;
  /** The cause as the log may hold it. */
  cause(cause: unknown): unknown;
}

/**
 * The scrubber for one fetch's secrets. With none it changes nothing. With
 * secrets, a cause keeps only what can be scrubbed: an error becomes a
 * plain error with its name, message, stack and cause scrubbed, and any
 * other value its scrubbed text, since an error's other properties (an
 * HTTP client's copy of the request headers, say) may hold a secret.
 */
function scrubberOf(secrets: Readonly<Record<string, string>>): Scrubber {
  const entries = Object.entries(secrets);
  if (entries.length === 0) {
    return { text: (text) => text, cause: (cause) => cause };
  }
  function text(raw: string): string {
    return entries.reduce((scrubbed, [name, value]) => scrubbed.replaceAll(value, `[secret ${name}]`), raw);
  }
  function cause(raw: unknown, depth = 0): unknown {
    if (Array.isArray(raw)) {
      return raw.map((item: unknown) => cause(item, depth + 1));
    }
    if (!(raw instanceof Error)) {
      return text(String(raw));
    }
    const plain = new Error(text(raw.message), depth < 4 && raw.cause !== undefined ? { cause: cause(raw.cause, depth + 1) } : {});
    plain.name = raw.name;
    if (raw.stack !== undefined) {
      plain.stack = text(raw.stack);
    }
    return plain;
  }
  return { text, cause: (raw) => cause(raw) };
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
