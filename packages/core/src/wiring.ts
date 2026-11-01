/**
 * Wiring: how a surface runs a layout's placements against live sources.
 *
 * A layout names source definitions; a surface needs live sources. This
 * module is the one step between them, shared by every surface that mounts
 * a layout (the headless deck, the simulator and the real deck): for each
 * definition the layout's placements name, the live source is the stand-in
 * the surface was given under that definition's name, or else the definition
 * itself mounted as the real client. A test hands in a mock, the deck hands
 * in nothing, and the layout is the same object in both cases. Nothing here
 * delivers an event or refreshes anything: the surface subscribes each
 * placement's button to its source, because only the surface knows how to
 * show what the button emits, and hands the sources to a `createSourcePoller`
 * it ticks on its clock.
 *
 * Flows are wired the same way from the other side: a layout binds sinks to
 * each flow's actions, and a surface may hand in stand-ins for a dial's
 * sinks (a recorder in a test) that take the place of the layout's. Nothing
 * here mounts a flow: the surface does, with `createFlow`, because only the
 * surface knows where the flow's strip slice is shown.
 */

import { deviceFacts } from "./device.js";
import type { ActionSinks } from "./flow.js";
import type { DeckLayout, FlowPlacement, KeyPlacement } from "./layout.js";
import { createSource } from "./source.js";
import type { Source, SourceOptions } from "./source.js";

/**
 * Bind a layout's placements to live sources.
 *
 * One live source per distinct source definition, found by the definition's
 * name: a supplied source with that name stands in for the definition, and a
 * definition no supplied source names is mounted as the real client. Two
 * placements that name the same definition share one live source.
 *
 * @param layout - The layout being mounted.
 * @param supplied - Live sources standing in for definitions the layout
 * names, such as mocks in a test. Each must have the name of some source the
 * layout feeds a key from.
 * @param options - How the definitions nobody stands in for are mounted as
 * real clients: where their log goes. A supplied source keeps its own.
 * @returns The live source for each placement that names a source, keyed by
 * the placement itself; placements that name none are absent.
 * @throws RangeError when a supplied source has a name no placement's source
 * has: it would stand in for nothing, which is almost always a mistake.
 *
 * @public
 */
export function bindSources(
  layout: DeckLayout,
  supplied: readonly Source<unknown>[] = [],
  options: SourceOptions = {},
): ReadonlyMap<KeyPlacement, Source<unknown>> {
  const named = new Set(layout.keys.flatMap((placement) => (placement.source === undefined ? [] : [placement.source.name])));
  for (const source of supplied) {
    if (!named.has(source.name)) {
      throw new RangeError(
        `A source named ${JSON.stringify(source.name)} was supplied, but the layout feeds no key from a source of that name${named.size === 0 ? "" : ` (it names ${[...named].map((name) => JSON.stringify(name)).join(", ")})`}.`,
      );
    }
  }
  const live = new Map<string, Source<unknown>>(supplied.map((source) => [source.name, source]));
  const bound = new Map<KeyPlacement, Source<unknown>>();
  for (const placement of layout.keys) {
    if (placement.source === undefined) {
      continue;
    }
    let source = live.get(placement.source.name);
    if (source === undefined) {
      source = createSource(placement.source, options);
      live.set(placement.source.name, source);
    }
    bound.set(placement, source);
  }
  return bound;
}

/**
 * Sinks a surface supplies for one dial's flow, in place of those the layout
 * binds: a recorder in a test, or a stand-in for the thing the real sinks
 * drive.
 *
 * @public
 */
export interface ActionStandIn {
  /** The dial whose flow's sinks these replace. */
  readonly dial: number;
  /** The sinks, in the shape the layout binds for that flow. */
  readonly actions: ActionSinks;
}

/**
 * Bind a layout's flow placements to the sinks their actions reach.
 *
 * Each placement's sinks are the stand-in supplied for its dial, or else the
 * sinks the layout binds. This also checks the placements against the
 * device: every dial must be one the device has, and no two flows may sit on
 * the same dial.
 *
 * @param layout - The layout being mounted.
 * @param supplied - Sinks standing in for those the layout binds, by dial.
 * Each must name a dial some flow sits on.
 * @returns The sinks for each flow placement, keyed by the placement itself.
 * @throws RangeError when a placement names a dial the device lacks, two
 * placements name the same dial, or a stand-in names a dial no flow sits on.
 *
 * @public
 */
export function bindActions(layout: DeckLayout, supplied: readonly ActionStandIn[] = []): ReadonlyMap<FlowPlacement, ActionSinks> {
  const flows = layout.flows ?? [];
  const facts = deviceFacts(layout.device);
  const taken = new Set<number>();
  for (const placement of flows) {
    if (!Number.isInteger(placement.dial) || placement.dial < 0 || placement.dial >= facts.dials) {
      throw new RangeError(
        `A flow sits on dial ${String(placement.dial)}, but ${facts.name} has ${facts.dials === 0 ? "no dials" : `dials 0 to ${String(facts.dials - 1)}`}.`,
      );
    }
    if (taken.has(placement.dial)) {
      throw new RangeError(`Two flows sit on dial ${String(placement.dial)}.`);
    }
    taken.add(placement.dial);
  }
  for (const standIn of supplied) {
    if (!taken.has(standIn.dial)) {
      throw new RangeError(
        `Sinks were supplied for dial ${String(standIn.dial)}, but no flow sits on it${taken.size === 0 ? "" : ` (flows sit on ${[...taken].map(String).join(", ")})`}.`,
      );
    }
  }
  const replaced = new Map(supplied.map((standIn) => [standIn.dial, standIn.actions]));
  return new Map(flows.map((placement) => [placement, replaced.get(placement.dial) ?? placement.actions]));
}
