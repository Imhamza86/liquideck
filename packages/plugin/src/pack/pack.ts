/**
 * The pack step: a user project's layout turned into the two files that put
 * it on a deck.
 *
 * `pack` assembles a `.sdPlugin` folder (manifest, images, the touch-strip
 * slice layout, the plugin's runtime bundled with the Elgato SDK, and the
 * user project's layout module bundled beside it), zips it as the
 * `.streamDeckPlugin` the app installs with one `open`, and writes the
 * `.streamDeckProfile` that places the layout's keys and dials. The layout is bundled into the plugin because the app runs
 * the plugin from its own copy of the folder with no access to the user
 * project's sources or `node_modules`; bundling is the simplest way for the
 * plugin to find its layout.
 */

import { readFileSync } from "node:fs";
import { mkdir, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { join, relative } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { STREAM_DECK_PLUS_XL, deviceFacts } from "@liquideck/core";
import type { DeviceType } from "@liquideck/core";
import { build } from "esbuild";
import { zipSync } from "fflate";

import {
  CODE_PATH,
  IMAGES,
  KEY_ACTION_NAME,
  KEY_ACTION_UUID,
  PLUGIN_NAME,
  PLUGIN_UUID,
  SLICE_LAYOUT_PATH,
  buildManifest,
  buildSliceLayout,
  manifestVersion,
} from "../manifest.js";
import { generateProfile } from "../profile.js";
import { KEY_ICON_SVG, pluginIconPng } from "./images.js";
import { loadLayoutModule } from "../layout-module.js";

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

/** This package's own manifest, read at pack time so the version is never stale. */
function packageVersion(): string {
  const manifest = JSON.parse(readFileSync(new URL("../../package.json", import.meta.url), "utf8")) as {
    version?: unknown;
  };
  if (typeof manifest.version !== "string") {
    throw new Error("The plugin package has no version.");
  }
  return manifest.version;
}

/** The compiled runtime entry beside this module's compiled form. */
const RUNTIME_ENTRY = fileURLToPath(new URL("../plugin.js", import.meta.url));

/**
 * A `require` for the bundle, so CommonJS dependencies of the SDK that probe
 * for optional native modules inside `try` keep working under ESM.
 */
const REQUIRE_SHIM = 'import { createRequire } from "node:module"; const require = createRequire(import.meta.url);';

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

/** Every file under a directory, as paths relative to it. */
async function filesUnder(dir: string): Promise<string[]> {
  const entries = await readdir(dir, { recursive: true, withFileTypes: true });
  return entries.filter((entry) => entry.isFile()).map((entry) => relative(dir, join(entry.parentPath, entry.name)));
}

/** A file name the profile can be saved under. */
function safeFileName(name: string): string {
  const safe = name.replaceAll(/[^A-Za-z0-9._() -]+/g, "-").trim();
  return safe === "" ? "liquideck" : safe;
}

/**
 * Pack a layout into an installable plugin and its profile.
 *
 * @param options - The layout module, output directory and profile name.
 * @returns The paths written.
 */
export async function pack(options: PackOptions): Promise<PackResult> {
  const version = manifestVersion(packageVersion(), options.build ?? Math.floor(Date.now() / 1000));
  const stageDir = join(options.outDir, `${PLUGIN_UUID}.sdPlugin`);

  await rm(stageDir, { recursive: true, force: true });
  await mkdir(join(stageDir, "bin"), { recursive: true });
  await mkdir(join(stageDir, "imgs"), { recursive: true });
  await mkdir(join(stageDir, "layouts"), { recursive: true });

  await writeFile(join(stageDir, "manifest.json"), JSON.stringify(buildManifest(version), null, 2));
  // The slice is the same size on every deck with a strip, so the layout is
  // written once from the + XL's facts.
  const { sliceWidth, sliceHeight } = deviceFacts(STREAM_DECK_PLUS_XL).strip;
  await writeFile(join(stageDir, SLICE_LAYOUT_PATH), JSON.stringify(buildSliceLayout(sliceWidth, sliceHeight), null, 2));
  await writeFile(join(stageDir, `${IMAGES.plugin}.png`), pluginIconPng(288));
  await writeFile(join(stageDir, `${IMAGES.plugin}@2x.png`), pluginIconPng(576));
  await writeFile(join(stageDir, `${IMAGES.category}.svg`), KEY_ICON_SVG);
  await writeFile(join(stageDir, `${IMAGES.key}.svg`), KEY_ICON_SVG);
  await writeFile(join(stageDir, "bin", "package.json"), JSON.stringify({ type: "module" }));
  await bundle(RUNTIME_ENTRY, join(stageDir, CODE_PATH));
  await bundle(options.layoutModule, join(stageDir, "bin", "layout.js"));

  const layout = await loadLayoutModule(pathToFileURL(join(stageDir, "bin", "layout.js")));

  const entries: Record<string, Uint8Array> = {};
  for (const path of await filesUnder(stageDir)) {
    entries[`${PLUGIN_UUID}.sdPlugin/${path}`] = new Uint8Array(await readFile(join(stageDir, path)));
  }
  const pluginFile = join(options.outDir, `${PLUGIN_UUID}.streamDeckPlugin`);
  await writeFile(pluginFile, zipSync(entries));

  const profileFile = join(options.outDir, `${safeFileName(options.profileName)}.streamDeckProfile`);
  await writeFile(
    profileFile,
    generateProfile({
      layout,
      ...(options.device === undefined ? {} : { device: options.device }),
      name: options.profileName,
      plugin: { uuid: PLUGIN_UUID, name: PLUGIN_NAME, version, actionUuid: KEY_ACTION_UUID, actionName: KEY_ACTION_NAME },
    }),
  );

  return { stageDir, pluginFile, profileFile };
}
