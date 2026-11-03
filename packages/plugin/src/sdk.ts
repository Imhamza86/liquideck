/**
 * The seam between the plugin's surface and the Stream Deck SDK.
 *
 * The surface never talks to the Elgato SDK directly. It drives this narrow
 * interface, which is all it needs from a deck: to be told when slots
 * appear and disappear and which page they belong to, when keys and dials
 * go down and up, when dials turn, when the strip is touched, when a device
 * connects; to set a key's image or a dial's strip-slice image; and to
 * show one of the deck's pages on a device. The
 * real deck implements it over `@elgato/streamdeck` (`elgato.ts`); the test
 * suite implements it with a fake app that answers as the real app was seen
 * to, records every call, and checks the things the real app gets wrong
 * silently. Keeping the seam this small is what lets one surface be proven
 * against the fake and run against the deck.
 */

/**
 * The kind of control a slot is: a key, or a dial with its touch-strip slice.
 *
 * The names are the Stream Deck app's own.
 */
export type SlotController = "Keypad" | "Encoder";

/** Where a slot is on the device: a key's row and column, or a dial's number from 0 in `column` with `row` 0. */
export interface SlotCoordinates {
  readonly row: number;
  readonly column: number;
}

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
   * The app's id for the device the slot is on: what {@link DeckSdk.showDevicePage}
   * addresses.
   */
  readonly device: string;
  /**
   * The type number of the device the slot is on, as the app reports it.
   *
   * It may name a device core has no facts for; the surface still hosts the
   * slot by its coordinates.
   */
  readonly deviceType: number;
  /**
   * Where the slot is on the device, or `undefined` for a slot inside a
   * multi-action, which has no position of its own.
   */
  readonly coordinates: SlotCoordinates | undefined;
  /**
   * The deck page the slot belongs to, from the settings the profile
   * generator wrote into the action; `undefined` for an action placed by
   * hand. Every slot of a profile page carries the same name, so the first
   * to appear tells the surface which page the device shows.
   */
  readonly page: string | undefined;
}

/**
 * What a deck tells the surface, as it happens.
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

  /** A key went down. */
  keyDown(context: string): void;

  /** A key came back up. */
  keyUp(context: string): void;

  /**
   * A dial turned.
   *
   * The app reports turns on a 50 ms grid, so a fast turn arrives as one
   * event with several ticks.
   *
   * @param context - The id of the dial's slot.
   * @param ticks - How far: clockwise positive, counter-clockwise negative.
   */
  dialRotated(context: string, ticks: number): void;

  /** A dial was pressed down. */
  dialDown(context: string): void;

  /** A dial was released. */
  dialUp(context: string): void;

  /**
   * The strip was tapped over a dial's slice.
   *
   * @param context - The id of the dial's slot.
   */
  touched(context: string): void;

  /**
   * A device connected: the deck was plugged in, or plugged in again. The
   * app then makes every slot of the page it shows appear afresh.
   */
  deviceConnected(): void;
}

/**
 * Everything the surface needs from a Stream Deck.
 */
export interface DeckSdk {
  /**
   * Start delivering events to the given listeners.
   *
   * Called once, before any event is expected.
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

  /**
   * Show an image on the touch-strip slice above a dial.
   *
   * The slice is drawn as one full-slice pixmap; the image fills it border
   * to border.
   *
   * @param context - The id of the dial's slot.
   * @param image - The image as a `data:` URL; a base64 SVG from core's
   * slice renderer is the form the app is known to draw.
   * @returns Resolves once the command has been sent.
   */
  setFeedback(context: string, image: string): Promise<void>;

  /**
   * Show one of the deck's pages on a device: move the device to that page
   * of the deck's profile.
   *
   * The device answers as it does to a swipe: the slots of the page it
   * showed disappear, and the slots of the asked-for page appear carrying
   * that page's name. Until they do, the device still shows the page it
   * did; the app may hold the request, for example while it asks the user
   * to install the profile.
   *
   * @param device - The id of the device, as a slot on it appeared with.
   * @param pageIndex - The page, by its place in the deck's pages from 0:
   * the profile has one page per page of the deck, in the deck's order.
   * @returns Resolves once the request has been sent. The app gives no
   * signal of whether it was honoured but the slots that then appear.
   */
  showDevicePage(device: string, pageIndex: number): Promise<void>;
}
