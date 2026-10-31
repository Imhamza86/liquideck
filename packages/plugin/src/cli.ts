#!/usr/bin/env node
/**
 * The `liquideck-plugin` command: pack a user project for the deck.
 *
 * Usage: `liquideck-plugin pack <layout-module> [--out <dir>] [--name <profile>]`
 *
 * The layout module is a path, relative to the current directory, of a module
 * whose default export is a `DeckLayout`. The command writes the installable
 * `.streamDeckPlugin` and the `.streamDeckProfile` that places the layout's
 * keys into the output directory (`dist` by default), and prints the two
 * `open` commands that install them. The profile is named after the
 * project's `package.json` unless `--name` says otherwise.
 */

import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { parseArgs } from "node:util";

import { pack } from "./pack/pack.js";

const USAGE = [
  "Usage: liquideck-plugin pack <layout-module> [--out <dir>] [--name <profile>]",
  "  layout-module: a module whose default export is a DeckLayout, e.g. src/layout.ts",
  "  --out:  where to write the plugin and profile (default: dist)",
  "  --name: the profile's name (default: the name in package.json)",
].join("\n");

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
  },
});

const [command, layoutModule] = positionals;
if (command !== "pack" || layoutModule === undefined) {
  console.error(USAGE);
  process.exit(2);
}

const result = await pack({
  layoutModule: resolve(layoutModule),
  outDir: resolve(values.out),
  profileName: values.name ?? (await projectName()) ?? "LiquiDeck",
});

console.log(`Plugin:  ${result.pluginFile}`);
console.log(`Profile: ${result.profileFile}`);
console.log("");
console.log("To put it on the deck:");
console.log(`  open "${result.pluginFile}"     # then click Install`);
console.log(`  open "${result.profileFile}"    # then click Install`);
