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
 * Actions are wired the same way from the other side: a layout binds sinks
 * to each button's and each flow's actions, and a surface may hand in
 * stand-ins for a placement's sinks (a recorder in a test) that take the
 * place of the layout's, named by the slot the button sits on or the dial
 * or the home key the flow sits on. Every sink is bound so that its failure
 * is reported rather than thrown: a sink that throws, or whose promise
 * rejects, goes to the sink log with the action's name and the placement
 * that fired it, as a source's failed refresh goes to its log. A flow that
 * shows data names its source like a key does and is bound to a live one
 * the same way. This module also
 * checks the placements against the device: dials the device has, regions
 * inside the key grid, no two flows on one dial or one key. Nothing here
 * mounts a button or a flow: the surface does, with `createButton` and
 * `createFlow`, because only the surface knows where the key, the strip
 * slice or the flow's keys are shown.
 */

import { reportingSinks } from "./actions.js";
import type { ActionSinks } from "./actions.js";
import { deviceFacts } from "./device.js";
import type { DeviceFacts } from "./device.js";
import type { DeckLayout, DialPlacement, Placement, RegionPlacement } from "./layout.js";
import { inRegion, regionSlots, sameSlot, slotKey } from "./slot.js";
import type { KeySlot } from "./slot.js";
import { createSource } from "./source.js";
import type { Source, SourceOptions } from "./source.js";

/**
 * Bind a layout's placements to live sources.
 *
 * One live source per distinct source definition, found by the definition's
 * name: a supplied source with that name stands in for the definition, and a
 * definition no supplied source names is mounted as the real client. Two
 * placements that name the same definition share one live source, whether
 * they are keys or flows.
 *
 * @param layout - The layout being mounted.
 * @param supplied - Live sources standing in for definitions the layout
 * names, such as mocks in a test. Each must have the name of some source the
 * layout feeds a key or a flow from.
 * @param options - How the definitions nobody stands in for are mounted as
 * real clients: where their log goes and where their declared secrets are
 * read; by default the console and a store that holds nothing. A supplied
 * source keeps its own.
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
): ReadonlyMap<Placement, Source<unknown>> {
  const placements: readonly Placement[] = [...layout.keys, ...(layout.flows ?? [])];
  const named = new Set(placements.flatMap((placement) => (placement.source === undefined ? [] : [placement.source.name])));
  for (const source of supplied) {
    if (!named.has(source.name)) {
      throw new RangeError(
        `A source named ${JSON.stringify(source.name)} was supplied, but the layout feeds nothing from a source of that name${named.size === 0 ? "" : ` (it names ${[...named].map((name) => JSON.stringify(name)).join(", ")})`}.`,
      );
    }
  }
  const live = new Map<string, Source<unknown>>(supplied.map((source) => [source.name, source]));
  const bound = new Map<Placement, Source<unknown>>();
  for (const placement of placements) {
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
 * One sink that failed: which action it was bound to, where the action was
 * fired from, and why. A sink fails when it throws or when the promise it
 * returns rejects; each failure is reported once.
 *
 * @public
 */
export interface SinkFailure {
  /**
   * The action whose sink failed, as the layout binds it: a button's or a
   * flow's own action by name, a child's as `child.action`.
   */
  readonly action: string;
  /**
   * The placement that fired the action: the key, or the flow on its dial
   * or home key. It is the same object the layout holds in `keys` or
   * `flows`, and the key of the map `bindActions` returns.
   */
  readonly placement: Placement;
  /**
   * Why the sink failed, for a log or a person: the message of the `Error`
   * it threw or rejected with, or that value as a string when it is not an
   * `Error`.
   */
  readonly message: string;
  /** What the sink threw, or what its promise rejected with. */
  readonly cause: unknown;
}

/**
 * Where sink failures are reported. The default writes each to the console
 * at error level, naming the action and the placement.
 *
 * @public
 */
export type SinkLog = (failure: SinkFailure) => void;

/**
 * Choices for binding a layout's sinks.
 *
 * @public
 */
export interface SinkOptions {
  /**
   * Where a sink's failure is reported. Defaults to the console at error
   * level, as a source's failed refresh is.
   */
  readonly log?: SinkLog;
}

/**
 * Sinks a surface supplies for the flow on one dial, in place of those the
 * layout binds.
 *
 * @public
 */
