/**
 * Layouts: what a user project says about its deck, as plain data.
 *
 * A layout names the device, which button definition sits at which slot,
 * which source feeds which of those buttons, which flow sits on which dial
 * and which sinks its actions reach. It is the one thing a user
 * project hands to every surface and tool: the simulator runs it, and a
 * profile generator reads the same object to place the same buttons on the
 * real deck. It holds no state and knows nothing about a browser or a device
 * connection, so a user project can export it from a module that imports
 * only this package.
 *
 * The layout is where sources meet buttons, and the only place. A button
 * declares the shape of data it accepts and a source definition declares the
 * shape it serves; a placement binds the two, and `defineLayout` checks at
 * compile time that the source carries what the button reads. The surface
 * that mounts the layout supplies the live source, so the same layout runs
 * against a real client on the deck, a mock in a test and recorded events in
 * a scenario, and no button ever names a client.
 */

import type { ButtonDefinition } from "./button.js";
import type { DeviceType } from "./device.js";
import type { ActionShape, ActionSinks, Children, FlowDefinition, FlowSinks } from "./flow.js";
import type { KeySlot } from "./slot.js";
import type { SourceDefinition } from "./source.js";

/**
 * One button definition hosted at one key slot, fed by at most one source.
 *
 * The definition's state and data types are erased here: a layout lists
 * buttons of different kinds side by side, and nothing reading a layout
 * needs to know what any of them keeps inside or reads. The pairing of a
 * button with its source is checked where the layout is written, by
 * `defineLayout`.
 *
 * @public
 */
export interface KeyPlacement {
  /** The key the button sits on. */
  readonly slot: KeySlot;
  /** The button definition to mount there. */
  readonly button: ButtonDefinition<unknown, unknown>;
  /**
   * The source whose events feed the button, named by its definition. The
   * surface that mounts the layout supplies the live source: the definition
   * mounted as the real client, or a stand-in such as a mock. Absent for a
   * button that shows no data.
   */
  readonly source?: SourceDefinition<unknown>;
}

/**
 * One flow definition hosted on one dial, its actions bound to sinks.
 *
 * As with a key placement, the definition's types are erased here; the
 * pairing of each action with its sink is checked where the layout is
 * written, by `defineLayout`. The flow owns the dial's turns and presses and
 * the touch-strip slice above the dial.
 *
 * @public
 */
export interface FlowPlacement {
  /** The flow definition to mount there. */
  readonly flow: FlowDefinition<unknown, unknown, ActionShape, Children>;
  /** The dial the flow sits on, counted from the left starting at zero. */
  readonly dial: number;
  /**
   * The sinks the flow's actions reach: the flow's own by name, and a child's
   * under the child's name. The surface that mounts the layout may supply
   * stand-ins for a dial's sinks, as it supplies stand-ins for sources.
   */
  readonly actions: ActionSinks;
}

/**
 * A user project's deck: the device it targets, the buttons on its keys and
 * the flows on its dials.
 *
 * Every slot must lie inside the device's key grid (see `deviceFacts`), and
 * no two placements may name the same slot; every dial must be one the
 * device has, and no two flows may sit on the same dial. Surfaces check this
 * when they mount the layout.
 *
 * @public
 */
export interface DeckLayout {
  /** The device type the layout is for; its geometry comes from `deviceFacts`. */
  readonly device: DeviceType;
  /** The buttons on the keys, in no particular order. Empty keys are omitted. */
  readonly keys: readonly KeyPlacement[];
  /** The flows on the dials, in no particular order. Absent or empty for a deck that uses no dial. */
  readonly flows?: readonly FlowPlacement[];
}

/**
 * The placements of a layout as `defineLayout` checks them: each placement
 * that binds a source must bind one whose data carries every field the
 * button accepts.
 *
 * A placement that passes is left as it is. One that does not is required to
 * have a `source` serving exactly what the button accepts, so the compiler's
 * message names the missing or mistyped field at the `source` line of the
 * layout. A source bound to a button that accepts no data (one with no
 * `accepts` shape) is reported in words.
 *
 * @typeParam Keys - The placements, as written in the layout.
 *
 * @public
 */
export type BoundKeys<Keys extends readonly KeyPlacement[]> = {
  readonly [Index in keyof Keys]: Keys[Index] extends {
    readonly button: ButtonDefinition<unknown, infer Accepted>;
    readonly source: SourceDefinition<infer Served>;
  }
    ? [Accepted] extends [never]
      ? { readonly source: "this button accepts no data: give it an `accepts` shape before feeding it from a source" }
      : [Served] extends [Accepted]
        ? Keys[Index]
        : { readonly source: SourceDefinition<Accepted> }
    : Keys[Index];
};

/**
 * The flow placements of a layout as `defineLayout` checks them: each
 * placement must bind a sink to every action its flow declares, its own and
 * its children's, each sink taking the payload the action declared.
 *
 * A placement that passes is left as it is. One that does not is required to
 * have `actions` of exactly the shape the flow needs, so the compiler's
 * message names the missing or mistyped sink at the `actions` line of the
 * layout. A placement whose flow's types are already erased (one read back
 * from a `DeckLayout`) has nothing left to check and is left as it is.
 *
 * @typeParam Flows - The flow placements, as written in the layout.
 *
 * @public
 */
export type BoundFlows<Flows extends readonly FlowPlacement[]> = {
  readonly [Index in keyof Flows]: Flows[Index] extends {
    readonly flow: FlowDefinition<unknown, unknown, infer Actions, infer C>;
  }
    ? [Actions] extends [never]
      ? [C] extends [never]
        ? Flows[Index]
        : string extends keyof C
          ? Flows[Index]
          : Flows[Index] extends { readonly actions: FlowSinks<Actions, C> }
            ? Flows[Index]
            : { readonly actions: FlowSinks<Actions, C> }
      : string extends keyof Actions
        ? Flows[Index]
      : Flows[Index] extends { readonly actions: FlowSinks<Actions, C> }
        ? Flows[Index]
        : { readonly actions: FlowSinks<Actions, C> }
    : Flows[Index];
};

/**
 * Author a deck layout.
 *
 * Like `defineButton`, this returns its argument unchanged; it exists so a
 * user project's layout module reads as "this file lays out the deck" and is
 * typed without an annotation, and so that every key placement's source is
 * checked against the data its button accepts (see {@link BoundKeys}) and
 * every flow placement's sinks against the actions its flow declares (see
 * {@link BoundFlows}).
 *
 * @example
 * ```ts
 * export default defineLayout({
 *   device: STREAM_DECK_PLUS_XL,
 *   keys: [
 *     { slot: { row: 0, column: 0 }, button: counter },
 *     { slot: { row: 0, column: 1 }, button: overdueCount, source: taskCounts },
 *   ],
 *   flows: [{ flow: avDial, dial: 0, actions: { volume: { set: setVolume }, brightness: { set: setBrightness } } }],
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
