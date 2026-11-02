#!/usr/bin/env node
/**
 * The `liquideck-simulator` command: serve the simulator for a user project.
 *
 * Usage: `liquideck-simulator <layout-module>`, where the argument is the
 * path, relative to the current directory, of a module whose default export
 * is a `DeckLayout`. The command starts the dev server for that module with
 * the user's own secret store (see `dev-server.ts`) and opens the browser.
 */

import { resolve } from "node:path";
import { userSecrets } from "@liquideck/secrets";

import { startDevServer } from "./dev-server.js";

/**
 * The layout module path from the command line, or `undefined` when the
 * command was called without one.
 */
function layoutModuleFromArgs(args: readonly string[]): string | undefined {
  const [first] = args;
  return first === undefined || first.startsWith("-") ? undefined : resolve(first);
}

const layoutModule = layoutModuleFromArgs(process.argv.slice(2));
if (layoutModule === undefined) {
  console.error("Usage: liquideck-simulator <layout-module>");
  console.error("  layout-module: a module whose default export is a DeckLayout, e.g. src/layout.ts");
  process.exit(2);
}

const server = await startDevServer({ layoutModule, secretStore: userSecrets, open: true });
server.printUrls();