export interface DialStandIn {
  /** The dial whose flow's sinks these replace. */
  readonly dial: number;
  /** The sinks, in the shape the layout binds for that flow. */
  readonly actions: ActionSinks;
}

/**
 * Sinks a surface supplies for the flow with one home key, in place of
 * those the layout binds.
 *
 * @public
 */
export interface RegionStandIn {
  /** The home key of the flow whose sinks these replace. */
  readonly home: KeySlot;
  /** The sinks, in the shape the layout binds for that flow. */
  readonly actions: ActionSinks;
}

/**
 * Sinks a surface supplies for the button on one key, in place of those the
 * layout binds.
 *
 * @public
 */
export interface KeyStandIn {
  /** The key whose button's sinks these replace. */
  readonly slot: KeySlot;
  /** The sinks, in the shape the layout binds for that button. */
  readonly actions: ActionSinks;
}

/**
 * Sinks a surface supplies for one placement, in place of those the layout
 * binds: a recorder in a test, or a stand-in for the thing the real sinks
 * drive. The placement is named the way the layout places it: a button by
 * its slot, a flow by its dial or by its home key.
 *
 * @public
 */
export type ActionStandIn = DialStandIn | RegionStandIn | KeyStandIn;

/**
 * Bind a layout's placements to the sinks their actions reach.
 *
 * Each placement's sinks are the stand-in supplied for its slot, dial or
 * home key, or else the sinks the layout binds, none for a button that
 * fires no action. Each is bound to report its failure: a sink that
 * throws, or returns a promise that rejects, is reported once to the sink
 * log with the action's name and the placement, and the sink never throws
 * into the event that fired it. This also checks the flow placements
 * against the device: every dial must be one the device has, and no two flows may sit on the
 * same dial; every home key and region must lie in the key grid, a home
 * outside its own region and every other flow's, no button under a home,
 * and no two regions sharing a key.
 *
 * @param layout - The layout being mounted.
 * @param supplied - Sinks standing in for those the layout binds, by slot,
 * dial or home key. Each must name a slot some button sits on or a dial or
 * home key some flow sits on.
 * @param options - Where a sink's failure is reported; by default the
 * console.
 * @returns The sinks for each placement, keys and flows, keyed by the
 * placement itself, each reporting its failures.
 * @throws RangeError when a placement fails a check above, or a stand-in
 * names a slot, dial or home key nothing sits on.
 *
 * @public
 */
export function bindActions(layout: DeckLayout, supplied: readonly ActionStandIn[] = [], options: SinkOptions = {}): ReadonlyMap<Placement, ActionSinks> {
  const log = options.log ?? logSinkFailure;
  const flows = layout.flows ?? [];
  const facts = deviceFacts(layout.device);
  const dials = flows.filter((placement): placement is DialPlacement => "dial" in placement);
  const regions = flows.filter((placement): placement is RegionPlacement => "home" in placement);
  checkDials(dials, facts);
  checkRegions(regions, layout, facts);

  const takenSlots = new Set(layout.keys.map((placement) => slotKey(placement.slot)));
  const takenDials = new Set(dials.map((placement) => placement.dial));
  const takenHomes = new Set(regions.map((placement) => slotKey(placement.home)));
  const replacedSlots = new Map<string, ActionSinks>();
  const replacedDials = new Map<number, ActionSinks>();
  const replacedHomes = new Map<string, ActionSinks>();
  for (const standIn of supplied) {
    if ("dial" in standIn) {
      if (!takenDials.has(standIn.dial)) {
        throw new RangeError(
          `Sinks were supplied for dial ${String(standIn.dial)}, but no flow sits on it${takenDials.size === 0 ? "" : ` (flows sit on ${[...takenDials].map(String).join(", ")})`}.`,
        );
      }
      replacedDials.set(standIn.dial, standIn.actions);
    } else if ("home" in standIn) {
      if (!takenHomes.has(slotKey(standIn.home))) {
        throw new RangeError(`Sinks were supplied for a flow with home key ${describe(standIn.home)}, but no flow has that home.`);
      }
      replacedHomes.set(slotKey(standIn.home), standIn.actions);
    } else {
      if (!takenSlots.has(slotKey(standIn.slot))) {
        throw new RangeError(`Sinks were supplied for the button at ${describe(standIn.slot)}, but the layout places no button there.`);
      }
      replacedSlots.set(slotKey(standIn.slot), standIn.actions);
    }
  }
  const bound = new Map<Placement, ActionSinks>();
  function bind(placement: Placement, sinks: ActionSinks): void {
    bound.set(
      placement,
      reportingSinks(sinks, (action, error) => {
        log({ action, placement, message: error instanceof Error ? error.message : String(error), cause: error });
      }),
    );
  }
  for (const placement of layout.keys) {
    bind(placement, replacedSlots.get(slotKey(placement.slot)) ?? placement.actions ?? {});
  }
  for (const placement of flows) {
    bind(placement, ("dial" in placement ? replacedDials.get(placement.dial) : replacedHomes.get(slotKey(placement.home))) ?? placement.actions);
  }
  return bound;
}

