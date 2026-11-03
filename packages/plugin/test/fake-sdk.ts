/**
 * The fake Stream Deck SDK: the surface's test double for the real deck.
 *
 * It implements the same `DeckSdk` seam the Elgato wrapper does, records
 * every command the surface sends, and lets a test play the part of the app
 * and the user's hands: slots appear and disappear, on the page the profile
 * put them on, keys go down and up, dials turn and go down and up, the strip
 * is touched, the device is plugged in again. A request to show a page on
 * the device is recorded and nothing more: the test plays the app's answer,
 * the page's slots appearing, when and in what order it wants, as the real
 * app's answer may come late or race a swipe.
 *
 * Where the fake differs from the real app is on purpose. Phase 1 found
 * three things the app accepts silently and then gets wrong, so the fake
 * fails loudly on each instead:
 *
 * - a slot placed outside the device's key grid, or a touch-strip layout item
 *   past its slice edge, which the app drops without a word;
 * - an inline SVG image, which the app never renders;
 * - images sent faster than the app's image FIFO drains, which build a
 *   backlog every later command waits behind;
 * - a page request for a device the app never reported, or for a page index
 *   that is not a whole number from 0, which the app ignores.
 *
 * This is internal test infrastructure for `@liquideck/plugin`. User
 * projects test against `@liquideck/testing`, never against this.
 */

import { BEAT_MS, IMAGES_PER_SECOND, STREAM_DECK_PLUS_XL, deviceFacts } from "@liquideck/core";
import type { DeviceFacts, DeviceType } from "@liquideck/core";

import type { DeckListeners, DeckSdk, SlotController, SlotCoordinates } from "../src/sdk.js";

/** The id the fake app gives the device being faked. */
export const FAKE_DEVICE_ID = "fake-device";

/** The id the fake app gives a device of another type, from `appearOnDevice`. */
export const OTHER_DEVICE_ID = "other-device";

/** Where a slot is: a key's row and column, or a dial's number from 0 in `column`. */
type KeySlot = SlotCoordinates;

/**
 * One command the surface sent to the deck.
 */
export interface RecordedCall {
  /** Which command: a key image, or a dial's strip-slice image. */
  readonly method: "setImage" | "setFeedback";
  /** The slot it addressed. */
  readonly context: string;
  /** The image it carried, as the surface sent it. */
  readonly image: string;
}

/**
 * One request the surface sent to show a page on a device.
 */
export interface PageRequest {
  /** The device it addressed. */
  readonly device: string;
  /** The page asked for, by its place in the profile from 0. */
  readonly pageIndex: number;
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
   * lag the plugin promises never to cause. Defaults to one beat
   * (`BEAT_MS`): what the deck sends in a beat drains within it.
   */
  readonly maxBacklogMs?: number;
}

/**
 * The fake deck a test drives.
 */
export interface FakeSdk extends DeckSdk {
  /** The device being faked. */
  readonly device: DeviceFacts;
  /** Every image command the surface has sent, oldest first. */
  readonly calls: readonly RecordedCall[];
  /** Every request the surface has sent to show a page on a device, oldest first. */
  readonly pageRequests: readonly PageRequest[];

  /**
   * Make a slot appear, as the app does when its page shows the plugin's action.
   *
   * @param slot - Where the slot is.
   * @param controller - Key or dial; defaults to key.
   * @param page - The deck page in the action's settings, as the profile generator writes it; none for an action placed by hand.
   * @returns The context the app would have assigned, for later events.
   * @throws RangeError when the slot is outside the device's key grid.
   */
  appear(slot: KeySlot, controller?: SlotController, page?: string): string;

  /**
   * Make every key of the grid and every dial appear on one page, as the
   * app does when it shows a page the profile generator wrote.
   *
   * @param page - The page's name.
   * @returns The contexts, by `key r,c` and `slice n`.
   */
  showPage(page: string): ReadonlyMap<string, string>;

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

  /** Tap the strip over a dial's slice. */
  touch(context: string): void;

  /** Plug a device in, as the app reports it. */
  connectDevice(): void;

  /** The last image sent to a context, key or slice, or `undefined` when none was. */
  imageAt(context: string): string | undefined;

