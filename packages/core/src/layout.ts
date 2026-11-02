/**
 * Layouts: what a user project says about its deck, as plain data.
 *
 * A layout names the device, which button definition sits at which slot,
 * which source feeds which of those buttons and which sinks their actions
 * reach, which flow sits on which dial or which key it calls home and which
 * region it may borrow, which source feeds a flow, and which sinks its
 * actions reach. It is the one thing a user
 * project hands to every surface and tool: the simulator runs it, and a
 * profile generator reads the same object to place the same buttons on the
 * real deck. It holds no state and knows nothing about a browser or a device
 * connection, so a user project can export it from a module that imports
 * only this package.
 *
 * The layout is where sources meet buttons, and the only place. A button
 * declares the shape of data it accepts and a source definition declares the
 * shape it serves; a placement binds the two, and `defineLayout` checks at
 * compile time that the source carries what the button reads. Actions meet
 * their sinks here the same way: a button or a flow declares the actions it
 * fires by name and payload kind, a placement binds a sink to each, and
 * `defineLayout` checks that every declared action has a sink taking its
 * payload. The surface that mounts the layout supplies the live source, and
 * may supply stand-ins for the sinks, so the same layout runs against a real
 * client on the deck, a mock in a test and recorded events in a scenario,
 * and no button ever names a client.
 */

import type { ActionShape, ActionSinks, SinksOf } from "./actions.js";
import type { ButtonDefinition } from "./button.js";
import type { DeviceType } from "./device.js";
import type { Children, FlowDefinition, FlowSinks } from "./flow.js";
import { regionSlots, slotKey } from "./slot.js";
import type { KeyRegion, KeySlot } from "./slot.js";
import type { SourceDefinition } from "./source.js";

/**
 * One button definition hosted at one key slot, fed by at most one source,
 * its actions bound to sinks.
 *
 * The definition's state, data and action types are erased here: a layout
 * lists buttons of different kinds side by side, and nothing reading a
 * layout needs to know what any of them keeps inside, reads or fires. The
 * pairing of a button with its source, and of each action with its sink, is
 * checked where the layout is written, by `defineLayout`.
 *
 * @public
 */
export interface KeyPlacement {
  /** The key the button sits on. */
  readonly slot: KeySlot;
  /** The button definition to mount there. */
  readonly button: ButtonDefinition<unknown, unknown, ActionShape>;
  /**
   * The source whose events feed the button, named by its definition. The
   * surface that mounts the layout supplies the live source: the definition
   * mounted as the real client, or a stand-in such as a mock. Absent for a
   * button that shows no data.
   */
  readonly source?: SourceDefinition<unknown>;
  /**
   * The sinks the button's actions reach, by name, as a flow placement
   * binds them. The surface that mounts the layout may supply stand-ins for
   * them, as it supplies stand-ins for sources. Absent for a button that
   * fires no action.
   */
  readonly actions?: ActionSinks;
}

/**
 * What every flow placement says, wherever the flow sits: which flow, which
 * sinks its actions reach, and which source feeds it if it shows data.
 *
 * As with a key placement, the definition's types are erased here; the
 * pairing of each action with its sink, and of the source with the data the
 * flow accepts, is checked where the layout is written, by `defineLayout`.
 *
 * @public
 */
export interface FlowPlacementBase {
  /** The flow definition to mount there. */
  readonly flow: FlowDefinition<unknown, unknown, ActionShape, Children>;
  /**
   * The sinks the flow's actions reach: the flow's own by name, and a child's
   * under the child's name. The surface that mounts the layout may supply
   * stand-ins for a flow's sinks, as it supplies stand-ins for sources.
   */
  readonly actions: ActionSinks;
  /**
   * The source whose events feed the flow, named by its definition, exactly
   * as a key placement names one. Absent for a flow that shows no data.
   */
  readonly source?: SourceDefinition<unknown>;
}

/**
 * One flow definition hosted on one dial. The flow owns the dial's turns and
 * presses and the touch-strip slice above the dial.
 *
 * @public
 */
export interface DialPlacement extends FlowPlacementBase {
  /** The dial the flow sits on, counted from the left starting at zero. */
  readonly dial: number;
}

/**
 * One flow definition hosted on keys: a home key that is always the flow's,
 * and a region of keys it may borrow and must give back.
 *
 * The home key lies outside the region and no button may be placed on it;
 * the flow draws it at every step and hears its taps as `"home"`. The region
 * may have buttons under it: while the flow borrows it, they stay mounted
 * and fed but are drawn over and cannot be tapped, and when the flow lists
 * no keys they show themselves again, with the state they kept. The flow
 * places its keys relative to the region's top-left slot and never learns
 * where on the deck that is.
 *
 * @public
 */
