/**
 * Stand-ins: what a test mounts a layout with, so that it never reaches the
 * user's real apps by accident.
 *
 * A layout names its sources and binds its sinks, and both reach outside
 * the project: a fetch reads an app, a sink opens one. A test that mounts
 * the layout wants the deck's behaviour and none of that. So every source
 * the layout names stands in as a quiet `mockSource` of its definition,
 * serving data generated from the definition's schema, and every sink the
 * layout binds stands in as a recorder that does nothing else. A test hands
 * in its own stand-ins where it needs to know or control what one does (a
 * mock it changes partway through), and asks for a layout's own source or
 * sink by naming it in `real`, which is the only way a test reaches one. A
 * test that only needs to choose what a source serves pairs the source with
 * its data in `data`, using `serving`, and a test that needs a source or a sink to
 * fail names it in `failing`. Every action a placement fires is recorded,
 * whichever sink it reached, and every failure the deck reports is
 * recorded by the placement that fired it, so a test reads both without
 * wiring a log of its own.
 *
 * Secrets follow the same rule. Only a real source reads one, and it reads
 * the values the test supplies, or a stand-in value for any it does not.
 * This package never imports the user's secret store, so a test reads it
 * only by handing that store in as `secretStore`.
 *
 * The headless deck mounts every layout this way. The simulator is runtime
 * and never depends on this package, and it mounts nothing it is not given;
 * a test hands it the stand-ins made here.
 */

import { createSource, schemaViolations } from "@liquideck/core";
import type {
  ActionShape,
  ActionSink,
  ActionSinks,
  ActionStandIn,
  ButtonDefinition,
  Children,
  DeckLayout,
  FlowDefinition,
  KeySlot,
  Placement,
  SecretStore,
  SinkLog,
  Source,
  SourceDefinition,
} from "@liquideck/core";

import { mockSource } from "./mock-source.js";
import type { MockSource } from "./mock-source.js";

/**
 * One action a key or a flow fired, as a test reads it back:
 * `{ action: "open", payload: "past due" }`, or `{ action: "openForecast" }`
 * for an action that carries nothing, so a test asserts that it fired
 * without writing a value nobody sent.
 *
 * @public
 */
export interface FiredAction {
  /**
   * The action's name: the flow's own by name, a child's as
   * `child.action`, so `volume.set` is the `set` of the child `volume`.
   */
  readonly action: string;
  /** What the action carried; absent for an action declared `"none"`. */
  readonly payload?: unknown;
}

/**
 * One sink failure the deck reported: the action fired and its sink failed.
 * A test reads it back by the place that fired the action: `{ action: "open", message: "not installed" }`.
 *
 * @public
 */
export interface FailedAction {
  /**
   * The action whose sink failed: the flow's own by name, a child's as
   * `child.action`.
   */
  readonly action: string;
  /**
   * Why the sink failed: the message of the `Error` it threw or rejected
   * with, or that value as a string when it is not an `Error`.
   */
  readonly message: string;
}

/**
 * What a test supplies when it mounts a layout. Everything is optional: a
 * test that supplies nothing gets a quiet mock for every source and a
 * recorder for every sink, and nothing real runs.
 *
 * @public
 */