  /**
   * Set a dial's touch-strip layout, as the SDK's `setFeedbackLayout` would.
   *
   * @throws RangeError when an item reaches past the slice.
   */
  setFeedbackLayout(context: string, layout: StripLayout): void;
}

/** The time the app's queue spends on one image, in ms: the deck's image budget, `IMAGES_PER_SECOND`, as a service time. */
const IMAGE_MS = 1000 / IMAGES_PER_SECOND;

/** The one image encoding the app is known to draw. */
const BASE64_IMAGE = /^data:image\/(svg\+xml|png|jpeg);base64,[A-Za-z0-9+/]+=*$/;

/**
 * Create a fake deck.
 *
 * @param options - The device, clock and backlog limit.
 * @returns A deck for the surface to host a deck on and a test to drive.
 */
export function createFakeSdk(options: FakeSdkOptions = {}): FakeSdk {
  const device = deviceFacts(options.device ?? STREAM_DECK_PLUS_XL);
  const now = options.now ?? (() => 0);
  const maxBacklogMs = options.maxBacklogMs ?? BEAT_MS;

  const calls: RecordedCall[] = [];
  const pageRequests: PageRequest[] = [];
  /** The ids of the devices a slot has appeared on, which are the devices the app has reported. */
  const reported = new Set<string>();
  const visible = new Map<string, { controller: SlotController; coordinates: KeySlot | undefined }>();
  let listeners: DeckListeners | undefined;
  let nextContext = 0;
  /** When the modelled FIFO finishes the last image queued so far. */
  let fifoFreeAt = 0;

  function requireListeners(): DeckListeners {
    if (listeners === undefined) {
      throw new Error("Nothing is listening to the fake deck: host a deck first.");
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
    fifoFreeAt = Math.max(current, fifoFreeAt) + IMAGE_MS;
    const wait = fifoFreeAt - current;
    if (wait > maxBacklogMs) {
      throw new Error(
        `Over the frame budget: an image sent at ${String(current)} ms would wait ${wait.toFixed(2)} ms in the app's FIFO (limit ${String(maxBacklogMs)} ms).`,
      );
    }
    calls.push({ method, context, image });
    return Promise.resolve();
  }

  function show(controller: SlotController, coordinates: KeySlot | undefined, deviceType: number = device.type, page?: string): string {
    const context = newContext();
    const id = deviceType === device.type ? FAKE_DEVICE_ID : OTHER_DEVICE_ID;
    visible.set(context, { controller, coordinates });
    reported.add(id);
    requireListeners().slotAppeared({ context, controller, device: id, deviceType, coordinates, page });
    return context;
  }

  return {
    device,
    calls,
    pageRequests,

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

    showDevicePage(id, pageIndex) {
      if (!reported.has(id)) {
        throw new Error(`No slot has appeared on a device with the id ${id}; the app ignores a page request for a device it never reported.`);
      }
      if (!Number.isInteger(pageIndex) || pageIndex < 0) {
        throw new RangeError(`Page index ${String(pageIndex)} is not a whole number from 0; the app ignores it.`);
      }
      pageRequests.push({ device: id, pageIndex });
      return Promise.resolve();
    },

    appear(slot, controller = "Keypad", page) {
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
      return show(controller, slot, device.type, page);
    },

    showPage(page) {
      const contexts = new Map<string, string>();
      for (let row = 0; row < device.keys.rows; row += 1) {
        for (let column = 0; column < device.keys.columns; column += 1) {
          contexts.set(`key ${String(row)},${String(column)}`, show("Keypad", { row, column }, device.type, page));
        }
      }
      for (let dial = 0; dial < device.dials; dial += 1) {
        contexts.set(`slice ${String(dial + 1)}`, show("Encoder", { row: 0, column: dial }, device.type, page));
      }
      return contexts;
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

    touch(context) {
      if (requireVisible(context).controller !== "Encoder") {
        throw new Error(`${context} is a key; the strip is above the dials.`);
      }
      requireListeners().touched(context);
    },

    connectDevice() {
      requireListeners().deviceConnected();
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
