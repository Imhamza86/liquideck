/**
 * The plugin's identity and its Stream Deck manifest.
 *
 * The Stream Deck app knows a plugin by the `manifest.json` in its
 * `.sdPlugin` folder: who it is, which actions it offers, what to run. The
 * identifiers here are the ones the app, the profile generator and the
 * runtime must all agree on, so they live in one place. The manifest itself
 * is built, not committed, so its version is always the package's, plus a
 * build number that rises with every pack.
 *
 * Images are named without an extension, as the app requires; the pack step
 * writes the files the names point at.
 */

import type { Manifest } from "@elgato/streamdeck";

/** The plugin's UUID, in the reverse-DNS form the app requires. */
export const PLUGIN_UUID = "com.liquideck.plugin";

/** The plugin's name as the app shows it. */
export const PLUGIN_NAME = "LiquiDeck";

/**
 * The UUID of the plugin's one action: a key the user project's layout fills.
 *
 * A profile places this action on every key the layout uses; the runtime
 * routes that key's presses to the button placed there.
 */
export const KEY_ACTION_UUID = `${PLUGIN_UUID}.key`;

/** The key action's name as the app shows it in its action list. */
export const KEY_ACTION_NAME = "Key";

/** The path, inside the `.sdPlugin` folder, of the script the app runs. */
export const CODE_PATH = "bin/plugin.js";

/** Image names in the manifest, without extension, relative to the `.sdPlugin` folder. */
export const IMAGES = {
  /** The plugin's icon in the app's preferences; must be a PNG. */
  plugin: "imgs/plugin",
  /** The icon beside the plugin's group in the app's action list. */
  category: "imgs/category",
  /** The key action's icon in the action list, and its default key image. */
  key: "imgs/key",
} as const;

/**
 * Turn a package version and a build number into the four-part form the
 * manifest requires.
 *
 * The app wants `{major}.{minor}.{patch}.{build}`. The first three parts
 * are the package's; a prerelease suffix is dropped. The build number tells
 * two packs of the same package version apart: the app refuses to install a
 * plugin whose version it already has, and offers to update when it sees a
 * higher one, so every pack must carry a build number above the last. The
 * pack step uses the pack time for that.
 *
 * @param packageVersion - A semantic version such as `0.3.1` or `0.3.1-next.2`.
 * @param build - The build number: a non-negative integer.
 * @returns The four-part version, for example `0.3.1.1761900000`.
 */
export function manifestVersion(packageVersion: string, build: number): string {
  const [core] = packageVersion.split("-");
  const parts = (core ?? "").split(".");
  if (parts.length !== 3 || parts.some((part) => !/^(0|[1-9]\d*)$/.test(part))) {
    throw new Error(`Package version ${packageVersion} is not a three-part semantic version.`);
  }
  if (!Number.isInteger(build) || build < 0) {
    throw new Error(`Build number ${String(build)} is not a non-negative integer.`);
  }
  return `${parts.join(".")}.${String(build)}`;
}

/**
 * Build the plugin's manifest.
 *
 * @param version - The manifest version, from {@link manifestVersion}.
 * @returns The manifest, ready to be written as `manifest.json`.
 */
export function buildManifest(version: string): Manifest {
  return {
    Name: PLUGIN_NAME,
    Version: version,
    Author: "LiquiDeck",
    Description: "A Stream Deck plugin where your agent owns your deck.",
    Category: PLUGIN_NAME,
    CategoryIcon: IMAGES.category,
    Icon: IMAGES.plugin,
    UUID: PLUGIN_UUID,
    CodePath: CODE_PATH,
    SDKVersion: 3,
    Software: { MinimumVersion: "7.1" },
    OS: [{ Platform: "mac", MinimumVersion: "12" }],
    Nodejs: { Version: "24" },
    Actions: [
      {
        Name: KEY_ACTION_NAME,
        UUID: KEY_ACTION_UUID,
        Icon: IMAGES.key,
        Tooltip: "A key your agent's layout fills.",
        Controllers: ["Keypad"],
        States: [{ Image: IMAGES.key }],
        SupportedInMultiActions: false,
        UserTitleEnabled: false,
      },
    ],
  };
}
