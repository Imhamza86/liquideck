#!/usr/bin/env node
/**
 * The `liquideck-plugin` command: pack a user project for the deck.
 *
 * Usage: `liquideck-plugin pack <deck-module> [--out <dir>] [--name <profile>]`
 *
 * The deck module is a path, relative to the current directory, of a module
 * whose default export is a deck made by `defineDeck`. The command writes
 * the installable `.streamDeckPlugin` and the `.streamDeckProfile` with one
 * page per page of the deck into the output directory (`dist` by default),
 * and prints the two `open` commands that install them. The profile is
 * named after the project's `package.json` unless `--name` says otherwise.
 *
 * A module whose default export is a `DeckLayout` of the model being
 * retired is packed by the pack that still serves `examples/` and the
 * `counter-only` fixture, and goes when they do.
 */

import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { parseArgs } from "node:util";

import { pack } from "./pack/pack.js";
import { packDeck } from "./pack/pack-deck.js";

const USAGE = [
  "Usage: liquideck-plugin pack <deck-module> [--out <dir>] [--name <profile>]",
  "  deck-module: a module whose default export is a deck made by defineDeck, e.g. src/deck.ts",
  "  --out:    where to write the plugin and profile (default: dist)",
  "  --name:   the profile's name (default: the name in package.json)",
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

/** Whether a module's source defines a deck, by the one call that makes one; a `DeckLayout` module calls `defineLayout`. */
async function definesDeck(modulePath: string): Promise<boolean> {
  const source = await readFile(modulePath, "utf8");
  return /\bdefineDeck\s*\(/.test(source) || !/\bdefineLayout\s*\(/.test(source);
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

const result = (await definesDeck(modulePath))
  ? await packDeck({ deckModule: modulePath, outDir, profileName })
  : await pack({ layoutModule: modulePath, outDir, profileName });

console.log(`Plugin:  ${result.pluginFile}`);
console.log(`Profile: ${result.profileFile}`);
console.log("");
console.log("To put it on the deck:");
console.log(`  open "${result.pluginFile}"     # then click Install`);
console.log(`  open "${result.profileFile}"    # then click Install`);
