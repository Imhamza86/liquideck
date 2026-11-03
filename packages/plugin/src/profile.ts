/**
 * The profile generator for a layout of the model being retired: a
 * `DeckLayout` turned into a `.streamDeckProfile`. It stays only while
 * `examples/` and the `counter-only` fixture are written against that model;
 * a deck made by `defineDeck` gets its profile from `deck-profile.ts`.
 *
 * A profile is how LiquiDeck takes over a deck. The Stream Deck app only
 * places actions where a profile says, so for every key the layout uses
 * (a button's, or a flow's home key or a slot of its region) the profile
 * places the plugin's action at that key's `"column,row"`, and for every
 * dial a flow sits on, at `"dial,0"` on the encoder controller. Mike
 * imports the file with one click and the app switches the deck to it at
 * once, after which every press on those keys reaches the plugin.
 *
 * The file format is the one a Stream Deck app 7.6 export has (Phase 1,
 * experiment 05): a zip holding a `package.json` and one
 * `Profiles/<PROFILE>.sdProfile/` tree with the profile manifest and one
 * manifest per page. Folder names are upper-case UUIDs and the same ids are
 * lower-case inside the manifests. The exported `Device.UUID` is omitted:
 * the profile is for a device model, not for one unit.
 */

import { deviceFacts, placedSlots } from "@liquideck/core";
import type { DeckLayout, DeviceType } from "@liquideck/core";
import { zipSync } from "fflate";

/**
 * The plugin a profile's actions belong to, as the profile names it.
 */
export interface ProfilePlugin {
  /** The plugin's manifest UUID; also listed under `RequiredPlugins`. */
  readonly uuid: string;
  /** The plugin's name, as the app shows it. */
  readonly name: string;
  /** The plugin's four-part manifest version. */
  readonly version: string;
  /** The UUID of the action placed on each key. */
  readonly actionUuid: string;
  /** The action's name, as the app shows it. */
  readonly actionName: string;
}

/**
 * What a profile is generated from.
 */
export interface ProfileOptions {
  /** The layout whose keys and dials the profile places. */
  readonly layout: DeckLayout;
  /**
   * The device the profile is for, when not the layout's own.
   *
   * Lets one layout be placed on another deck, such as a phone running
   * Stream Deck Mobile, as long as every placement fits its key grid.
   */
  readonly device?: DeviceType;
  /** The profile's name, as the app lists it. */
  readonly name: string;
  /** The plugin whose action goes on each key. */
  readonly plugin: ProfilePlugin;
  /**
   * The source of fresh UUIDs for the profile, its pages and each placement.
   *
   * Defaults to `crypto.randomUUID`. A test passes its own to get a
   * reproducible file.
   */
  readonly uuid?: () => string;
}

/**
 * The Stream Deck app version whose export format this generator writes.
 *
 * `AppVersion` records which app wrote a profile; the format here is the one
 * that app exports, so the field says so. Imports did not depend on it.
 */
const EXPORT_FORMAT_APP_VERSION = "7.6.0.23012";

/** The host operating system the export format names. */
const EXPORT_FORMAT_OS = { OSType: "macOS", OSVersion: "27.2.0" } as const;

/** The all-zero UUID the app writes for a profile's `Pages.Current`. */
const NO_CURRENT_PAGE = "00000000-0000-0000-0000-000000000000";

/**
 * The key-state appearance the app exported for a plugin action on a key.
 *
 * These are the app's defaults; the plugin draws whole key images, so none
 * of them show, but the app expects the fields to be present.
 */
const KEY_STATE = {
  FontFamily: "",
  FontSize: 12,
  FontStyle: "",
  FontUnderline: false,
  OutlineThickness: 2,
  ShowTitle: true,
  TitleAlignment: "middle",
  TitleColor: "#ffffff",
} as const;

/** One controller's slice of a page manifest. */
interface ControllerManifest {
  readonly Type: "Keypad" | "Encoder";
  /** Placements keyed `"column,row"`, or `null` when the controller is empty. */
  readonly Actions: Record<string, unknown> | null;
}

/**
 * The files of a profile, by path inside the zip, as JSON text.
 *
 * Exposed separately from {@link generateProfile} so a test can assert on
 * the structure without unzipping.
 *
 * @param options - The layout, name and plugin.
 * @returns Path to JSON text for every file in the profile.
 * @throws RangeError when a slot the layout uses lies outside the device's
 * key grid, or a flow sits on a dial the device lacks.
 */
