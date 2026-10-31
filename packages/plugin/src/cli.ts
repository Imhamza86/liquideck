#!/usr/bin/env node
/**
 * The `liquideck-plugin` command: pack a user project for the deck.
 *
 * Usage: `liquideck-plugin pack <layout-module> [--out <dir>] [--name <profile>] [--device <type>]`
 *
 * The layout module is a path, relative to the current directory, of a module
 * whose default export is a `DeckLayout`. The command writes the installable
 * `.streamDeckPlugin` and the `.streamDeckProfile` that places the layout's
 * keys into the output directory (`dist` by default), and prints the two
 * `open` commands that install them. The profile is named after the
 * project's `package.json` unless `--name` says otherwise, and is for the
 * layout's device unless `--device` names another known device type, in
 * which case the device's name is added to the profile's name.
 */

import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { parseArgs } from "node:util";

import { STREAM_DECK_MOBILE, STREAM_DECK_PLUS_XL, deviceFacts, isDeviceType } from "@liquideck/core";
import type { DeviceType } from "@liquideck/core";

import { pack } from "./pack/pack.js";

const USAGE = [
  "Usage: liquideck-plugin pack <layout-module> [--out <dir>] [--name <profile>] [--device <type>]",
  "  layout-module: a module whose default export is a DeckLayout, e.g. src/layout.ts",
  "  --out:    where to write the plugin and profile (default: dist)",
  "  --name:   the profile's name (default: the name in package.json)",
  `  --device: the device type the profile is for, when not the layout's own:`,
  `            ${String(STREAM_DECK_PLUS_XL)} = ${deviceFacts(STREAM_DECK_PLUS_XL).name}, ${String(STREAM_DECK_MOBILE)} = ${deviceFacts(STREAM_DECK_MOBILE).name}`,
].join("\n");

/** The device type named on the command line, or `undefined` when none was. */
function deviceFromArg(arg: string | undefined): DeviceType | undefined {
  if (arg === undefined) {
    return undefined;
  }
  const type = Number(arg);
  if (!isDeviceType(type)) {
    console.error(`Unknown device type ${arg}.`);
    console.error(USAGE);
    process.exit(2);
  }
  return type;
}

/** The `name` from the current directory's `package.json`, if there is one. */
async function projectName(): Promise<string | undefined> {
  try {
    const manifest = JSON.parse(await readFile(resolve("package.json"), "utf8")) as { name?: unknown };
    return typeof manifest.name === "string" ? manifest.name : undefined;
  } catch {
    return undefined;
  }
}

const { values, positionals } = parseArgs({
  args: process.argv.slice(2),
  allowPositionals: true,
  options: {
    out: { type: "string", default: "dist" },
    name: { type: "string" },
    device: { type: "string" },
  },
});

const [command, layoutModule] = positionals;
if (command !== "pack" || layoutModule === undefined) {
  console.error(USAGE);
  process.exit(2);
}

const device = deviceFromArg(values.device);
const baseName = values.name ?? (await projectName()) ?? "LiquiDeck";
const profileName = device === undefined || values.name !== undefined ? baseName : `${baseName} (${deviceFacts(device).name})`;

const result = await pack({
  layoutModule: resolve(layoutModule),
  outDir: resolve(values.out),
  profileName,
  ...(device === undefined ? {} : { device }),
});

console.log(`Plugin:  ${result.pluginFile}`);
console.log(`Profile: ${result.profileFile}`);
console.log("");
console.log("To put it on the deck:");
console.log(`  open "${result.pluginFile}"     # then click Install`);
console.log(`  open "${result.profileFile}"    # then click Install`);
