/**
 * Layouts: what a user project says about its deck, as plain data.
 *
 * A layout names the device and which button definition sits at which slot.
 * It is the one thing a user project hands to every surface and tool: the
 * simulator runs it, and a profile generator reads the same object to place
 * the same buttons on the real deck. It holds no state and knows nothing
 * about a browser or a device connection, so a user project can export it
 * from a module that imports only this package.
 */

import type { ButtonDefinition } from "./button.js";
import type { DeviceType } from "./device.js";
import type { KeySlot } from "./slot.js";

/**
 * One button definition hosted at one key slot.
 *
 * The definition's state type is erased here: a layout lists buttons of
 * different kinds side by side, and nothing reading a layout needs to know
 * what any of them keeps inside.
 *
 * @public
 */
export interface KeyPlacement {
  /** The key the button sits on. */
  readonly slot: KeySlot;
  /** The button definition to mount there. */
  readonly button: ButtonDefinition<unknown>;
}

/**
 * A user project's deck: the device it targets and the buttons on its keys.
 *
 * Every slot must lie inside the device's key grid (see `deviceFacts`), and
 * no two placements may name the same slot. Surfaces check this when they
 * mount the layout.
 *
 * @public
 */
export interface DeckLayout {
  /** The device type the layout is for; its geometry comes from `deviceFacts`. */
  readonly device: DeviceType;
  /** The buttons on the keys, in no particular order. Empty keys are omitted. */
  readonly keys: readonly KeyPlacement[];
}

/**
 * Author a deck layout.
 *
 * Like `defineButton`, this returns its argument unchanged; it exists so a
 * user project's layout module reads as "this file lays out the deck" and is
 * typed without an annotation.
 *
 * @example
 * ```ts
 * export default defineLayout({
 *   device: STREAM_DECK_PLUS_XL,
 *   keys: [{ slot: { row: 0, column: 0 }, button: counter }],
 * });
 * ```
 *
 * @param layout - The device and the placements.
 * @returns The same layout, typed for surfaces to mount.
 *
 * @public
 */
export function defineLayout(layout: DeckLayout): DeckLayout {
  return layout;
}
