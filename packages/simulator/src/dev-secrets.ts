/**
 * Secrets on the dev run: how the page's sources get what the user stored.
 *
 * On the dev run the layout's own sources run in the browser, and a browser
 * cannot read the user's secret store, which is a file outside every
 * project. So the dev server reads the store and the page asks it, one
 * secret per request, on every refresh, as the deck reads the store itself.
 * The two halves live here together because they are one route: the
 * server's middleware ({@link secretsRoute}) and the page's store
 * ({@link devServerSecrets}).
 *
 * The route answers only the page itself: a request must be a GET the
 * browser marks as coming from the same origin, so another site open in
 * the browser, or another local dev server, cannot read a secret through
 * it. That mark alone is not enough: a page on a host name its owner points
 * at this machine (DNS rebinding) is same-origin to the browser too. Such
 * a request names that host in its `Host` header, and Vite's host check
 * refuses it before any middleware the server adds runs, this route
 * included. So the route must stay behind that check: on a Vite server
 * whose `allowedHosts` is not `true` and that is not served over HTTPS,
 * where Vite skips it. `dev-server.test.ts` proves the refusal. A process
 * on the machine needs no route to read the user's files, so the route
 * opens nothing the store did not.
 */

import type { IncomingMessage, ServerResponse } from "node:http";

import type { SecretStore } from "@liquideck/core";

/** Where the page asks for a secret: this path, then the secret's name. */
const SECRETS_PATH = "/__liquideck/secrets/";

/**
 * What a secret's name may be on the route: core's rule, letters and
 * digits starting with a letter, so no name can reach outside the store.
 */
const SECRET_NAME = /^[A-Za-z][A-Za-z0-9]{0,63}$/;

/**
 * The dev server's half: middleware answering the page's requests for a
 * secret from the user's store. A stored value is the body of a 200; a
 * secret not stored is a 404 whose body is the store's sentence on how to
 * store it; anything not for this route is passed on.
 *
 * @param store - The user's secret store.
 * @returns Connect-style middleware for the dev server.
 */
export function secretsRoute(store: SecretStore): (request: IncomingMessage, response: ServerResponse, next: () => void) => void {
  return (request, response, next) => {
    const url = request.url ?? "";
    if (!url.startsWith(SECRETS_PATH)) {
      next();
      return;
    }
    const name = decodeURIComponent(url.slice(SECRETS_PATH.length));
    response.setHeader("Cache-Control", "no-store");
    response.setHeader("Content-Type", "text/plain; charset=utf-8");
    if (request.method !== "GET" || request.headers["sec-fetch-site"] !== "same-origin") {
      response.statusCode = 403;
      response.end("The simulator's page alone may ask for a secret.");
      return;
    }
    if (!SECRET_NAME.test(name)) {
      response.statusCode = 400;
      response.end(`${JSON.stringify(name)} is not a secret's name.`);
      return;
    }
    store.read(name).then(
      (value) => {
        if (value === undefined) {
          response.statusCode = 404;
          response.end(store.howToStore(name));
        } else {
          response.end(value);
        }
      },
      (error: unknown) => {
        response.statusCode = 500;
        response.end(error instanceof Error ? error.message : String(error));
      },
    );
  };
}

/**
 * A store with nothing in it, for a run that must not touch the user's own:
 * every secret reads as not stored, so a deck shows what it shows when a
 * secret is missing. It reads no file and no environment, and its
 * `howToStore` says why nothing is there rather than how to store it.
 */
export const noSecrets: SecretStore = {
  read: () => Promise.resolve(undefined),
  howToStore: () => "The simulator was started with --no-secrets, so no secret is stored for this run.",
};

/**
 * The page's half: a store that asks the dev server for each secret.
 *
 * @param ask - How the page makes a request; the browser's `fetch` unless
 * a test hands in its own.
 * @returns The store the dev run's sources read.
 */
export function devServerSecrets(ask: (url: string) => Promise<Response> = (url) => fetch(url)): SecretStore {
  /** The server's sentence on how to store each secret it last said was missing. */
  const howTo = new Map<string, string>();
  return {
    read: async (name) => {
      const response = await ask(`${SECRETS_PATH}${encodeURIComponent(name)}`);
      const body = await response.text();
      if (response.status === 404) {
        howTo.set(name, body);
        return undefined;
      }
      if (!response.ok) {
        throw new Error(`the dev server could not read it: ${body}`);
      }
      return body;
    },
    howToStore: (name) => howTo.get(name) ?? "",
  };
}