export interface StandInsOptions {
  /**
   * Live sources standing in for source definitions the layout names,
   * matched by name, for a test that controls what a source serves as it
   * goes: a {@link mockSource} it hands new data with
   * {@link MockSource.serve} or tells to {@link MockSource.fail} partway
   * through. A test that only chooses the data gives it in
   * {@link StandInsOptions.data}. A definition nothing here stands in for,
   * and that {@link StandInsOptions.real} does not name, is a quiet
   * {@link mockSource} of the definition.
   */
  readonly sources?: readonly Source<unknown>[];
  /**
   * Sinks standing in for those the layout binds to a button or a flow, by
   * the button's slot or the flow's dial or home key, for a test that wants
   * to see a call in its own terms. A placement nothing here names fires
   * recorders that do nothing else, apart from sinks `real` names. Every
   * action is recorded either way.
   */
  readonly actions?: readonly ActionStandIn[];
  /**
   * Values for the secrets the layout's sources declare, by name, handed to
   * the sources `real` names: `secrets: { mactsApiKey: "test-key" }`. A
   * secret a real source declares that nothing here supplies is handed the
   * stand-in value `stand-in <name>`, such as `"stand-in mactsApiKey"`,
   * unless `secretStore` gives a store to read it from. A source that is
   * not real reads no secret. Each name must be one a source the layout
   * names declares; `createStandIns` throws a `RangeError` otherwise.
   */
  readonly secrets?: Readonly<Record<string, string>>;
  /**
   * Where the sources `real` names read the secrets `secrets` does not
   * supply: `secretStore: userSecrets` reads the user's own store. This is
   * the only way a test reads a store, so the request is visible in the
   * test. Defaults to none, so a real source is handed stand-in values.
   */
  readonly secretStore?: SecretStore;
  /**
   * The layout's own sources and sinks to run for real, each named by the
   * definition or the function the layout itself names:
   * `real: [openOmniFocus]` runs that sink wherever the layout binds it, and
   * `real: [taskCounts]` mounts the real client of that source. This is
   * the only way a test reaches a real one, so the request is
   * visible in the test. Defaults to none.
   */
  readonly real?: readonly (SourceDefinition<unknown> | ActionSink)[];
  /**
   * The data sources serve, one entry per source, each made with
   * {@link serving}:
   * `data: [serving(omnifocus, { pastDue: 3, dueToday: 5, dueSoon: 7 })]`.
   * The source stands in as a quiet {@link mockSource} serving that data at
   * every refresh, for a test that must know what its keys will show, until
   * the test changes it through {@link HeadlessDeck.source}.
   *
   * {@link serving} pairs the data with the source's own definition, so the
   * compiler checks it against the source's shape: a misspelt, missing or
   * wrongly kinded field is a compile error in the test. When the stand-ins
   * are made, the data is checked against the source's schema as well,
   * which catches what the type cannot, such as `1.5` for an integer.
   *
   * Each entry's source must be one the layout names, matched by its name as
   * every option that names a source matches it, given once, and not one
   * {@link StandInsOptions.sources} supplies, {@link StandInsOptions.real}
   * names or {@link StandInsOptions.failing} names. Mounting the layout, or
   * {@link createStandIns}, throws a `RangeError` naming the source when an
   * entry breaks that rule, and naming where the data departs from the
   * source's schema when it does. Defaults to none: a source nothing here
   * serves, that {@link StandInsOptions.sources} does not supply and that
   * {@link StandInsOptions.real} and {@link StandInsOptions.failing} do not
   * name, stands in as a mock serving generated data.
   */
  readonly data?: readonly Serving<unknown>[];
  /**
   * The layout's own sources and sinks whose stand-ins fail, each named by
   * the definition or the function the layout itself names:
   * `failing: [omnifocus, openOmniFocus]`.
   *
   * A source named here stands in as a mock that fails from its first
   * refresh on, as a client whose app is not running would, so its keys
   * receive no data and show what they show before any. On a headless deck
   * the failure lasts until the test hands the mock data with
   * {@link MockSource.serve}, through {@link HeadlessDeck.source}. Through
   * {@link createStandIns} it never ends, since {@link StandIns.sources}
   * hands the mock back only as a source, with no `serve` to call. Its failure message names the source.
   *
   * A sink named here, wherever the layout binds it and no stand-in
   * supplied in {@link StandInsOptions.actions} replaces the placement's
   * sinks, records the action as fired and then rejects with an error
   * naming the action, which the deck reports.
   *
   * Each source must be one the layout names, matched by its name, and not
   * one {@link StandInsOptions.sources} supplies, {@link StandInsOptions.real}
   * names or {@link StandInsOptions.data} serves. Each sink must be one the
   * layout binds and not one {@link StandInsOptions.real} names. Mounting
   * the layout, or {@link createStandIns}, throws a `RangeError` naming the
   * source or the sink when one breaks that rule. Defaults to none, so no
   * stand-in fails unless the test makes it.
   */
  readonly failing?: readonly (SourceDefinition<unknown> | ActionSink)[];
}

/**
 * A source paired with the data it serves in a test, one entry of
 * {@link StandInsOptions.data}. Made with {@link serving}, which checks the
 * data's type against the source's. An entry written inline as an object is
 * typed by the option as `Serving<unknown>`, so its data is checked only
 * against the source's schema, when the stand-ins are made.
 *
 * @typeParam Data - The source's data type, as its shape describes it.
 *
 * @public
 */
