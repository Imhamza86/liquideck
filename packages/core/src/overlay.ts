/**
 * The overlay: how a flow on keys lays over the deck, and gives it back.
 *
 * A flow placed with a home key and a region draws on slots that are the
 * layout's, not its own. Its home key is its alone. Its region may have
 * buttons under it, and the contract for those is the overlay's: while the
 * flow lists keys, the whole region is the flow's, the buttons under it stay
 * mounted, keep their state and keep receiving their source's events, but are
 * drawn over and cannot be tapped; a slot of the region the flow lists no key
 * on is blank, so the region reads as one thing; and when the flow lists no
 * keys, every slot is given back and whatever the layout placed there is
 * drawn again from its current state, with nothing remounted. A key under a
 * region therefore never knows it was covered, and a flow never knows what
 * it covered. A covered key cannot be tapped because a tap there is, to the
 * person at the deck, a tap on the flow's row; if it reached the button
 * underneath, the deck would do something nobody can see.
 *
 * This module is the one place that contract lives. Every surface that hosts
 * a layout (the headless deck, the simulator and the real deck) resolves a
 * flow's surface to slots through one {@link Overlay}, then draws what it is
 * told and redraws what it is given back. The overlay holds no buttons and
 * draws nothing itself: it knows which slots each flow holds and what frame
 * it shows there, so the three surfaces agree on the deck by construction.
 */

import type { FlowSurface } from "./flow.js";
import { HOME_KEY } from "./flow.js";
import type { FrameDescription } from "./frame.js";
import type { DeckLayout, RegionPlacement } from "./layout.js";
import { inRegion, regionSlots, slotKey } from "./slot.js";
import type { KeySlot } from "./slot.js";

/**
 * The frame of a key that shows nothing: black, as an unused key on the deck
 * is. What a slot of a borrowed region shows when the flow lists no key on
 * it, and what a slot given back shows when the layout places nothing under
 * it.
 *
 * @public
 */
export const BLANK_KEY: FrameDescription = { type: "text", text: "" };

/**
 * One slot a flow holds right now, and what it shows there.
 *
 * @public
 */
export interface HeldSlot {
  /** The flow placement holding the slot. */
  readonly placement: RegionPlacement;
  /**
   * The name of the flow's key on the slot, {@link HOME_KEY} for the home
   * key; `undefined` for a slot of a borrowed region the flow lists no key
   * on, which is blank and where a tap reaches nothing.
   */
  readonly key: string | undefined;
  /** The frame the flow shows on the slot. */
  readonly frame: FrameDescription;
}

/**
 * One slot a flow's surface changed: what the flow now shows there, or that
 * it has given the slot back.
 *
 * @public
 */
export interface OverlayChange {
  /** The slot. */
  readonly slot: KeySlot;
  /**
   * The frame the flow now shows on the slot, or `undefined` when the flow
   * has given the slot back and the surface should draw whatever the layout
   * placed there, or a blank key when nothing.
   */
  readonly frame: FrameDescription | undefined;
}

/**
 * The slots every flow on keys holds on one deck, kept current as the flows'
 * surfaces change.
 *
 * @public
 */
export interface Overlay {
  /**
   * Take a flow's new surface and say which slots to draw.
   *
   * Lists every slot the flow now holds, home first then the region in
   * reading order, each with its frame, and after them every slot the flow
   * held before and holds no longer, each to be given back. A surface draws
   * each in turn; a frame equal to the last one drawn costs nothing, since
   * the render scheduler never sends the same frame twice.
   *
   * @param placement - The flow's placement in the layout the overlay was
   * created for.
   * @param surface - What the flow shows now.
   * @returns The slots to draw, in order.
   * @throws RangeError when the placement is not one of the layout's, a key
   * lies outside the region, two keys share a position or a name, or a key
   * is named {@link HOME_KEY}.
   */
  apply(placement: RegionPlacement, surface: FlowSurface): readonly OverlayChange[];

  /**
   * Who holds a slot right now.
   *
   * @param slot - The slot a tap landed on, or that is about to be drawn.
   * @returns The flow holding the slot and what it shows there, or
   * `undefined` when no flow holds it and the slot is the layout's: a tap
   * there reaches the button placed on it, if any.
   */
  at(slot: KeySlot): HeldSlot | undefined;

