/**
 * Device facts: what a surface must know about a Stream Deck model that the
 * device itself does not report.
 *
 * The Stream Deck app tells a plugin a device's type and its key grid, and
 * nothing else about its geometry. The dial count, the touch strip's slices
 * and the key image size come from this lookup, keyed on the device type the
 * app reports (Phase 1, experiment 02). Every surface draws or addresses a
 * device from these facts, so the simulator and the real deck agree on the
 * layout by construction.
 */

/**
 * The device type the Stream Deck app reports for the Stream Deck + XL.
 *
 * @public
 */
export const STREAM_DECK_PLUS_XL = 13;

/**
 * The device type the Stream Deck app reports for Stream Deck Mobile, the
 * phone app that acts as a deck.
 *
 * @public
 */
export const STREAM_DECK_MOBILE = 3;

/**
 * The device types LiquiDeck knows the facts for.
 *
 * The value is the `type` number the Stream Deck app reports for a device.
 * Other models join this union when a surface needs them.
 *
 * @public
 */
export type DeviceType = typeof STREAM_DECK_PLUS_XL | typeof STREAM_DECK_MOBILE;

/**
 * Whether a device type number the Stream Deck app reported is one this
 * lookup knows.
 *
 * A surface uses this to tell a device it can lay out from one it can only
 * host by the coordinates the app reports.
 *
 * @param type - A device type number from the app.
 * @returns `true` when `deviceFacts` has an entry for it.
 *
 * @public
 */
export function isDeviceType(type: number): type is DeviceType {
  return type === STREAM_DECK_PLUS_XL || type === STREAM_DECK_MOBILE;
}

/**
 * The fixed geometry of one Stream Deck model.
 *
 * All sizes are in device pixels. These are facts about the hardware, so they
 * never change at runtime; a surface reads them once to lay itself out.
 *
 * @public
 */
export interface DeviceFacts {
  /** The device type the Stream Deck app reports, which keys this lookup. */
  readonly type: DeviceType;
  /** The model's marketing name, for a human reading a surface or a log. */
  readonly name: string;
  /**
   * The model string the Stream Deck app writes into profile files for this
   * device (`Device.Model` in a profile manifest, `DeviceModel` in its
   * `package.json`), or absent when no exported profile has shown one.
   *
   * The app never reports this string to a plugin; it is read from a profile
   * the app exported for the device (Phase 1, experiment 05). A generated
   * profile carries it when known and omits the field otherwise.
   */
  readonly profileModel?: string;
  /** The key grid: how many columns and rows of keys the device has. */
  readonly keys: {
    readonly columns: number;
    readonly rows: number;
  };
  /** The width and height of a key image, in pixels; keys are square. */
  readonly keyImageSize: number;
  /** How many dials the device has. The app does not report this. */
  readonly dials: number;
  /**
   * The touch strip, as the slices a surface draws it in.
   *
   * The strip is one slice per dial, tiled left to right with no visible
   * seams. Anything drawn past a slice's edge is silently discarded by the
   * Stream Deck app, so a surface treats each slice as its own canvas.
   */
  readonly strip: {
    readonly slices: number;
    readonly sliceWidth: number;
    readonly sliceHeight: number;
  };
}

/**
 * The facts for every known device type.
 *
 * Sources: the Stream Deck app's device report (type, name, key grid) and the
 * Phase 1 hardware experiments (dials, strip slices, key image size, profile
 * model string).
 */
const FACTS: Readonly<Record<DeviceType, DeviceFacts>> = {
  [STREAM_DECK_PLUS_XL]: {
    type: STREAM_DECK_PLUS_XL,
    name: "Stream Deck + XL",
    profileModel: "20GBX9901",
    keys: { columns: 9, rows: 4 },
    keyImageSize: 144,
    dials: 6,
    strip: { slices: 6, sliceWidth: 200, sliceHeight: 100 },
  },
  // Stream Deck Mobile: the key grid is what the Stream Deck app draws for
  // the device (5 by 3, shown rotated on a phone in portrait). Without a
  // subscription the phone unlocks only the six keys at rows 0 to 1, columns
  // 0 to 2. No exported profile has shown a model string yet, and the key
  // image size is the + XL's, which the phone scales (Ticket 4 live check).
  [STREAM_DECK_MOBILE]: {
    type: STREAM_DECK_MOBILE,
    name: "Stream Deck Mobile",
    keys: { columns: 5, rows: 3 },
    keyImageSize: 144,
    dials: 0,
    strip: { slices: 0, sliceWidth: 0, sliceHeight: 0 },
  },
};

/**
 * Look up the facts for a device type.
 *
 * @param type - The device type the Stream Deck app reports.
 * @returns The fixed geometry of that model.
 *
 * @public
 */
export function deviceFacts(type: DeviceType): DeviceFacts {
  return FACTS[type];
}
