#!/usr/bin/env node
/**
 * The `liquideck-simulator` command: serve the simulator for a user project.
 *
 * Usage: `liquideck-simulator <layout-module>`, where the argument is the
 * path, relative to the current directory, of a module whose default export
 * is a `DeckLayout`. The command starts a Vite dev server rooted at the
 * simulator's own compiled page, aliases `liquideck:layout` to that module so
 * the page's bootstrap can import it, and opens the browser. Vite serves the
 * project's TypeScript directly, so a change to a button or the layout
 * reloads the page.
 */

import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { createServer, searchForWorkspaceRoot } from "vite";

import { PAGE_HTML } from "./page/html.js";

/** The compiled page directory: where `main.js` lives. */
const pageRoot = fileURLToPath(new URL("./page/", import.meta.url));

/** This package's directory, which the page imports the library from. */
const packageRoot = fileURLToPath(new URL("../", import.meta.url));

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

const server = await createServer({
  configFile: false,
  root: pageRoot,
  appType: "custom",
  resolve: { alias: { "liquideck:layout": layoutModule } },
  server: {
    open: true,
    fs: { allow: [pageRoot, packageRoot, dirname(layoutModule), searchForWorkspaceRoot(process.cwd())] },
  },
});

// With `appType: "custom"` Vite serves no HTML itself; `/` is this page.
server.middlewares.use((request, response, next) => {
  if (request.url !== "/" && request.url !== "/index.html") {
    next();
    return;
  }
  server.transformIndexHtml("/", PAGE_HTML).then(
    (html) => {
      response.setHeader("Content-Type", "text/html");
      response.end(html);
    },
    (error: unknown) => {
      next(error);
    },
  );
});

await server.listen();
server.printUrls();