  /**
   * Where a flow shows a key right now.
   *
   * @param placement - The flow's placement.
   * @param key - The key's name within the flow, {@link HOME_KEY} for the
   * home key.
   * @returns The slot the key is on, or `undefined` when the flow shows no
   * key of that name at the moment.
   */
  find(placement: RegionPlacement, key: string): KeySlot | undefined;
}

/**
 * Create the overlay for a layout's flows on keys.
 *
 * Every flow placed with a home and a region starts holding its home key
 * alone, showing a blank key until its first surface is applied. The layout
 * is taken as checked (see `bindActions`): regions that overlap, or a home
 * inside a region, are refused there, not here.
 *
 * @param layout - The layout being mounted.
 * @returns The overlay for its flows on keys.
 *
 * @public
 */
export function createOverlay(layout: DeckLayout): Overlay {
  /** The slots each flow holds, by slot key, with what it shows there. */
  const held = new Map<RegionPlacement, Map<string, HeldSlot>>();
  /** Every held slot on the deck, by slot key, whichever flow holds it. */
  const bySlot = new Map<string, HeldSlot>();

  for (const placement of layout.flows ?? []) {
    if ("home" in placement) {
      const home: HeldSlot = { placement, key: HOME_KEY, frame: BLANK_KEY };
      held.set(placement, new Map([[slotKey(placement.home), home]]));
      bySlot.set(slotKey(placement.home), home);
    }
  }

  return {
    apply(placement, surface) {
      const before = held.get(placement);
      if (before === undefined) {
        throw new RangeError("The overlay was asked to place a flow the layout does not put on keys.");
      }
      const after = new Map<string, HeldSlot>();
      after.set(slotKey(placement.home), { placement, key: HOME_KEY, frame: surface.home ?? BLANK_KEY });
      const keys = surface.keys ?? [];
      if (keys.length > 0) {
        const named = new Set<string>();
        const placed = new Map<string, HeldSlot>();
        for (const flowKey of keys) {
          const slot = { row: placement.region.from.row + flowKey.at.row, column: placement.region.from.column + flowKey.at.column };
          if (!inRegion(placement.region, slot)) {
            throw new RangeError(
              `The flow's key ${JSON.stringify(flowKey.key)} at row ${String(flowKey.at.row)}, column ${String(flowKey.at.column)} lies outside the region it borrows.`,
            );
          }
          if (flowKey.key === HOME_KEY) {
            throw new RangeError(`The flow names a key ${JSON.stringify(HOME_KEY)}, which is the name of its home key.`);
          }
          if (named.has(flowKey.key)) {
            throw new RangeError(`The flow shows two keys named ${JSON.stringify(flowKey.key)}.`);
          }
          if (placed.has(slotKey(slot))) {
            throw new RangeError(`The flow shows two keys at row ${String(flowKey.at.row)}, column ${String(flowKey.at.column)} of its region.`);
          }
          named.add(flowKey.key);
          placed.set(slotKey(slot), { placement, key: flowKey.key, frame: flowKey.show });
        }
        for (const slot of regionSlots(placement.region)) {
          const key = slotKey(slot);
          after.set(key, placed.get(key) ?? { placement, key: undefined, frame: BLANK_KEY });
        }
      }
      const changes: OverlayChange[] = [];
      for (const [key, shown] of after) {
        bySlot.set(key, shown);
        changes.push({ slot: slotOf(key), frame: shown.frame });
      }
      for (const key of before.keys()) {
        if (!after.has(key)) {
          bySlot.delete(key);
          changes.push({ slot: slotOf(key), frame: undefined });
        }
      }
      held.set(placement, after);
      return changes;
    },
    at: (slot) => bySlot.get(slotKey(slot)),
    find(placement, key) {
      for (const [slot, shown] of held.get(placement) ?? []) {
        if (shown.key === key) {
          return slotOf(slot);
        }
      }
      return undefined;
    },
  };
}

/** The slot a slot key names: the inverse of `slotKey`. */
function slotOf(key: string): KeySlot {
  const [row, column] = key.split(",").map(Number);
  return { row: row ?? 0, column: column ?? 0 };
}