export interface Serving<Data> {
  /** The source that serves the data: one the layout names, matched by its name. */
  readonly source: SourceDefinition<Data>;
  /**
   * What the source serves at every refresh from mounting, until a test
   * hands its mock other data with {@link MockSource.serve} or makes it
   * {@link MockSource.fail}. Checked against the source's schema when the
   * stand-ins are made.
   */
  readonly data: Data;
}

/**
 * Pair a source with the data it serves in a test, for
 * {@link StandInsOptions.data}. The data is typed by the source's shape, so
 * a misspelt or missing field is a compile error where the test writes it.
 *
 * @example
 * ```ts
 * const deck = await startHeadlessDeck(layout, { data: [serving(omnifocus, { pastDue: 3, dueToday: 5, dueSoon: 7 })] });
 * ```
 *
 * @param source - The source definition, one the layout names.
 * @param data - What it serves from mounting, typed by its shape; see
 * {@link Serving.data}.
 * @returns The source and its data, as one entry of
 * {@link StandInsOptions.data}.
 *
 * @public
 */
export function serving<Data>(source: SourceDefinition<Data>, data: NoInfer<Data>): Serving<Data> {
  return { source, data };
}

/**
 * Everything a layout is mounted with in a test: a live source for every
 * source definition it names and the sinks for every placement, keys and
 * flows on dials or keys alike, with what each placement fired.
 *
 * @public
 */
export interface StandIns {
  /**
   * One live source for every source definition the layout names: the one
   * the test supplied, the real client where the test asked for it, or a
   * quiet mock.
   */
  readonly sources: readonly Source<unknown>[];
  /**
   * Sinks for every placement, keys and flows: recorders over the sinks
   * the test supplied for it, or over the layout's own where the test asked
   * for them, or recorders alone.
   */
  readonly actions: readonly ActionStandIn[];
  /**
   * Every action a key or a flow has fired, oldest first, the place named
   * as the headless deck names it: by its button or flow, or by its slot,
   * home key or dial where the layout places that definition more than once.
   *
   * @param at - A button the layout places once, a flow it places once, a
   * slot a button sits on or a flow has its home on, or a dial a flow sits on.
   * @returns The placement's record, live: it grows as the placement fires,
   * so a test may hold it before a gesture and read it after. Empty for a
   * placement that declares no actions.
   * @throws RangeError when nothing sits at the slot or dial, the layout
   * places the definition nowhere, or places it more than once.
   */
  fired(
    at: KeySlot | number | ButtonDefinition<unknown, unknown, ActionShape> | FlowDefinition<unknown, unknown, ActionShape, Children>,
  ): readonly FiredAction[];
  /**
   * Where the surface reports a sink's failure: it records the failure by
   * the placement that fired the action, for {@link StandIns.failed}. The
   * simulator takes it as its `sinkLog`, so spreading the stand-ins in
   * wires it.
   */
  readonly sinkLog: SinkLog;
  /**
   * Every sink failure the deck has reported for a key or a flow, oldest
   * first, the place named as for {@link StandIns.fired}. A sink's failure
   * is reported once its promise rejects, so read it after awaiting
   * {@link StandIns.settled}.
   *
   * @param at - As for {@link StandIns.fired}.
   * @returns The placement's failures, live. Empty while every sink it
   * fired has succeeded.
   * @throws RangeError as {@link StandIns.fired} does.
   */
  failed(
    at: KeySlot | number | ButtonDefinition<unknown, unknown, ActionShape> | FlowDefinition<unknown, unknown, ActionShape, Children>,
  ): readonly FailedAction[];
  /**
   * Wait for every sink fired so far to finish, and for each failure among
   * them to be reported. It does not wait for source refreshes;
   * `Simulator.settled` does.
   *
   * @returns Resolves once they have; at once when none is in flight.
   */
  settled(): Promise<void>;
}

/**
 * The store a test's real sources read: the values the test supplied, then
 * the store it handed in, or else a stand-in value, which says what
 * it is so a test that sees it knows where it came from.
 */
function secretsFor(supplied: Readonly<Record<string, string>>, store: SecretStore | undefined): SecretStore {
  return {
    read: (name) => {
      const value = supplied[name];
      if (value !== undefined) {
        return Promise.resolve(value);
      }
      return store === undefined ? Promise.resolve(`stand-in ${name}`) : store.read(name);
    },
    howToStore: (name) => store?.howToStore(name) ?? `Supply it in the test's secrets: { ${name}: "…" }.`,
  };
}