export interface RegionPlacement extends FlowPlacementBase {
  /** The key the flow always has, outside the region. */
  readonly home: KeySlot;
  /** The keys the flow may borrow. */
  readonly region: KeyRegion;
}

/**
 * One flow definition hosted somewhere on the deck: on a dial, or on a home
 * key with a region.
 *
 * @public
 */
export type FlowPlacement = DialPlacement | RegionPlacement;

/**
 * Anything a layout places that may name a source: a button on a key, or a
 * flow.
 *
 * @public
 */
export type Placement = KeyPlacement | FlowPlacement;

/**
 * A user project's deck: the device it targets, the buttons on its keys and
 * the flows on its dials and keys.
 *
 * Every slot must lie inside the device's key grid (see `deviceFacts`), and
 * no two placements may name the same slot; every dial must be one the
 * device has, and no two flows may sit on the same dial; a flow's home key
 * must lie outside its region and carry no button, and no two flows may
 * claim the same key as home or region. Surfaces check this when they mount
 * the layout.
 *
 * @public
 */
export interface DeckLayout {
  /** The device type the layout is for; its geometry comes from `deviceFacts`. */
  readonly device: DeviceType;
  /** The buttons on the keys, in no particular order. Empty keys are omitted. */
  readonly keys: readonly KeyPlacement[];
  /** The flows on the dials and keys, in no particular order. Absent or empty for a deck with no flow. */
  readonly flows?: readonly FlowPlacement[];
}

/**
 * One key placement's source as `defineLayout` checks it: a placement that
 * binds a source must bind one whose data carries every field the button
 * accepts.
 *
 * A placement that passes, or binds no source, is left as it is. One that
 * does not is required to have a `source` serving exactly what the button
 * accepts, so the compiler's message names the missing or mistyped field at
 * the `source` line of the layout. A source bound to a button that accepts
 * no data (one with no `accepts` shape) is reported in words.
 *
 * @typeParam P - The placement, as written in the layout.
 *
 * @public
 */
export type BoundKeySource<P> = P extends {
  readonly button: ButtonDefinition<unknown, infer Accepted, ActionShape>;
  readonly source: SourceDefinition<infer Served>;
}
  ? [Accepted] extends [never]
    ? { readonly source: "this button accepts no data: give it an `accepts` shape before feeding it from a source" }
    : [Served] extends [Accepted]
      ? P
      : { readonly source: SourceDefinition<Accepted> }
  : P;

/**
 * One key placement's sinks as `defineLayout` checks them, as
 * {@link BoundSinks} checks a flow's: the placement must bind a sink to
 * every action its button declares, each taking the payload the action
 * declared.
 *
 * A placement that passes is left as it is. One that does not is required to
 * have `actions` of exactly the shape the button needs, so the compiler's
 * message names the missing or mistyped sink at the `actions` line of the
 * layout. A placement whose button's types are already erased (one read
 * back from a `DeckLayout`) has nothing left to check and is left as it is.
 *
 * @typeParam P - The placement, as written in the layout.
 *
 * @public
 */
export type BoundKeyActions<P> = P extends {
  readonly button: ButtonDefinition<unknown, unknown, infer Actions>;
}
  ? [Actions] extends [never]
    ? P
    : string extends keyof Actions
      ? P
      : P extends { readonly actions: SinksOf<Actions> }
        ? P
        : { readonly actions: SinksOf<Actions> }
  : P;

/**
 * The key placements of a layout as `defineLayout` checks them: each
 * placement's source against what its button accepts
 * ({@link BoundKeySource}), then its sinks against the actions its button
 * declares ({@link BoundKeyActions}).
 *
 * @typeParam Keys - The placements, as written in the layout.
 *
 * @public
 */
export type BoundKeys<Keys extends readonly KeyPlacement[]> = {
  readonly [Index in keyof Keys]: BoundKeySource<Keys[Index]> extends Keys[Index] ? BoundKeyActions<Keys[Index]> : BoundKeySource<Keys[Index]>;
};

/**
 * One flow placement's sinks as `defineLayout` checks them: the placement
 * must bind a sink to every action its flow declares, its own and its
 * children's, each sink taking the payload the action declared.
 *
 * A placement that passes is left as it is. One that does not is required to
 * have `actions` of exactly the shape the flow needs, so the compiler's
 * message names the missing or mistyped sink at the `actions` line of the
 * layout. A placement whose flow's types are already erased (one read back
 * from a `DeckLayout`) has nothing left to check and is left as it is.
 *
 * @typeParam P - The placement, as written in the layout.
 *
 * @public
 */