/** The default sink log: each failure at error level, naming the action and the placement, with its cause. */
function logSinkFailure(failure: SinkFailure): void {
  console.error(`[liquideck] action ${JSON.stringify(failure.action)} on ${placeOf(failure.placement)} failed: ${failure.message}`, failure.cause);
}

/** A placement as a log line names it: the key, the dial, or the flow's home key. */
function placeOf(placement: Placement): string {
  if ("slot" in placement) {
    return `key ${describe(placement.slot)}`;
  }
  return "dial" in placement ? `the flow on dial ${String(placement.dial)}` : `the flow with home key ${describe(placement.home)}`;
}

/** Every dial a flow sits on is one the device has, and no two flows share one. */
function checkDials(dials: readonly DialPlacement[], facts: DeviceFacts): void {
  const taken = new Set<number>();
  for (const placement of dials) {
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
}

/**
 * Every flow on keys has a home in the grid outside its region, a region in
 * the grid with its corners in order, no button under its home, and no key
 * in common with another flow's home or region.
 */
function checkRegions(regions: readonly RegionPlacement[], layout: DeckLayout, facts: DeviceFacts): void {
  /** Which flow holds each key, as "home" or "region", to say what collides. */
  const held = new Map<string, string>();
  for (const placement of regions) {
    const { home, region } = placement;
    if (!inGrid(home, facts)) {
      throw new RangeError(`A flow's home key ${describe(home)} is outside the ${gridOf(facts)} key grid of the ${facts.name}.`);
    }
    if (region.to.row < region.from.row || region.to.column < region.from.column) {
      throw new RangeError(`A flow's region runs from ${describe(region.from)} to ${describe(region.to)}, which is not top-left to bottom-right.`);
    }
    if (!inGrid(region.from, facts) || !inGrid(region.to, facts)) {
      throw new RangeError(
        `A flow's region from ${describe(region.from)} to ${describe(region.to)} is outside the ${gridOf(facts)} key grid of the ${facts.name}.`,
      );
    }
    if (inRegion(region, home)) {
      throw new RangeError(`A flow's home key ${describe(home)} lies inside the region it borrows.`);
    }
    if (layout.keys.some((key) => sameSlot(key.slot, home))) {
      throw new RangeError(`A flow's home key ${describe(home)} has a button placed on it; the home key is the flow's alone.`);
    }
    for (const [slot, what] of [[home, "home key"] as const, ...regionSlots(region).map((slot) => [slot, "region"] as const)]) {
      const other = held.get(slotKey(slot));
      if (other !== undefined) {
        throw new RangeError(`Two flows claim key ${describe(slot)}: one as its ${other}, another as its ${what}.`);
      }
    }
    held.set(slotKey(home), "home key");
    for (const slot of regionSlots(region)) {
      held.set(slotKey(slot), "region");
    }
  }
}

/** Whether a slot lies in the device's key grid. */
function inGrid(slot: KeySlot, facts: DeviceFacts): boolean {
  return slot.row >= 0 && slot.row < facts.keys.rows && slot.column >= 0 && slot.column < facts.keys.columns;
}

/** The grid's size as the other checks word it, columns by rows. */
function gridOf(facts: DeviceFacts): string {
  return `${String(facts.keys.columns)}x${String(facts.keys.rows)}`;
}

/** A slot as an error names it. */
function describe(slot: KeySlot): string {
  return `${String(slot.row)},${String(slot.column)}`;
}