/** The map key for a slot, so slots compare by position rather than identity. */
function slotKey(slot: KeySlot): string {
  return `${String(slot.row)},${String(slot.column)}`;
}

/**
 * Every action a flow definition declares, as dotted names: the flow's own
 * actions by name, a child's as `child.action`.
 */
function declaredActions(definition: FlowDefinition<unknown, unknown, ActionShape, Children>): string[] {
  const names = Object.keys(definition.actions ?? {});
  for (const [child, reducer] of Object.entries(definition.children ?? {})) {
    names.push(...Object.keys(reducer.actions ?? {}).map((name) => `${child}.${name}`));
  }
  return names;
}

/** Every action a placement declares, as dotted names. */
function declaredBy(placement: Placement): string[] {
  return "slot" in placement ? Object.keys(placement.button.actions ?? {}) : declaredActions(placement.flow);
}

/** Every sink in a table, nested ones included. */
function sinksIn(sinks: ActionSinks): ActionSink[] {
  return Object.values(sinks).flatMap((entry) => (typeof entry === "function" ? [entry] : sinksIn(entry)));
}

/** The sink bound at a dotted name in a sink table, or `undefined`. */
function sinkAt(sinks: ActionSinks, name: string): ActionSink | undefined {
  const [head, ...rest] = name.split(".");
  const entry = head === undefined ? undefined : sinks[head];
  if (entry === undefined) {
    return undefined;
  }
  if (typeof entry === "function") {
    return rest.length === 0 ? entry : undefined;
  }
  return rest.length === 0 ? undefined : sinkAt(entry, rest.join("."));
}

/** Put a sink at a dotted name in a mutable sink table. */
function setSink(sinks: Record<string, ActionSink | Record<string, ActionSink>>, name: string, sink: ActionSink): void {
  const [head, child] = name.split(".");
  if (head === undefined) {
    return;
  }
  if (child === undefined) {
    sinks[head] = sink;
    return;
  }
  const table = sinks[head];
  const nested: Record<string, ActionSink> = typeof table === "object" ? table : {};
  nested[child] = sink;
  sinks[head] = nested;
}

/**
 * Sinks for every declared action, by dotted name, that record each call
 * and then pass it on, with the same arguments, to the sink `through`
 * gives for the name, if any, returning what that sink returned. A call
 * with no argument is an action that carries nothing, recorded with no
 * payload. Every promise a sink returns is handed to `pending`.
 */
function recordingSinks(
  declared: readonly string[],
  through: (name: string) => ActionSink | undefined,
  fired: FiredAction[],
  pending: (result: PromiseLike<unknown>) => void,
): ActionSinks {
  const sinks: Record<string, ActionSink | Record<string, ActionSink>> = {};
  for (const name of declared) {
    const sink = through(name);
    setSink(sinks, name, (...payload: [] | [never]): unknown => {
      fired.push(payload.length === 0 ? { action: name } : { action: name, payload: payload[0] });
      if (sink === undefined) {
        return undefined;
      }
      const result: unknown = Reflect.apply(sink, undefined, payload);
      if (isThenable(result)) {
        pending(result);
      }
      return result;
    });
  }
  return sinks;
}

/** Whether a sink's result is a promise, or anything else with a `then` to wait on. */
function isThenable(value: unknown): value is PromiseLike<unknown> {
  return (typeof value === "object" || typeof value === "function") && value !== null && typeof (value as { then?: unknown }).then === "function";
}

/** The stand-in for a sink named in `failing`: it rejects with an error naming the action. */
function failingSink(action: string): ActionSink {
  return () => Promise.reject(new Error(`The stand-in for ${JSON.stringify(action)} failed, as the test asked.`));
}

/** How a stand-in names its placement: by slot, by dial or by home key. */
function addressOf(placement: Placement): string {
  if ("slot" in placement) {
    return `slot ${slotKey(placement.slot)}`;
  }
  return "dial" in placement ? `dial ${String(placement.dial)}` : `home ${slotKey(placement.home)}`;
}

/** The address a supplied stand-in names, in the same form as {@link addressOf}. */
function addressNamed(standIn: ActionStandIn): string {
  if ("slot" in standIn) {
    return `slot ${slotKey(standIn.slot)}`;
  }
  return "dial" in standIn ? `dial ${String(standIn.dial)}` : `home ${slotKey(standIn.home)}`;
}