export type BoundSinks<P> = P extends {
  readonly flow: FlowDefinition<unknown, unknown, infer Actions, infer C>;
}
  ? [Actions] extends [never]
    ? [C] extends [never]
      ? P
      : string extends keyof C
        ? P
        : P extends { readonly actions: FlowSinks<Actions, C> }
          ? P
          : { readonly actions: FlowSinks<Actions, C> }
    : string extends keyof Actions
      ? P
      : P extends { readonly actions: FlowSinks<Actions, C> }
        ? P
        : { readonly actions: FlowSinks<Actions, C> }
  : P;

/**
 * One flow placement's source as `defineLayout` checks it, exactly as
 * {@link BoundKeys} checks a key's: a placement that binds a source must
 * bind one whose data carries every field the flow accepts.
 *
 * A placement that passes, or binds no source, is left as it is. One that
 * does not is required to have a `source` serving exactly what the flow
 * accepts, so the compiler's message names the missing or mistyped field at
 * the `source` line. A source bound to a flow that accepts no data is
 * reported in words. A placement whose flow's types are already erased has
 * nothing left to check.
 *
 * @typeParam P - The placement, as written in the layout.
 *
 * @public
 */
export type BoundFlowSource<P> = P extends {
  readonly flow: FlowDefinition<unknown, infer Accepted, ActionShape, Children>;
  readonly source: SourceDefinition<infer Served>;
}
  ? unknown extends Accepted
    ? P
    : [Accepted] extends [never]
      ? { readonly source: "this flow accepts no data: give it an `accepts` shape before feeding it from a source" }
      : [Served] extends [Accepted]
        ? P
        : { readonly source: SourceDefinition<Accepted> }
  : P;

/**
 * The flow placements of a layout as `defineLayout` checks them: each
 * placement's source against what its flow accepts ({@link BoundFlowSource}),
 * then its sinks against the actions its flow declares ({@link BoundSinks}).
 *
 * @typeParam Flows - The flow placements, as written in the layout.
 *
 * @public
 */
export type BoundFlows<Flows extends readonly FlowPlacement[]> = {
  readonly [Index in keyof Flows]: BoundFlowSource<Flows[Index]> extends Flows[Index] ? BoundSinks<Flows[Index]> : BoundFlowSource<Flows[Index]>;
};

/**
 * Author a deck layout.
 *
 * Like `defineButton`, this returns its argument unchanged; it exists so a
 * user project's layout module reads as "this file lays out the deck" and is
 * typed without an annotation, and so that every key placement's source and
 * sinks are checked against the data its button accepts and the actions it
 * declares (see {@link BoundKeys}) and every flow placement's source and
 * sinks against what its flow accepts and the actions it declares (see
 * {@link BoundFlows}).
 *
 * @example
 * ```ts
 * export default defineLayout({
 *   device: STREAM_DECK_PLUS_XL,
 *   keys: [
 *     { slot: { row: 0, column: 0 }, button: counter },
 *     { slot: { row: 0, column: 1 }, button: overdueCount, source: taskCounts, actions: { open: openTasks } },
 *   ],
 *   flows: [
 *     { flow: avDial, dial: 0, actions: { volume: { set: setVolume }, brightness: { set: setBrightness } } },
 *     {
 *       flow: taskCascade,
 *       home: { row: 1, column: 3 },
 *       region: { from: { row: 1, column: 4 }, to: { row: 1, column: 8 } },
 *       source: taskList,
 *       actions: { complete: completeTask },
 *     },
 *   ],
 * });
 * ```
 *
 * @typeParam Keys - The key placements, inferred from `keys`.
 * @typeParam Flows - The flow placements, inferred from `flows`.
 * @param layout - The device and the placements.
 * @returns The same layout, typed for surfaces to mount.
 *
 * @public
 */
export function defineLayout<
  const Keys extends readonly KeyPlacement[],
  const Flows extends readonly FlowPlacement[] = readonly [],
>(layout: {
  readonly device: DeviceType;
  readonly keys: Keys & BoundKeys<Keys>;
  readonly flows?: Flows & BoundFlows<Flows>;
}): DeckLayout {
  return layout;
}

/**
 * Every key slot a layout uses: the keys it places buttons on, and the home
 * key and region of every flow it places on keys, each slot once.
 *
 * This is the set of keys a surface must own to host the layout: the
 * profile places the plugin's action on each, and a surface draws on no
 * other. In reading order, row by row from the top.
 *
 * @param layout - The layout.
 * @returns Its slots, each once.
 *
 * @public
 */
export function placedSlots(layout: DeckLayout): readonly KeySlot[] {
  const slots = new Map<string, KeySlot>();
  for (const { slot } of layout.keys) {
    slots.set(slotKey(slot), slot);
  }
  for (const placement of layout.flows ?? []) {
    if ("home" in placement) {
      for (const slot of [placement.home, ...regionSlots(placement.region)]) {
        slots.set(slotKey(slot), slot);
      }
    }
  }
  return [...slots.values()].sort((a, b) => a.row - b.row || a.column - b.column);
}
