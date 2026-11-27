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
 * It listens on loopback and privately opens a launch URL for the user.
 * The URL's fragment carries the secret route's credential, which stays
 * out of HTTP URLs and Vite's served page and modules.
 */

import { randomBytes } from "node:crypto";
import { dirname } from "node:path";
import { fileURLToPath } from "node:url";
import type { SecretStore } from "@liquideck/core";
import { createServer, searchForWorkspaceRoot } from "vite";
import type { ViteDevServer } from "vite";

import { secretsRoute } from "./dev-secrets.js";
import { PAGE_HTML } from "./page/html.js";
import { PREVIEW_FIELD } from "./preview-protocol.js";
import { privateStoreFiles } from "./private-store-files.js";

/**
 * The compiled page directory, where `main.js` lives. Written from the
 * package root, so it is the same directory whether this module runs
 * compiled from `dist/` or from `src/` in a test.
 */
const pageRoot = fileURLToPath(new URL("../dist/page/", import.meta.url));

/** This package's directory, which the page imports the library from. */
const packageRoot = fileURLToPath(new URL("../", import.meta.url));

/**
 * What the dev server serves and how a preview tab receives access.
 * @internal
 */
export interface DevServerOptions {
  /** Absolute path of the user project's deck module: one whose default export is a `Deck`. */
  readonly deckModule: string;
  /** The user's secret store, which the page's sources read through the server. */
  readonly secretStore: SecretStore;
  /** Private navigation for the launcher's tab, or `false` for a headless run. */
  readonly open: false | ((url: URL) => Promise<void>);
  /** The port to listen on; Vite's default when absent, and `0` for any free one. */
  readonly port?: number;
}

/**
 * Start the dev server for a deck module.
 *
 * @param options - The deck module, the secret store, and whether to open
 * the browser.
 * @returns The listening server.
 * @internal
 */
export async function startDevServer(options: DevServerOptions): Promise<ViteDevServer> {
  const credential = randomBytes(32).toString("hex");
  const project = dirname(options.deckModule);
  const server = await createServer({
    configFile: false,
    root: pageRoot,
    appType: "custom",
    publicDir: false,
    logLevel: options.open ? "info" : "silent",
    plugins: [privateStoreFiles(process.env["HOME"])],
    resolve: { alias: { "liquideck:deck": options.deckModule } },
    server: {
      // Loopback only, with Vite's host check left on (no `allowedHosts: true`,
      // no HTTPS): it is what refuses a rebound host the secrets route would not.
      // The browser must use the same address, even when another process listens on IPv6.
      host: "127.0.0.1",
      ...(options.port === undefined ? {} : { port: options.port }),
      fs: { allow: [pageRoot, packageRoot, project, searchForWorkspaceRoot(project)] },
    },
  });

  server.middlewares.use(secretsRoute(options.secretStore, credential));

  // With `appType: "custom"` Vite serves no HTML itself; `/` is this page.
  server.middlewares.use((request, response, next) => {
    if (request.url !== "/" && request.url !== "/index.html") {
      next();
      return;
    }
    server.transformIndexHtml("/", PAGE_HTML).then(
      (html) => {
        response.setHeader("Content-Type", "text/html");
        response.setHeader("Referrer-Policy", "no-referrer");
        response.setHeader("Content-Security-Policy", "frame-ancestors 'none'");
        response.end(html);
      },
      (error: unknown) => {
        next(error);
      },
    );
  });

  try {
    await server.listen();
    if (options.open !== false) {
      const local = server.resolvedUrls?.local[0];
      if (local === undefined) {
        throw new Error("The simulator has no loopback preview URL.");
      }
      const url = new URL(local);
      url.hash = new URLSearchParams({ [PREVIEW_FIELD]: credential }).toString();
      await options.open(url);
    }
    return server;
  } catch (error: unknown) {
    await server.close();
    throw error;
  }
}