/** A supplied stand-in's placement, as an error names it. */
function describe(standIn: ActionStandIn): string {
  if ("slot" in standIn) {
    return `the button at ${slotKey(standIn.slot)}`;
  }
  return "dial" in standIn ? `dial ${String(standIn.dial)}` : `a flow with home key ${slotKey(standIn.home)}`;
}

/** The stand-in for one placement, named the way the placement is placed. */
function standInFor(placement: Placement, actions: ActionSinks): ActionStandIn {
  if ("slot" in placement) {
    return { slot: placement.slot, actions };
  }
  return "dial" in placement ? { dial: placement.dial, actions } : { home: placement.home, actions };
}

/**
 * The stand-ins for a layout, with what each placement fired kept by the
 * placement itself, for a surface that reads it by placement, and the mocks
 * made for the sources nothing was supplied for, by the source's name, for
 * a surface that hands a test the mock it made.
 *
 * @throws RangeError when a supplied source names no source the layout
 * feeds from, sinks are supplied for a slot, dial or home nothing sits on,
 * `real` names a source the layout does not name or one a supplied source
 * already stands in for, `real` or `failing` names a sink the layout binds
 * nowhere, `failing` names a sink `real` names too, `data` or `failing`
 * names a source the layout does not or one already supplied, real, served
 * or failing, `data` names a source twice or gives one data its schema
 * refuses, or a secret is
 * supplied that no source the layout names declares.
 */
