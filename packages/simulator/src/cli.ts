#!/usr/bin/env node
/**
 * The `liquideck-simulator` command: serve the simulator for a user project.
 *
 * Usage: `liquideck-simulator <deck-module>`, where the argument is the
 * path, relative to the current directory, of a module whose default export
 * is a `Deck`, from `defineDeck`. The command starts the dev server for that module with
 * the user's own secret store (see `dev-server.ts`) and opens the browser.
 */

import { resolve } from "node:path";
import { userSecrets } from "@liquideck/secrets";

import { startDevServer } from "./dev-server.js";

/**
 * The deck module path from the command line, or `undefined` when the
 * command was called without one.
 */
function deckModuleFromArgs(args: readonly string[]): string | undefined {
  const [first] = args;
  return first === undefined || first.startsWith("-") ? undefined : resolve(first);
}

const deckModule = deckModuleFromArgs(process.argv.slice(2));
if (deckModule === undefined) {
  console.error("Usage: liquideck-simulator <deck-module>");
  console.error("  deck-module: a module whose default export is a Deck, e.g. src/deck.ts");
  process.exit(2);
}

const server = await startDevServer({ deckModule, secretStore: userSecrets, open: true });
server.printUrls();
