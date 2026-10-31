/**
 * The seam between the adapter and the Stream Deck SDK.
 *
 * The adapter never talks to the Elgato SDK directly. It drives this narrow
 * interface, which is all it needs from a deck: to be told when slots appear
 * and disappear, when keys go down and up, and to set a key's image. The
 * real deck implements it over `@elgato/streamdeck` (`elgato.ts`); the test
 * suite implements it with a fake that records every call and checks the
 * things the real app gets wrong silently. Keeping the seam this small is
 * what lets one adapter be proven against the fake and run against the deck.
 */

import type { KeySlot } from "@liquideck/core";

/**
 * The kind of control a slot is: a key, or a dial with its touch-strip slice.
 *
 * The names are the Stream Deck app's own.
 */
export type SlotController = "Keypad" | "Encoder";

/**
 * A slot the Stream Deck app has placed the plugin's action on.
 *
 * The app assigns each visible slot a `context`: an opaque id that every
 * later event about that slot carries and that image commands address.
 */
export interface SlotAppearance {
  /** The app's id for this slot, stable for as long as the slot is visible. */
  readonly context: string;
  /** Whether the slot is a key or a dial. */
  readonly controller: SlotController;
  /**
   * The type number of the device the slot is on, as the app reports it.
   *
   * It may name a device core has no facts for; the adapter still hosts the
   * slot by its coordinates.
   */
  readonly deviceType: number;
  /**
   * Where the slot is on the device, or `undefined` for a slot inside a
   * multi-action, which has no position of its own.
   */
  readonly coordinates: KeySlot | undefined;
}

/**
 * What a deck tells the adapter, as it happens.
 */
export interface DeckListeners {
  /**
   * A slot with the plugin's action on it became visible.
   *
   * Fires at startup for every slot on the current page, and again whenever
   * the user switches to a page or profile that shows the slot.
   */
  slotAppeared(slot: SlotAppearance): void;

  /**
   * A visible slot went away: the user switched page or profile, or removed
   * the action from the slot.
   *
   * @param context - The id the slot appeared with.
   */
  slotDisappeared(context: string): void;

  /**
   * A key went down.
   *
   * @param context - The id of the key's slot.
   */
  keyDown(context: string): void;

  /**
   * A key came back up.
   *
   * @param context - The id of the key's slot.
   */
  keyUp(context: string): void;
}

/**
 * Everything the adapter needs from a Stream Deck.
 */
export interface DeckSdk {
  /**
   * Start delivering events to the given listeners.
   *
   * Called once, before any event is expected.
   *
   * @param listeners - Where events go.
   */
  listen(listeners: DeckListeners): void;

  /**
   * Show an image on a key.
   *
   * @param context - The id of the key's slot.
   * @param image - The image as a `data:` URL; a base64 SVG from core's key
   * renderer is the form the app is known to draw.
   * @returns Resolves once the command has been sent. The app gives no
   * signal of when, or whether, the key actually changed.
   */
  setImage(context: string, image: string): Promise<void>;
}