export function standInsByPlacement(
  layout: DeckLayout,
  options: StandInsOptions = {},
): {
  readonly sources: readonly Source<unknown>[];
  readonly actions: readonly ActionStandIn[];
  readonly fired: ReadonlyMap<Placement, readonly FiredAction[]>;
  readonly failed: ReadonlyMap<Placement, readonly FailedAction[]>;
  readonly sinkLog: SinkLog;
  readonly settled: () => Promise<void>;
  readonly mocks: ReadonlyMap<string, MockSource<unknown>>;
} {
  const placements: readonly Placement[] = [...layout.keys, ...(layout.flows ?? [])];

  const named = new Map<string, SourceDefinition<unknown>>();
  for (const placement of placements) {
    if (placement.source !== undefined) {
      named.set(placement.source.name, placement.source);
    }
  }
  const names = [...named.keys()].map((name) => JSON.stringify(name)).join(", ");
  const supplied = new Map<string, Source<unknown>>();
  for (const source of options.sources ?? []) {
    if (!named.has(source.name)) {
      throw new RangeError(
        `A source named ${JSON.stringify(source.name)} was supplied, but the layout feeds nothing from a source of that name${named.size === 0 ? "" : ` (it names ${names})`}.`,
      );
    }
    supplied.set(source.name, source);
  }

  const bound = new Set(placements.flatMap((placement) => sinksIn(placement.actions ?? {})));
  const realSources = new Set<string>();
  const realSinks = new Set<ActionSink>();
  for (const part of options.real ?? []) {
    if (typeof part === "function") {
      if (!bound.has(part)) {
        throw new RangeError(`A real sink${part.name === "" ? "" : ` ${JSON.stringify(part.name)}`} was asked for, but the layout binds it nowhere.`);
      }
      realSinks.add(part);
    } else if (!named.has(part.name)) {
      throw new RangeError(
        `The real source ${JSON.stringify(part.name)} was asked for, but the layout feeds nothing from it${named.size === 0 ? "" : ` (it names ${names})`}.`,
      );
    } else if (supplied.has(part.name)) {
      throw new RangeError(`The source ${JSON.stringify(part.name)} was both supplied and asked for as real; it can only be one.`);
    } else {
      realSources.add(part.name);
    }
  }
  const servedData = new Map<string, unknown>();
  for (const { source, data } of options.data ?? []) {
    const name = source.name;
    const definition = named.get(name);
    if (definition === undefined) {
      throw new RangeError(
        `Data was given for a source named ${JSON.stringify(name)}, but the layout feeds nothing from a source of that name${named.size === 0 ? "" : ` (it names ${names})`}.`,
      );
    }
    if (servedData.has(name)) {
      throw new RangeError(`Data was given twice for the source ${JSON.stringify(name)}; give it once.`);
    }
    if (supplied.has(name) || realSources.has(name)) {
      throw new RangeError(
        `Data was given for the source ${JSON.stringify(name)}, but it was also ${supplied.has(name) ? "supplied" : "asked for as real"}; it can only be one.`,
      );
    }
    const violations = schemaViolations(definition.schema, data);
    if (violations.length > 0) {
      throw new RangeError(`The data given for the source ${JSON.stringify(name)} is not what its client could serve: ${violations.join("; ")}.`);
    }
    servedData.set(name, data);
  }

  const failingSources = new Set<string>();
  const failingSinks = new Set<ActionSink>();
  for (const part of options.failing ?? []) {
    if (typeof part !== "function") {
      const name = JSON.stringify(part.name);
      if (!named.has(part.name)) {
        throw new RangeError(`A failing source ${name} was asked for, but the layout feeds nothing from it${named.size === 0 ? "" : ` (it names ${names})`}.`);
      }
      if (supplied.has(part.name) || realSources.has(part.name) || servedData.has(part.name)) {
        const also = supplied.has(part.name) ? "supplied" : realSources.has(part.name) ? "asked for as real" : "given data";
        throw new RangeError(`The source ${name} was asked for as failing, but it was also ${also}; it can only be one.`);
      }
      failingSources.add(part.name);
      continue;
    }
    const called = part.name === "" ? "" : ` ${JSON.stringify(part.name)}`;
    if (!bound.has(part)) {
      throw new RangeError(`A failing sink${called} was asked for, but the layout binds it nowhere.`);
    }
    if (realSinks.has(part)) {
      throw new RangeError(`The sink${called} was asked for as both real and failing; it can only be one.`);
    }
    failingSinks.add(part);
  }

  const declared = new Set([...named.values()].flatMap((definition) => definition.secrets));
  for (const name of Object.keys(options.secrets ?? {})) {
    if (!declared.has(name)) {
      throw new RangeError(`A secret named ${JSON.stringify(name)} was supplied, but no source the layout names declares it.`);
    }
  }
  const secretStore = secretsFor(options.secrets ?? {}, options.secretStore);

  const mocks = new Map<string, MockSource<unknown>>();
  const sources = [...named.values()].map((definition) => supplied.get(definition.name) ?? standInSource(definition));
  /** The source standing in for a definition nothing was supplied for: the real client, or a mock serving, failing or generating. */
  function standInSource(definition: SourceDefinition<unknown>): Source<unknown> {
    if (realSources.has(definition.name)) {
      return createSource(definition, { secretStore });
    }
    const mock = servedData.has(definition.name) ? mockSource(definition, { data: servedData.get(definition.name) }) : mockSource(definition);
    if (failingSources.has(definition.name)) {
      mock.fail(`The stand-in for ${JSON.stringify(definition.name)} failed, as the test asked.`);
    }
    mocks.set(definition.name, mock);
    return mock;
  }

  const taken = new Set(placements.map(addressOf));
  for (const standIn of options.actions ?? []) {
    if (!taken.has(addressNamed(standIn))) {
      throw new RangeError(`Sinks were supplied for ${describe(standIn)}, but nothing the layout places sits there.`);
    }
  }
  const replaced = new Map((options.actions ?? []).map((standIn) => [addressNamed(standIn), standIn.actions]));
  const fired = new Map<Placement, FiredAction[]>();
  const failed = new Map<Placement, FailedAction[]>();
  const inFlight = new Set<PromiseLike<unknown>>();
  function pending(result: PromiseLike<unknown>): void {
    inFlight.add(result);
    const done = (): void => {
      inFlight.delete(result);
    };
    void result.then(done, done);
  }
  const actions = placements.map((placement) => {
    const record: FiredAction[] = [];
    fired.set(placement, record);
    failed.set(placement, []);
    const supplied = replaced.get(addressOf(placement));
    const own = placement.actions ?? {};
    const through = (name: string): ActionSink | undefined => {
      if (supplied !== undefined) {
        return sinkAt(supplied, name);
      }
      const sink = sinkAt(own, name);
      if (sink !== undefined && failingSinks.has(sink)) {
        return failingSink(name);
      }
      return sink !== undefined && realSinks.has(sink) ? sink : undefined;
    };
    return standInFor(placement, recordingSinks(declaredBy(placement), through, record, pending));
  });
  const sinkLog: SinkLog = (failure) => {
    failed.get(failure.placement)?.push({ action: failure.action, message: failure.message });
  };
  async function settled(): Promise<void> {
    while (inFlight.size > 0) {
      await Promise.allSettled([...inFlight]);
    }
  }
  return { sources, actions, fired, failed, sinkLog, settled, mocks };
}

