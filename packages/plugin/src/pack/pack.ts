/**
 * The pack step for a layout of the model being retired: a user project's
 * `DeckLayout` turned into the two files that put it on a deck. It stays
 * only while `examples/` and the `counter-only` fixture are written against
 * that model; a deck made by `defineDeck` is packed by `pack-deck.ts`.
 *
 * `pack` stages the `.sdPlugin` folder, bundles the plugin's runtime and the
 * layout module into it, zips it as the `.streamDeckPlugin`, and writes the
 * `.streamDeckProfile` that places the layout's keys and dials.
 */

import { join } from "node:path";
import { writeFile } from "node:fs/promises";
import { fileURLToPath, pathToFileURL } from "node:url";
import type { DeviceType } from "@liquideck/core";
import { build } from "esbuild";

import { KEY_ACTION_NAME, KEY_ACTION_UUID, PLUGIN_NAME, PLUGIN_UUID } from "../manifest.js";
import { generateProfile } from "../profile.js";
import { loadLayoutModule } from "../layout-module.js";
import { REQUIRE_SHIM, safeFileName, stagePlugin, zipStage } from "./stage.js";

/**
 * What to pack.
 */
export interface PackOptions {
  /** Absolute path of the user project's layout module, TypeScript or JavaScript. */
  readonly layoutModule: string;
  /** The directory the files are written to; created if missing. */
  readonly outDir: string;
  /** The profile's name, as the app lists it. */
  readonly profileName: string;
  /**
   * The device the profile is for, when not the layout's own; every
   * placement must fit its key grid. The plugin itself is the same for every
   * device.
   */
  readonly device?: DeviceType;
  /**
   * The manifest's build number, the fourth part of its version.
   *
   * Defaults to the pack time in whole seconds since the Unix epoch, so each
   * pack carries a higher version than the last and the Stream Deck app
   * offers to update an installed copy instead of refusing it as already
   * installed. A test passes a fixed number.
   */
  readonly build?: number;
}

/**
 * Where pack put things.
 */
export interface PackResult {
  /** The assembled `.sdPlugin` folder, left in place for inspection. */
  readonly stageDir: string;
  /** The `.streamDeckPlugin` to `open`. */
  readonly pluginFile: string;
  /** The `.streamDeckProfile` to `open`. */
  readonly profileFile: string;
}

/** The compiled runtime entry beside this module's compiled form. */
const RUNTIME_ENTRY = fileURLToPath(new URL("../plugin.js", import.meta.url));

/**
 * Bundle one module and everything it imports into a single ESM file for
 * the app's Node 24.
 */
async function bundle(entry: string, outfile: string): Promise<void> {
  await build({
    entryPoints: [entry],
    outfile,
    bundle: true,
    platform: "node",
    format: "esm",
    target: "node24",
    banner: { js: REQUIRE_SHIM },
    legalComments: "none",
    logLevel: "silent",
  });
}

/**
 * Pack a layout into an installable plugin and its profile.
 *
 * @param options - The layout module, output directory and profile name.
 * @returns The paths written.
 */
export async function pack(options: PackOptions): Promise<PackResult> {
  const stage = await stagePlugin(options.outDir, options.build ?? Math.floor(Date.now() / 1000));
  await bundle(RUNTIME_ENTRY, join(stage.dir, "bin", "plugin.js"));
  await bundle(options.layoutModule, join(stage.dir, "bin", "layout.js"));

  const layout = await loadLayoutModule(pathToFileURL(join(stage.dir, "bin", "layout.js")));
  const pluginFile = await zipStage(stage, options.outDir);

  const profileFile = join(options.outDir, `${safeFileName(options.profileName)}.streamDeckProfile`);
  await writeFile(
    profileFile,
    generateProfile({
      layout,
      ...(options.device === undefined ? {} : { device: options.device }),
      name: options.profileName,
      plugin: { uuid: PLUGIN_UUID, name: PLUGIN_NAME, version: stage.version, actionUuid: KEY_ACTION_UUID, actionName: KEY_ACTION_NAME },
    }),
  );

  return { stageDir: stage.dir, pluginFile, profileFile };
}
