/**
 * The dev server: the simulator's page served for a user project's deck.
 *
 * A Vite dev server rooted at the simulator's own compiled page, with
 * `liquideck:deck` aliased to the project's deck module so the page's
 * bootstrap can import it. Vite serves the project's TypeScript and JSX
 * directly, so a change to a key or the deck reloads the page. It also answers
 * the page's requests for the secrets the deck's sources declare, from
 * the user's store (see `dev-secrets.ts`).
 *
 * It listens on the loopback interface only, never on the network, because
 * its secrets route answers whoever reaches it. A secret's value exists
 * only in the body of the response to the page's request for it: it is
 * never written into the page, into a module Vite serves or caches, or into
 * any file.
 */

import { dirname } from "node:path";
import { fileURLToPath } from "node:url";
import type { SecretStore } from "@liquideck/core";
import { createServer, searchForWorkspaceRoot } from "vite";
import type { ViteDevServer } from "vite";

import { secretsRoute } from "./dev-secrets.js";
import { PAGE_HTML } from "./page/html.js";

/**
 * The compiled page directory, where `main.js` lives. Written from the
 * package root, so it is the same directory whether this module runs
 * compiled from `dist/` or from `src/` in a test.
 */
const pageRoot = fileURLToPath(new URL("../dist/page/", import.meta.url));

/** This package's directory, which the page imports the library from. */
const packageRoot = fileURLToPath(new URL("../", import.meta.url));

/**
 * What the dev server serves.
 */
export interface DevServerOptions {
  /** Absolute path of the user project's deck module: one whose default export is a `Deck`. */
  readonly deckModule: string;
  /** The user's secret store, which the page's sources read through the server. */
  readonly secretStore: SecretStore;
  /** Whether to open the page in the browser once the server listens. */
  readonly open: boolean;
  /** The port to listen on; Vite's default when absent, and `0` for any free one. */
  readonly port?: number;
}

/**
 * Start the dev server for a deck module.
 *
 * @param options - The deck module, the secret store, and whether to open
 * the browser.
 * @returns The listening server.
 */
export async function startDevServer(options: DevServerOptions): Promise<ViteDevServer> {
  const server = await createServer({
    configFile: false,
    root: pageRoot,
    appType: "custom",
    logLevel: options.open ? "info" : "silent",
    resolve: { alias: { "liquideck:deck": options.deckModule } },
    server: {
      // Loopback only, with Vite's host check left on (no `allowedHosts: true`,
      // no HTTPS): it is what refuses a rebound host the secrets route would not.
      host: "localhost",
      ...(options.port === undefined ? {} : { port: options.port }),
      open: options.open,
      fs: { allow: [pageRoot, packageRoot, dirname(options.deckModule), searchForWorkspaceRoot(process.cwd())] },
    },
  });

  server.middlewares.use(secretsRoute(options.secretStore));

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
  return server;
}
