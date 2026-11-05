/**
 * The pack step: a user project's deck turned into the one file that puts
 * it on a Stream Deck.
 *
 * `packDeck` stages the `.sdPlugin` folder, bundles the plugin's runtime
 * and the user's deck module into it, writes the deck's profile into it
 * with one page per page of the deck, writes the manifest that declares that
 * profile, and zips the folder as the `.streamDeckPlugin`. Installing the
 * plugin installs the profile with it. The profile ships inside the plugin
 * because the plugin can switch the device's pages only in a profile its
 * manifest declares (`findings/08-device-checks.md`). The deck is bundled
 * into the plugin because the app runs the plugin from its own copy of the
 * folder with no access to the user project's sources or `node_modules`.
 *
 * The runtime and the deck are bundled in one esbuild build with code
 * splitting, so they share one copy of `@liquideck/core`: a deck is a
 * marker whose spec core keeps by identity, so a second copy of core could
 * not read it. For the same reason the deck is described for the profile
 * by a third entry bundled with them, which the pack imports and then
 * removes; the pack's own copy of core could not describe it either.
 */

import { readFile, rm, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import type { DeckDescription } from "@liquideck/core";
import { build, type Plugin } from "esbuild";

import { KEY_ACTION_NAME, KEY_ACTION_UUID, PLUGIN_NAME, PLUGIN_UUID, buildManifest, profilePath } from "../manifest.js";
import { generateDeckProfile } from "../deck-profile.js";
import { REQUIRE_SHIM, safeFileName, stagePlugin, zipStage } from "./stage.js";

/**
 * What to pack.
 */
export interface PackDeckOptions {
  /** Absolute path of the user project's deck module, TypeScript or JavaScript, JSX or not. */
  readonly deckModule: string;
  /** The directory the files are written to; created if missing. */
  readonly outDir: string;
  /** The profile's name, as the app lists it; its file inside the plugin is named after it. */
  readonly profileName: string;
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
export interface PackDeckResult {
  /** The assembled `.sdPlugin` folder, left in place for inspection. */
  readonly stageDir: string;
  /** The `.streamDeckPlugin` to `open`, which installs the plugin and its profile. */
  readonly pluginFile: string;
  /**
   * The profile's path inside the `.sdPlugin` folder, without its
   * `.streamDeckProfile` extension, as the manifest declares it.
   */
  readonly profilePath: string;
  /** The deck as the profile was generated from it. */
  readonly deck: DeckDescription;
}

/** The compiled runtime entry beside this module's compiled form. */
const RUNTIME_ENTRY = fileURLToPath(new URL("../plugin.js", import.meta.url));

/** The bundled deck's file name, which `plugin.js` imports by position. */
const DECK_FILE = "deck.js";

/** The describing entry's file name, removed once read. */
const DESCRIBE_FILE = "describe.js";

/** The describing entry's module name inside the build; {@link describing} gives it its contents. */
const DESCRIBE_MODULE = "liquideck:describe";

/**
 * The esbuild plugin that resolves every import of `@liquideck/core` from
 * the deck module's directory, the runtime's own included, so the bundle
 * holds one copy of core however the user project's and the plugin's
 * `node_modules` are laid out.
 */
function oneCore(deckDir: string): Plugin {
  return {
    name: "one-core",
    setup(pluginBuild) {
      pluginBuild.onResolve({ filter: /^@liquideck\/core(\/.*)?$/ }, (args) =>
        args.resolveDir === deckDir ? undefined : pluginBuild.resolve(args.path, { resolveDir: deckDir, kind: args.kind }),
      );
    },
  };
}

/** The esbuild plugin that supplies the describing entry: the deck and `describeDeck` from the one bundled core, exported as plain data. */
function describing(deckModule: string): Plugin {
  return {
    name: "describe-entry",
    setup(pluginBuild) {
      pluginBuild.onResolve({ filter: /^liquideck:describe$/ }, () => ({ path: DESCRIBE_MODULE, namespace: "describe" }));
      pluginBuild.onLoad({ filter: /.*/, namespace: "describe" }, () => ({
        contents: `import deck from ${JSON.stringify(deckModule)};\nimport { describeDeck } from "@liquideck/core";\nexport default describeDeck(deck);\n`,
        resolveDir: dirname(deckModule),
        loader: "js",
      }));
    },
  };
}

/**
 * Pack a deck into an installable plugin that carries its profile.
 *
 * @param options - The deck module, output directory and profile name.
 * @returns The paths written and the deck's description.
 * @throws Error when the module's default export is not a deck made by `defineDeck`.
 */
export async function packDeck(options: PackDeckOptions): Promise<PackDeckResult> {
  const stage = await stagePlugin(options.outDir, options.build ?? Math.floor(Date.now() / 1000));
  const bin = join(stage.dir, "bin");

  const deckDir = dirname(options.deckModule);
  await build({
    entryPoints: [
      { in: RUNTIME_ENTRY, out: "plugin" },
      { in: options.deckModule, out: "deck" },
      { in: DESCRIBE_MODULE, out: "describe" },
    ],
    outdir: bin,
    bundle: true,
    splitting: true,
    platform: "node",
    format: "esm",
    target: "node24",
    jsx: "automatic",
    jsxImportSource: "@liquideck/core",
    banner: { js: REQUIRE_SHIM },
    legalComments: "none",
    logLevel: "silent",
    plugins: [oneCore(deckDir), describing(options.deckModule)],
  });

  const described: unknown = await import(pathToFileURL(join(bin, DESCRIBE_FILE)).href);
  const deck: unknown = typeof described === "object" && described !== null && "default" in described ? described.default : undefined;
  if (!isDescription(deck)) {
    throw new Error(`${options.deckModule} does not default-export a deck made by defineDeck.`);
  }
  await rm(join(bin, DESCRIBE_FILE));
  // The bundled deck is imported by position: `plugin.js` loads `./deck.js` beside itself.
  await readFile(join(bin, DECK_FILE));

  const profile = profilePath(safeFileName(options.profileName));
  await writeFile(
    join(stage.dir, `${profile}.streamDeckProfile`),
    generateDeckProfile({
      deck,
      name: options.profileName,
      plugin: { uuid: PLUGIN_UUID, name: PLUGIN_NAME, version: stage.version, actionUuid: KEY_ACTION_UUID, actionName: KEY_ACTION_NAME },
    }),
  );
  await writeFile(join(stage.dir, "manifest.json"), JSON.stringify(buildManifest(stage.version, { path: profile, deviceType: deck.device.type }), null, 2));
  const pluginFile = await zipStage(stage, options.outDir);

  return { stageDir: stage.dir, pluginFile, profilePath: profile, deck };
}

/** Whether the describing entry's export is a deck's description: `describeDeck` throws for anything but a deck, so the shape is the proof. */
function isDescription(value: unknown): value is DeckDescription {
  return typeof value === "object" && value !== null && Array.isArray((value as { readonly pages?: unknown }).pages) && "device" in value;
}
