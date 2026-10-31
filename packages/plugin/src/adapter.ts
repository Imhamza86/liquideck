/**
 * The deck adapter: a user project's layout hosted on a Stream Deck.
 *
 * Like every surface it talks to buttons through two channels only: input
 * events in, render descriptions out. On the real deck the input channel is
 * the key going down and up, which this module turns into one tap, and the
 * output channel is a key image, which it renders from the description with
 * core's key renderer and sends through the {@link DeckSdk} seam.
 *
 * The adapter hosts by coordinates, not by device: a placement at row 0,
 * column 0 is drawn on whichever key the app reports at that position, on
 * whatever device the user put the profile on. The layout's device decides
 * the key grid the placements must fit and the key image size; a device the
 * app reports that core has no facts for is logged once and otherwise
 * treated the same.
 *
 * The adapter owns the buttons. Each placement in the layout is mounted once,
 * when the layout is, and lives for the life of the plugin; a slot appearing
 * or disappearing only changes which app context, if any, currently shows
 * that button. So a button's state survives a page or profile switch, and is
 * lost only when the plugin process ends, which is also when the app blanks
 * the deck.
 */

import { createButton, deviceFacts, isDeviceType, renderKeyImage } from "@liquideck/core";
import type { Button, DeckLayout, KeySlot } from "@liquideck/core";

import type { DeckSdk, SlotAppearance } from "./sdk.js";

/**
 * Choices for mounting a layout.
 */
export interface MountOptions {
  /**
   * Where a failed image command is reported.
   *
   * The deck's `setImage` can reject after the event that caused it has
   * already been handled, so the adapter cannot throw; it reports instead.
   * Defaults to `console.error`.
   */
  readonly report?: (error: unknown) => void;
  /**
   * Where notes about the deck go, such as a device type core has no facts
   * for. Defaults to `console.warn`.
   */
  readonly log?: (message: string) => void;
}

/** The map key for a slot, so slots compare by position rather than identity. */
function slotKey(slot: KeySlot): string {
  return `${String(slot.row)},${String(slot.column)}`;
}

/**
 * Check that every placement in a layout sits on a distinct slot inside the
 * device's key grid.
 *
 * @param layout - The layout to check.
 * @throws RangeError naming the first offending slot.
 */
function assertValidLayout(layout: DeckLayout): void {
  const device = deviceFacts(layout.device);
  const { rows, columns } = device.keys;
  const taken = new Set<string>();
  for (const { slot } of layout.keys) {
    const inGrid =
      Number.isInteger(slot.row) &&
      Number.isInteger(slot.column) &&
      slot.row >= 0 &&
      slot.row < rows &&
      slot.column >= 0 &&
      slot.column < columns;
    if (!inGrid) {
      throw new RangeError(
        `Slot ${slotKey(slot)} is outside the ${String(columns)}x${String(rows)} key grid of the ${device.name}.`,
      );
    }
    const key = slotKey(slot);
    if (taken.has(key)) {
      throw new RangeError(`Slot ${key} is placed twice in the layout.`);
    }
    taken.add(key);
  }
}

/**
 * Host a layout on a deck.
 *
 * Mounts one live button per placement, then listens to the deck: when a
 * key slot with a placement appears its button's current look is drawn on
 * it, and each key-down/key-up pair on it becomes one tap, whose resulting
 * description is drawn in turn. Slots without a placement, dials, and slots
 * inside multi-actions are left alone.
 *
 * @param sdk - The deck, real or fake.
 * @param layout - The user project's layout.
 * @param options - Where to report failed image commands.
 * @throws RangeError when a placement's slot is outside the device's key
 * grid, or two placements name the same slot.
 */
export function mountLayout(sdk: DeckSdk, layout: DeckLayout, options: MountOptions = {}): void {
  assertValidLayout(layout);
  const device = deviceFacts(layout.device);
  const report =
    options.report ??
    ((error: unknown) => {
      console.error(error);
    });
  const log =
    options.log ??
    ((message: string) => {
      console.warn(message);
    });

  /** The live button for each placed slot. */
  const buttons = new Map<string, Button>();
  for (const placement of layout.keys) {
    buttons.set(slotKey(placement.slot), createButton(placement.button));
  }

  /** The button each visible app context currently shows. */
  const shown = new Map<string, Button>();

  /** Contexts whose key is currently held down. */
  const pressed = new Set<string>();

  /** Device types the app has reported that core has no facts for, each noted once. */
  const unknownDevices = new Set<number>();

  function draw(context: string, button: Button, look: ReturnType<Button["render"]>): void {
    sdk.setImage(context, renderKeyImage(look, device.keyImageSize)).catch(report);
    shown.set(context, button);
  }

  sdk.listen({
    slotAppeared(slot: SlotAppearance) {
      if (!isDeviceType(slot.deviceType) && !unknownDevices.has(slot.deviceType)) {
        unknownDevices.add(slot.deviceType);
        log(
          `The Stream Deck app reports a device of type ${String(slot.deviceType)}, which LiquiDeck has no facts for; hosting its keys by the coordinates the app reports, with ${device.name} key images.`,
        );
      }
      if (slot.controller !== "Keypad" || slot.coordinates === undefined) {
        return;
      }
      const button = buttons.get(slotKey(slot.coordinates));
      if (button === undefined) {
        return;
      }
      draw(slot.context, button, button.render());
    },
    slotDisappeared(context) {
      shown.delete(context);
      pressed.delete(context);
    },
    keyDown(context) {
      if (shown.has(context)) {
        pressed.add(context);
      }
    },
    keyUp(context) {
      if (!pressed.delete(context)) {
        return;
      }
      const button = shown.get(context);
      if (button === undefined) {
        return;
      }
      draw(context, button, button.deliver({ type: "tap" }));
    },
  });
}
