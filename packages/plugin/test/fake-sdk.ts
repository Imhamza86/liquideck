/**
 * The fake Stream Deck SDK: the adapter's test double for the real deck.
 *
 * It implements the same `DeckSdk` seam the Elgato wrapper does, records
 * every command the adapter sends, and lets a test play the part of the app
 * and the user's hands: slots appear and disappear, keys go down and up,
 * dials turn and go down and up.
 *
 * Where the fake differs from the real app is on purpose. Phase 1 found
 * three things the app accepts silently and then gets wrong, so the fake
 * fails loudly on each instead:
 *
 * - a slot placed outside the device's key grid, or a touch-strip layout item
 *   past its slice edge, which the app drops without a word;
 * - an inline SVG image, which the app never renders;
 * - images sent faster than the app's image FIFO drains, which build a
 *   backlog every later command waits behind.
 *
 * This is internal test infrastructure for `@liquideck/plugin`. User
 * projects test against `@liquideck/testing`, never against this.
 */

import { KEY_IMAGE_MS, MAX_BACKLOG_MS, STREAM_DECK_PLUS_XL, deviceFacts } from "@liquideck/core";
import type { DeviceFacts, DeviceType, KeySlot } from "@liquideck/core";

import type { DeckListeners, DeckSdk, SlotController } from "../src/sdk.js";

/**
 * One command the adapter sent to the deck.
 */
export interface RecordedCall {
  /** Which command: a key image, or a dial's strip-slice image. */
  readonly method: "setImage" | "setFeedback";
  /** The slot it addressed. */
  readonly context: string;
  /** The image it carried, as the adapter sent it. */
  readonly image: string;
}

/**
 * A touch-strip layout as the SDK's `setFeedbackLayout` takes it: items
 * placed by `rect` inside one 200 by 100 slice.
 */
export interface StripLayout {
  readonly items: readonly {
    readonly key: string;
    /** `[x, y, width, height]` in slice pixels. */
    readonly rect: readonly [number, number, number, number];
  }[];
}

/**
 * How the fake deck is set up.
 */
export interface FakeSdkOptions {
  /** The device to fake; its facts bound slots and strip items. Defaults to the + XL. */
  readonly device?: DeviceType;
  /**
   * The clock, in ms, the image FIFO is timed against.
   *
   * Defaults to a clock that never advances, so every image counts against
   * the same instant: a test that sends more than a few images must advance
   * it, as time would on the deck.
   */
  readonly now?: () => number;
  /**
   * The longest an image may wait in the modelled FIFO before the fake
   * fails, in ms. The app's own FIFO never fails, it only lags; this is the
   * lag the plugin promises never to cause. Defaults to core's
   * `MAX_BACKLOG_MS`.
   */
  readonly maxBacklogMs?: number;
}

/**
 * The fake deck a test drives.
 */
export interface FakeSdk extends DeckSdk {
  /** The device being faked. */
  readonly device: DeviceFacts;
  /** Every command the adapter has sent, oldest first. */
  readonly calls: readonly RecordedCall[];

  /**
   * Make a slot appear, as the app does when its page shows the plugin's action.
   *
   * @param slot - Where the slot is.
   * @param controller - Key or dial; defaults to key.
   * @returns The context the app would have assigned, for later events.
   * @throws RangeError when the slot is outside the device's key grid.
   */
  appear(slot: KeySlot, controller?: SlotController): string;

  /**
   * Make a key slot appear on a device of another type, as when the user put
   * the profile on a deck the layout was not written for.
   *
   * @param slot - Where the slot is; not checked against any grid.
   * @param deviceType - The type number the app would report.
   * @returns The context the app would have assigned.
   */
  appearOnDevice(slot: KeySlot, deviceType: number): string;

  /**
   * Make a slot appear inside a multi-action, which has no coordinates.
   *
   * @returns The context the app would have assigned.
   */
  appearInMultiAction(): string;

  /** Make a visible slot disappear. */
  disappear(context: string): void;

  /** Press a key down. */
  keyDown(context: string): void;

  /** Release a key. */
  keyUp(context: string): void;

  /** Press and release a key: one tap. */
  tap(context: string): void;

  /**
   * Turn a dial, as the app reports it: one event carrying the ticks.
   *
   * @param context - The dial's context.
   * @param ticks - Clockwise positive, counter-clockwise negative.
   */
  rotate(context: string, ticks: number): void;

  /** Press a dial down. */
  dialDown(context: string): void;

  /** Release a dial. */
  dialUp(context: string): void;

  /** Press and release a dial. */
  pressDial(context: string): void;

  /** The last image sent to a context, key or slice, or `undefined` when none was. */
  imageAt(context: string): string | undefined;

  /**
   * Set a dial's touch-strip layout, as the SDK's `setFeedbackLayout` would.
   *
   * @throws RangeError when an item reaches past the slice.
   */
  setFeedbackLayout(context: string, layout: StripLayout): void;
}

/** The one image encoding the app is known to draw. */
const BASE64_IMAGE = /^data:image\/(svg\+xml|png|jpeg);base64,[A-Za-z0-9+/]+=*$/;

/**
 * Create a fake deck.
 *
 * @param options - The device, clock and backlog limit.
 * @returns A deck for the adapter to mount on and a test to drive.
 */