export function profileFiles(options: ProfileOptions): Map<string, string> {
  const uuid = options.uuid ?? (() => crypto.randomUUID());
  const device = deviceFacts(options.device ?? options.layout.device);
  const slots = placedSlots(options.layout);
  for (const slot of slots) {
    if (slot.row < 0 || slot.row >= device.keys.rows || slot.column < 0 || slot.column >= device.keys.columns) {
      throw new RangeError(
        `Slot ${String(slot.row)},${String(slot.column)} is outside the ${String(device.keys.columns)}x${String(device.keys.rows)} key grid of the ${device.name}.`,
      );
    }
  }
  const dials = (options.layout.flows ?? []).flatMap((placement) => ("dial" in placement ? [placement.dial] : []));
  for (const dial of dials) {
    if (!Number.isInteger(dial) || dial < 0 || dial >= device.dials) {
      throw new RangeError(
        `A flow sits on dial ${String(dial)}, but ${device.name} has ${device.dials === 0 ? "no dials" : `dials 0 to ${String(device.dials - 1)}`}.`,
      );
    }
  }
  /** `Device.Model` and `DeviceModel`, present only when the model string is known. */
  const model = device.profileModel === undefined ? {} : { Model: device.profileModel };
  const deviceModel = device.profileModel === undefined ? {} : { DeviceModel: device.profileModel };
  const profileId = uuid();
  const pageId = uuid();
  const defaultPageId = uuid();

  /** One placement of the plugin's action, as the page manifest lists it. */
  const action = (): Record<string, unknown> => ({
    ActionID: uuid().toLowerCase(),
    LinkedTitle: true,
    Name: options.plugin.actionName,
    Plugin: { Name: options.plugin.name, UUID: options.plugin.uuid, Version: options.plugin.version },
    Resources: null,
    Settings: {},
    State: 0,
    States: [KEY_STATE],
    UUID: options.plugin.actionUuid,
  });

  const keys: Record<string, unknown> = {};
  for (const slot of slots) {
    keys[`${String(slot.column)},${String(slot.row)}`] = action();
  }
  const encoders: Record<string, unknown> = {};
  for (const dial of dials) {
    encoders[`${String(dial)},0`] = action();
  }

  const page = (controllers: readonly ControllerManifest[]): string =>
    JSON.stringify({ Controllers: controllers, Icon: "", Name: "" });

  const profileDir = `Profiles/${profileId.toUpperCase()}.sdProfile`;
  return new Map([
    [
      "package.json",
      JSON.stringify({
        AppVersion: EXPORT_FORMAT_APP_VERSION,
        ...deviceModel,
        DeviceSettings: null,
        FormatVersion: 1,
        ...EXPORT_FORMAT_OS,
        RequiredPlugins: [options.plugin.uuid],
      }),
    ],
    [
      `${profileDir}/manifest.json`,
      JSON.stringify({
        Device: model,
        Name: options.name,
        Pages: {
          Current: NO_CURRENT_PAGE,
          Default: defaultPageId.toLowerCase(),
          Pages: [pageId.toLowerCase()],
        },
        Version: "3.0",
      }),
    ],
    [
      `${profileDir}/Profiles/${pageId.toUpperCase()}/manifest.json`,
      page([
        { Type: "Keypad", Actions: Object.keys(keys).length === 0 ? null : keys },
        { Type: "Encoder", Actions: Object.keys(encoders).length === 0 ? null : encoders },
      ]),
    ],
    [
      `${profileDir}/Profiles/${defaultPageId.toUpperCase()}/manifest.json`,
      page([
        { Type: "Keypad", Actions: null },
        { Type: "Encoder", Actions: null },
      ]),
    ],
  ]);
}

/**
 * Generate a `.streamDeckProfile` for a layout.
 *
 * @param options - The layout, name and plugin.
 * @returns The zip file's bytes, ready to write to disk.
 */
export function generateProfile(options: ProfileOptions): Uint8Array {
  const encoder = new TextEncoder();
  const entries: Record<string, Uint8Array> = {};
  for (const [path, text] of profileFiles(options)) {
    entries[path] = encoder.encode(text);
  }
  return zipSync(entries);
}
