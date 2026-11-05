#!/usr/bin/env node
/**
 * The `liquideck-plugin` command: pack a user project for the deck.
 *
 * Usage: `liquideck-plugin pack <deck-module> [--out <dir>] [--name <profile>]`
 *
 * The deck module is a path, relative to the current directory, of a module
 * whose default export is a deck made by `defineDeck`. The command writes
 * the installable `.streamDeckPlugin` into the output directory (`dist` by
 * default) and prints the one `open` command that installs it. The plugin
 * carries the deck's profile, with one page per page of the deck, and the
 * app installs the profile with the plugin. The profile is named after the
 * project's `package.json` unless `--name` says otherwise.
 */

import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { parseArgs } from "node:util";

import { packDeck } from "./pack/pack-deck.js";

const USAGE = [
  "Usage: liquideck-plugin pack <deck-module> [--out <dir>] [--name <profile>]",
  "  deck-module: a module whose default export is a deck made by defineDeck, e.g. src/deck.ts",
  "  --out:    where to write the plugin (default: dist)",
  "  --name:   the name of the profile the plugin installs (default: the name in package.json)",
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

const [command, deckModule] = positionals;
if (command !== "pack" || deckModule === undefined) {
  console.error(USAGE);
  process.exit(2);
}

const profileName = values.name ?? (await projectName()) ?? "LiquiDeck";
const modulePath = resolve(deckModule);
const outDir = resolve(values.out);

const result = await packDeck({ deckModule: modulePath, outDir, profileName });

console.log(`Plugin:  ${result.pluginFile}`);
console.log(`Profile: ${profileName} (installs with the plugin)`);
console.log("");
console.log("To put it on the deck:");
console.log(`  open "${result.pluginFile}"    # then click Install`);