export function createFakeSdk(options: FakeSdkOptions = {}): FakeSdk {
  const device = deviceFacts(options.device ?? STREAM_DECK_PLUS_XL);
  const now = options.now ?? (() => 0);
  const maxBacklogMs = options.maxBacklogMs ?? MAX_BACKLOG_MS;

  const calls: RecordedCall[] = [];
  const visible = new Map<string, { controller: SlotController; coordinates: KeySlot | undefined }>();
  let listeners: DeckListeners | undefined;
  let nextContext = 0;
  /** When the modelled FIFO finishes the last image queued so far. */
  let fifoFreeAt = 0;

  function requireListeners(): DeckListeners {
    if (listeners === undefined) {
      throw new Error("Nothing is listening to the fake deck: mount a layout first.");
    }
    return listeners;
  }

  function requireVisible(context: string): { controller: SlotController; coordinates: KeySlot | undefined } {
    const slot = visible.get(context);
    if (slot === undefined) {
      throw new Error(`No visible slot has the context ${context}.`);
    }
    return slot;
  }

  function newContext(): string {
    nextContext += 1;
    return nextContext.toString(16).padStart(32, "0");
  }

  /**
   * Record an image command after checking what the app would get wrong
   * silently: the encoding, and the FIFO's backlog.
   */
  function record(method: RecordedCall["method"], context: string, image: string): Promise<void> {
    if (!BASE64_IMAGE.test(image)) {
      throw new Error(
        `${method} on ${context} was not a base64 data URL; the Stream Deck app does not render inline SVG: ${image.slice(0, 40)}…`,
      );
    }
    const current = now();
    fifoFreeAt = Math.max(current, fifoFreeAt) + KEY_IMAGE_MS;
    const wait = fifoFreeAt - current;
    if (wait > maxBacklogMs) {
      throw new Error(
        `Over the frame budget: an image sent at ${String(current)} ms would wait ${wait.toFixed(2)} ms in the app's FIFO (limit ${String(maxBacklogMs)} ms).`,
      );
    }
    calls.push({ method, context, image });
    return Promise.resolve();
  }

  function show(controller: SlotController, coordinates: KeySlot | undefined, deviceType: number = device.type): string {
    const context = newContext();
    visible.set(context, { controller, coordinates });
    requireListeners().slotAppeared({ context, controller, deviceType, coordinates });
    return context;
  }

  return {
    device,
    calls,

    listen(next) {
      if (listeners !== undefined) {
        throw new Error("The fake deck already has listeners.");
      }
      listeners = next;
    },

    setImage(context, image) {
      if (requireVisible(context).controller !== "Keypad") {
        throw new Error(`${context} is a dial; a key image cannot be set on it.`);
      }
      return record("setImage", context, image);
    },

    setFeedback(context, image) {
      if (requireVisible(context).controller !== "Encoder") {
        throw new Error(`${context} is a key; only dials have a touch-strip slice to draw on.`);
      }
      return record("setFeedback", context, image);
    },

    appear(slot, controller = "Keypad") {
      const { rows, columns } = device.keys;
      const inGrid =
        Number.isInteger(slot.row) && Number.isInteger(slot.column) && slot.row >= 0 && slot.row < rows && slot.column >= 0 && slot.column < columns;
      if (controller === "Keypad" && !inGrid) {
        throw new RangeError(
          `Slot ${String(slot.row)},${String(slot.column)} is outside the ${String(columns)}x${String(rows)} key grid of the ${device.name}.`,
        );
      }
      if (controller === "Encoder" && (slot.row !== 0 || slot.column < 0 || slot.column >= device.dials)) {
        throw new RangeError(`Dial ${String(slot.column)} does not exist on the ${device.name}.`);
      }
      return show(controller, slot);
    },

    appearOnDevice(slot, deviceType) {
      return show("Keypad", slot, deviceType);
    },

    appearInMultiAction() {
      return show("Keypad", undefined);
    },

    disappear(context) {
      requireVisible(context);
      visible.delete(context);
      requireListeners().slotDisappeared(context);
    },

    keyDown(context) {
      requireVisible(context);
      requireListeners().keyDown(context);
    },

    keyUp(context) {
      requireVisible(context);
      requireListeners().keyUp(context);
    },

    tap(context) {
      this.keyDown(context);
      this.keyUp(context);
    },

    rotate(context, ticks) {
      if (requireVisible(context).controller !== "Encoder") {
        throw new Error(`${context} is a key; it cannot turn.`);
      }
      requireListeners().dialRotated(context, ticks);
    },

    dialDown(context) {
      if (requireVisible(context).controller !== "Encoder") {
        throw new Error(`${context} is a key; it is not a dial.`);
      }
      requireListeners().dialDown(context);
    },

    dialUp(context) {
      if (requireVisible(context).controller !== "Encoder") {
        throw new Error(`${context} is a key; it is not a dial.`);
      }
      requireListeners().dialUp(context);
    },

    pressDial(context) {
      this.dialDown(context);
      this.dialUp(context);
    },

    imageAt(context) {
      return calls.findLast((call) => call.context === context)?.image;
    },

    setFeedbackLayout(context, layout) {
      if (requireVisible(context).controller !== "Encoder") {
        throw new Error(`${context} is a key; only dials have a touch-strip layout.`);
      }
      const { sliceWidth, sliceHeight } = device.strip;
      for (const item of layout.items) {
        const [x, y, width, height] = item.rect;
        if (x < 0 || y < 0 || x + width > sliceWidth || y + height > sliceHeight) {
          throw new RangeError(
            `Layout item ${item.key} at [${item.rect.join(", ")}] reaches past the ${String(sliceWidth)}x${String(sliceHeight)} slice; the app would drop the whole layout.`,
          );
        }
      }
    },
  };
}
