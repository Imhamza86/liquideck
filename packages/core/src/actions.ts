/**
 * Actions: what a button or a flow fires, and how the runtime fires them.
 *
 * A button or a flow declares the actions it fires by name and payload
 * kind (`ActionShape`), or as carrying nothing (`"none"`), and fires them
 * through `act` (`Act`); whoever
 * mounts it binds a sink to each name (`ActionSinks`). The types here are
 * that contract's two sides, and the functions are where they meet at
 * mount: flattening a sink table to dotted names, checking that every
 * declared action has a sink and nothing else does, and building the `act`
 * a reducer is handed, which records each call while the reducer runs so
 * that the calls are performed only after it has returned. A button and a
 * flow therefore fire actions the same way, and a test runs either with a
 * recorder in the sinks' place.
 */

import type { DataOf, DataShape, ScalarKind } from "./schema.js";

/**
 * The actions a reducer fires, by name, each with the kind of payload it
 * carries: a scalar kind as a source's shape names one (`"number"`), a
 * record shape for a payload with several fields, or `"none"` for an action
 * that carries nothing.
 *
 * The names are the reducer's side of a contract: the layout binds a sink
 * to each, and the sink takes the payload the kind describes. A level that
 * declares `{ set: "number" }` fires `act.set(55)` and is bound at the
 * layout as `{ set: setVolume }`, where `setVolume` takes a number. A key
 * that declares `{ openForecast: "none" }` fires `act.openForecast()` and is
 * bound to a sink that takes nothing.
 *
 * `"none"` belongs to actions alone. A source's data and a button's
 * `accepts` are built from `ScalarKind`, which does not include it, so no
 * source can serve nothing and no key can ask for it.
 *
 * @public
 */
export type ActionShape = Readonly<Record<string, ScalarKind | DataShape | "none">>;

/**
 * The TypeScript type of an action's payload, from the kind the reducer
 * declared. An action declared `"none"` carries no payload, so it has no
 * payload type: `never`.
 *
 * @typeParam Kind - A scalar kind, a record shape or `"none"`.
 *
 * @public
 */
export type PayloadOf<Kind> = Kind extends "integer" | "number"
  ? number
  : Kind extends "string"
    ? string
    : Kind extends "boolean"
      ? boolean
      : Kind extends DataShape
        ? DataOf<Kind>
        : never;

/**
 * The sinks for a set of actions: one function per action name, taking the
 * payload the action declared, or no argument for an action declared
 * `"none"`.
 *
 * This is both what `onEvent` fires through (`act`) and what the layout
 * binds to the names. Each sink is written as a method so that it is
 * compared bivariantly: a reducer typed for its own actions then stands
 * where a layout holds reducers with the action types erased, as a button
 * typed for its own state stands in a `KeyPlacement`. The layout's check
 * still rejects a sink whose payload type is unrelated to the action's.
 *
 * @typeParam Actions - The actions, as the reducer declared them.
 *
 * @public
 */
export type Act<Actions extends ActionShape> = [Actions] extends [never]
  ? NoEntries
  : {
      readonly [Name in keyof Actions]: Actions[Name] extends "none" ? { sink(): void }["sink"] : { sink(payload: PayloadOf<Actions[Name]>): void }["sink"];
    };

/**
 * A record with nothing in it: the `act` of a reducer that declares no
 * actions, or the children's states of a flow that composes no children.
 * Written as an index signature of `never` rather than as `{}`, so that
 * firing an undeclared action or reading a missing child is a type error.
 *
 * @public
 */
export type NoEntries = Readonly<Record<string, never>>;

/**
 * A sink bound to one action: it takes the action's payload, or nothing for
 * an action declared `"none"`. The parameter is `never` so that a sink of
 * any payload type, or of none, can stand here once the layout's types have
 * checked it against the action's kind.
 *
 * @public
 */
export type ActionSink = (payload: never) => void;

/**
 * The sinks bound to a flow's actions, by name, as a layout or a surface
 * holds them with the types erased: the flow's own actions at the top
 * level, and a child's under the child's name.
 *
 * @public
 */
export interface ActionSinks {
  /** The sink for an action, or the sinks for a child's actions. */
  readonly [name: string]: ActionSink | ActionSinks;
}

/**
 * Every sink a bound table holds, as dotted names, and the function under
 * each: a sink at the top level by its name, a sink under a child's name as
 * `child.action`.
 *
 * @param sinks - The table as the layout or a surface holds it.
 * @returns The sinks by dotted name.
 */
export function boundSinks(sinks: ActionSinks): Map<string, ActionSink> {
  const found = new Map<string, ActionSink>();
  function walk(table: ActionSinks, prefix: string): void {
    for (const [name, sink] of Object.entries(table)) {
      if (typeof sink === "function") {
        found.set(`${prefix}${name}`, sink);
      } else {
        walk(sink, `${prefix}${name}.`);
      }
    }
  }
  walk(sinks, "");
  return found;
}

/**
 * Check a bound table against the actions a definition declares: every
 * declared action has a sink, and no sink is bound to an action nothing
 * declares.
 *
 * The layout's types check the same thing where the layout is written;
 * this is where the erasure is checked again, at mount.
 *
 * @param what - What is being mounted, as an error names it: "The button" or "The flow".
 * @param declared - The declared actions, as dotted names.
 * @param bound - The sinks, as dotted names.
 * @throws RangeError naming the first action without a sink, or the first
 * sink without an action.
 */
export function checkSinks(what: string, declared: readonly string[], bound: ReadonlyMap<string, ActionSink>): void {
  for (const name of declared) {
    if (!bound.has(name)) {
      throw new RangeError(`${what} fires the action ${JSON.stringify(name)}, but no sink is bound to it.`);
    }
  }
  for (const name of bound.keys()) {
    if (!declared.includes(name)) {
      throw new RangeError(`A sink is bound to ${JSON.stringify(name)}, but ${what.toLowerCase()} declares no such action.`);
    }
  }
}

/**
 * An `act` over a table of sinks, recording rather than performing: each
 * call is pushed onto `recorded` as a function that performs it, so nothing
 * reaches a sink until the reduce that fired it is over. The sink is called
 * with exactly the arguments `act` was, so an action that carries nothing
 * reaches its sink with no argument.
 *
 * @param what - What is firing, as an error names it: "The button" or "The flow".
 * @param bound - The sinks, as dotted names.
 * @param prefix - The dotted prefix of the names this `act` fires: empty for
 * a button's or a flow's own actions, `child.` for a child's.
 * @param recorded - Where the calls are recorded, in the order fired.
 * @returns The `act` to hand the reducer.
 */
export function recordingAct(what: string, bound: ReadonlyMap<string, ActionSink>, prefix: string, recorded: (() => void)[]): Act<ActionShape> {
  return new Proxy<Record<string, ActionSink>>({}, {
    get: (_target, name) => (...payload: [] | [never]) => {
      const sink = bound.get(`${prefix}${String(name)}`);
      if (sink === undefined) {
        throw new RangeError(`${what} fired ${JSON.stringify(`${prefix}${String(name)}`)}, an action it does not declare.`);
      }
      recorded.push(() => {
        Reflect.apply(sink, undefined, payload);
      });
    },
  });
}