/**
 * Make the stand-ins a test mounts a layout with: a quiet mock for every
 * source the layout names and a recorder for every sink it binds, apart
 * from those the test supplies or asks for by name in `real`.
 *
 * The headless deck mounts its layout with these already. Hand them to the
 * simulator, which mounts nothing it is not given, to run a layout there
 * with nothing real.
 *
 * @example
 * ```ts
 * const standIns = createStandIns(layout);
 * const simulator = createSimulator({ layout, now: () => clock.now, ...standIns });
 * // a hold on the past-due ring, then:
 * expect(standIns.fired(pastDue)).toEqual([{ action: "open", payload: "past due" }]);
 * ```
 *
 * @param layout - The layout the test mounts.
 * @param options - The data each source serves, the stand-ins and secrets
 * the test supplies, the sources and sinks that fail, and the layout's own
 * sources and sinks it asks to run for real; none by default, so every
 * source is a quiet mock serving generated data and every sink a recorder.
 * @returns A live source for every source the layout names and sinks for
 * every placement, keys and flows alike, with what each placement fired.
 * @throws RangeError when
 * {@link StandInsOptions.sources} supplies a source whose name the layout
 * never feeds anything from, {@link StandInsOptions.real},
 * {@link StandInsOptions.failing} or {@link StandInsOptions.data} names a
 * source the layout does not name or a source another of them already
 * names, {@link StandInsOptions.real} or {@link StandInsOptions.failing}
 * names a sink the layout binds nowhere, the two both name one sink,
 * {@link StandInsOptions.data} names a source twice or gives one data its
 * schema refuses, {@link StandInsOptions.secrets} supplies a secret that no
 * source the layout names declares, or {@link StandInsOptions.actions}
 * supplies sinks for a slot, dial or home nothing sits on.
 *
 * @public
 */
export function createStandIns(layout: DeckLayout, options: StandInsOptions = {}): StandIns {
  const { sources, actions, fired, failed, sinkLog, settled } = standInsByPlacement(layout, options);
  const placements = [...fired.keys()];
  function recordAt<Entry>(records: ReadonlyMap<Placement, readonly Entry[]>, at: Parameters<StandIns["fired"]>[0]): readonly Entry[] {
    const record = records.get(placementAt(placements, at));
    if (record === undefined) {
      throw new RangeError("Every placement has a record; this one was mounted without one.");
    }
    return record;
  }
  return {
    sources,
    actions,
    fired: (at) => recordAt(fired, at),
    sinkLog,
    failed: (at) => recordAt(failed, at),
    settled,
  };
}

/**
 * The one placement a test names: the button or flow placed once, or what
 * sits at a slot, home key or dial.
 */
function placementAt(
  placements: readonly Placement[],
  at: KeySlot | number | ButtonDefinition<unknown, unknown, ActionShape> | FlowDefinition<unknown, unknown, ActionShape, Children>,
): Placement {
  if (typeof at === "number") {
    const onDial = placements.find((placement) => "dial" in placement && placement.dial === at);
    if (onDial === undefined) {
      throw new RangeError(`No flow sits on dial ${String(at)}.`);
    }
    return onDial;
  }
  if ("row" in at) {
    const there = slotKey(at);
    const onSlot = placements.find(
      (placement) => ("slot" in placement && slotKey(placement.slot) === there) || ("home" in placement && slotKey(placement.home) === there),
    );
    if (onSlot === undefined) {
      throw new RangeError(`No button sits on slot ${there} and no flow has its home there.`);
    }
    return onSlot;
  }
  const placed = placements.filter((placement) => ("button" in placement ? placement.button : placement.flow) === at);
  const [first, ...rest] = placed;
  if (first === undefined) {
    throw new RangeError("The layout places that button or flow nowhere.");
  }
  if (rest.length > 0) {
    throw new RangeError(
      `The layout places that definition at ${String(placed.length)} places (${placed.map(addressOf).join(" and ")}); name the one you mean by where it sits.`,
    );
  }
  return first;
}
