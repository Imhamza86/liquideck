/**
 * The world: the port through which a running deck reaches outside itself.
 *
 * A deck changes the world only by performing an action's run, and hears
 * from it only by fetching a polled source or holding an event source's
 * connection. Those three are the whole of a {@link World}, so what a deck
 * does to reality is decided by the world it is mounted with, not by a mode
 * the runtime switches on:
 *
 * - {@link liveWorld} performs runs, fetches and connects for real, reading
 *   the secrets a group or source declares from a secret store.
 * - The test deck mounts a recording world (`@liquideck/testing`), which
 *   records each run and settles it when the test says, and lets no fetch
 *   or connection answer: data reaches the deck only when the test hands
 *   it in.
 *
 * The runtime owns everything else about a run: its clock, its `after`,
 * its abort when it is superseded, what it resolves to, and the expected
 * change laid over the data while it is open. The world only carries the
 * run to reality and reports how it went.
 */
import { createSource, type SecretStore, type Source as SourceClient } from "./source-client.js";
import type { Run, RunContext } from "./actions.js";
import { sourceInternals } from "./source.js";
import type { Effects, EventSource, Source } from "./types.js";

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
 * An event source's connection, as the deck holds it open.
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
 * @public
 */
export interface World {
  /**
   * Perform a run. Resolves to what the action's run resolved to, which
   * the deck performs next; rejects as the run rejected, or when a secret
   * the group declares is not stored. The deck ignores the outcome of a run
   * it has already superseded or stopped.
   */
  perform(request: RunRequest): Promise<Effects | undefined>;
  /** Fetch a polled source's data once. Rejects when the fetch fails or the data is outside the source's shape. */
  fetch(source: Source<unknown>): Promise<unknown>;
  /**
   * Hold an event source's connection open, delivering events through
   * `connection.emit`. Resolves when the connection ends and rejects when
   * it fails; either way the deck connects again later. The source counts
   * as connected from this call until the promise settles.
   */
  connect(source: EventSource<unknown>, connection: Connection): Promise<void>;
}

/**
 * What a live world is given.
 *
 * @public
 */
export interface LiveWorldOptions {
  /** Where the secrets of sources and action groups are read. Defaults to a store that holds nothing. */
  readonly secrets?: SecretStore;
  /** Where a failed refresh is logged. Defaults to the console's error stream. */
  readonly log?: (line: string) => void;
}

/** The store a world made without one reads: nothing is ever stored in it. */
const NO_SECRETS: SecretStore = {
  read: () => Promise.resolve(undefined),
  howToStore: () => "This deck was mounted with no secret store, so nothing can hand it one.",
};

/**
 * Read every secret a group or source declares, or fail naming the first
 * one that is not stored.
 */
async function secretsFor(store: SecretStore, names: readonly string[], who: string): Promise<Readonly<Record<string, string>>> {
  const secrets: Record<string, string> = {};
  for (const name of names) {
    const value = await store.read(name);
    if (value === undefined || value === "") {
      throw new Error(`${who} needs the secret ${JSON.stringify(name)}, which is not stored. ${store.howToStore(name)}`);
    }
    secrets[name] = value;
  }
  return secrets;
}

/**
 * The world as it is: runs are performed, polled sources are fetched and
 * event sources connected, each with the secrets it declares read from the
 * store.
 *
 * @param options - The secret store and the log.
 * @returns A world for `mountDeck`.
 *
 * @public
 */
export function liveWorld(options: LiveWorldOptions = {}): World {
  const store = options.secrets ?? NO_SECRETS;
  const log = options.log ?? ((line: string) => { console.error(line); });
  /** The client that fetches each polled source, made at its first fetch. */
  const clients = new Map<Source<unknown>, SourceClient<unknown>>();

  return {
    async perform(request) {
      const secrets = await secretsFor(store, request.secrets, request.action);
      const next = await request.run(request.payload, { ...request.context, secrets });
      return next ?? undefined;
    },
    async fetch(source) {
      const internals = sourceInternals(source);
      if (internals.kind !== "polled") throw new TypeError(`${source.name} is an event source; only a polled source is fetched.`);
      let client = clients.get(source);
      if (client === undefined) {
        client = createSource(internals.definition, {
          secretStore: store,
          log: (entry) => {
            if (entry.event.type === "failure") log(`${entry.source}: ${entry.event.message}`);
          },
        });
        clients.set(source, client);
      }
      const event = await client.refresh();
      if (event.type === "failure") throw new Error(event.message);
      return event.data;
    },
    async connect(source, connection) {
      const internals = sourceInternals(source);
      if (internals.kind !== "event") throw new TypeError(`${source.name} is a polled source; only an event source connects.`);
      const secrets = await secretsFor(store, internals.secrets, source.name);
      await internals.connect({ emit: connection.emit, signal: connection.signal, secrets });
    },
  };
}
