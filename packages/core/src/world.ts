/**
 * The world: the port through which a running deck reaches outside itself.
 *
 * A deck changes the world only by performing an action's run, and hears
 * from it only by fetching a polled source or holding a feed's
 * connection. Those three are the whole of a {@link World}, so what a deck
 * does to reality is decided by the world it is mounted with, not by a mode
 * the runtime switches on:
 *
 * - {@link liveWorld} performs runs, fetches and connects for real, reading
 *   the secrets a group or source declares from a secret store.
 * - The test deck mounts a recording world (`@liquideck/testing`), which
 *   records each run and settles it when the test says, answers each fetch
 *   with the data the test last served, and delivers over each connection
 *   the events the test emits.
 *
 * The runtime owns everything else about a run: its clock, its `after`,
 * its abort when it is superseded, what it resolves to, and the expected
 * change laid over the data while it is open. The world only carries the
 * run to reality and reports how it went.
 */
import { MissingSecretError, type SecretStore } from "./secret-store.js";
import { createSource, type Source as LiveSource } from "./source-client.js";
import type { Run, RunContext } from "./actions.js";
import { sourceInternals } from "./source.js";
import type { Effects, Feed, Source } from "./types.js";

/**
 * One run of an action, as the deck hands it to the world to perform.
 *
 * @public
 */
export interface RunRequest {
  /** The action's name, its key in its group. */
  readonly action: string;
  /** The payload the press gave the action; `undefined` when none was given. */
  readonly payload: unknown;
  /** Whether the press gave the action a payload. */
  readonly hasPayload: boolean;
  /** The names of the secrets the action's group declares, which the run is given. */
  readonly secrets: readonly string[];
  /** The sources whose data the run expects to change, from the action's `expect`. */
  readonly expects: readonly Source<unknown>[];
  /** The action's run, to be called with the payload and the context plus the secrets. */
  readonly run: Run<unknown, string>;
  /** The run's context from the deck: its clock, its `after`, and the signal that aborts it. */
  readonly context: Omit<RunContext<string>, "secrets">;
}

/**
 * A feed's connection, as the deck holds it open.
 *
 * @public
 */
export interface Connection {
  /** Deliver one event; it is stamped on the deck clock when it arrives. */
  readonly emit: (event: unknown) => void;
  /** Aborted when the deck no longer wants the connection: it stopped, or the device was replugged. */
  readonly signal: AbortSignal;
}

/**
 * Where a deck's runs, fetches and connections go.
 *
 * Payloads and data are erased to `unknown` at this boundary: the world
 * carries them between the deck and reality without knowing their types,
 * and the deck checks what comes back against each source's shape.
 *
 * @public
 */
export interface World {
  /**
   * Perform a run. The deck ignores the outcome of a run it has already
   * superseded or stopped.
   *
   * @param request - The run: the action, its payload, the secrets its
   * group declares and the deck's context for it.
   * @returns What the action's run resolved to, which the deck performs
   * next. Rejects as the run rejected, or with a
   * {@link MissingSecretError} when a secret the group declares is not
   * stored.
   */
  perform(request: RunRequest): Promise<Effects | undefined>;
  /**
   * Fetch a polled source's data once.
   *
   * @param source - The polled source.
   * @returns The data, which the deck checks against the source's shape.
   * Rejects when the fetch fails, with a {@link MissingSecretError} when a
   * secret the source declares is not stored, which the deck reports on
   * the source's reading. Data outside the shape counts as a failed fetch
   * too; either way the deck keeps the last data, marked stale.
   */
  fetch(source: Source<unknown>): Promise<unknown>;
  /**
   * Hold a feed's connection open, delivering events through
   * `connection.emit`. The source counts as connected from this call until
   * the promise settles.
   *
   * @param source - The feed.
   * @param connection - Where events go, and the signal that ends the connection.
   * @returns A promise that resolves when the connection ends and rejects
   * when it fails, with a {@link MissingSecretError} when a secret the feed
   * declares is not stored, which the deck reports on the feed's reading;
   * either way the deck connects again later.
   */
  connect(source: Feed<unknown>, connection: Connection): Promise<void>;
}

/**
 * What a live world needs from outside the deck: the secret store its
 * sources, feeds and action groups read their declared secrets from.
 *
 * @public
 */
export interface LiveWorldOptions {
  /** Where the secrets of sources and action groups are read. Left out, a store that holds nothing, so anything that declares a secret fails. */
  readonly secrets?: SecretStore;
}

/** The store a world made without one reads: nothing is ever stored in it. */
const NO_SECRETS: SecretStore = {
  read: () => Promise.resolve(undefined),
  howToStore: () => "This deck was mounted with no secret store, so nothing can hand it one.",
};

/**
 * Read every secret a group or feed declares, or fail with a
 * {@link MissingSecretError} naming the first one that is not stored.
 */
async function secretsFor(store: SecretStore, names: readonly string[], who: string): Promise<Readonly<Record<string, string>>> {
  const secrets: Record<string, string> = {};
  for (const name of names) {
    const value = await store.read(name);
    if (value === undefined || value === "") {
      throw new MissingSecretError(who, { name, howToStore: store.howToStore(name) });
    }
    secrets[name] = value;
  }
  return secrets;
}

/**
 * The world as it is: runs are performed, polled sources are fetched and
 * feeds connected, each with the secrets it declares read from the
 * store.
 *
 * When a polled source's fetch fails, the world's `fetch` rejects and the
 * world logs nothing itself; the deck reports the failure once per reason,
 * and once more when the source recovers.
 *
 * @param options - The secret store.
 * @returns A world for `mountDeck`.
 *
 * @public
 */
export function liveWorld(options: LiveWorldOptions = {}): World {
  const store = options.secrets ?? NO_SECRETS;
  /** The live source that fetches each polled source, made at its first fetch. */
  const lives = new Map<Source<unknown>, LiveSource<unknown>>();

  return {
    async perform(request) {
      const secrets = await secretsFor(store, request.secrets, request.action);
      const next = await request.run(request.payload, { ...request.context, secrets });
      return next ?? undefined;
    },
    async fetch(source) {
      const internals = sourceInternals(source);
      if (internals.kind !== "polled") throw new TypeError(`${source.name} is a feed; only a polled source is fetched.`);
      let live = lives.get(source);
      if (live === undefined) {
        live = createSource(internals.definition, {
          secretStore: store,
          // A failed fetch reaches the deck as a rejection, and the deck logs it
          // once per reason, then once on recovery. The source's own default log
          // would write every one to the console.
          log: () => undefined,
        });
        lives.set(source, live);
      }
      const event = await live.refresh();
      if (event.type === "failure") {
        throw event.missingSecret === undefined ? new Error(event.message) : new MissingSecretError(source.name, event.missingSecret);
      }
      return event.data;
    },
    async connect(source, connection) {
      const internals = sourceInternals(source);
      if (internals.kind !== "feed") throw new TypeError(`${source.name} is a polled source; only a feed connects.`);
      const secrets = await secretsFor(store, internals.secrets, source.name);
      await internals.connect({ emit: connection.emit, signal: connection.signal, secrets });
    },
  };
}
