/** The browser side of secret delivery, including the tab's authority across reloads. */

import type { SecretStore } from "@liquideck/core";

import { PREVIEW_FIELD, SECRETS_PATH } from "../preview-protocol.js";

/** Session storage scopes a launch credential to this origin and browsing session. */
const STORAGE_KEY = "liquideck:preview";

/** A 256-bit credential encoded in lowercase hexadecimal. */
const LAUNCH_CREDENTIAL = /^[a-f0-9]{64}$/;

/**
 * Load the credential delivered in the launch URL's fragment, which the
 * browser keeps out of HTTP. Remove it from the address bar and keep it
 * in the tab's session storage so an ordinary or Vite-triggered reload
 * can still read secrets. A preview without a credential can still draw
 * the deck and use the explicitly empty store.
 *
 * @param url - The current page URL.
 * @param storage - The tab's session storage.
 * @param replaceUrl - Replace the current history entry without navigating.
 * @internal
 */
export function previewCredential(url: URL, storage: Pick<Storage, "getItem" | "setItem">, replaceUrl: (url: URL) => void): string | undefined {
  const supplied = new URLSearchParams(url.hash.slice(1)).get(PREVIEW_FIELD);
  if (supplied !== null && LAUNCH_CREDENTIAL.test(supplied)) {
    const clean = new URL(url);
    clean.hash = "";
    replaceUrl(clean);
    storage.setItem(STORAGE_KEY, supplied);
    return supplied;
  }
  return storage.getItem(STORAGE_KEY) ?? undefined;
}

/**
 * Ask the live dev server each time a source or action reads the store. The
 * browser sends the credential explicitly to this origin's secret route,
 * so another server listening on a different loopback port gets no cookie
 * or other automatically attached credential.
 *
 * @param credential - Authority delivered to this tab by the simulator launch.
 * @param ask - The browser's fetch, replaceable when testing the protocol.
 * @internal
 */
export function devServerSecrets(credential: string | undefined, ask: (path: string, options: RequestInit) => Promise<Response> = fetch): SecretStore {
  /** How the server last said to store a missing secret, by name. */
  const howTo = new Map<string, string>();
  return {
    read: async (name) => {
      const response = await ask(`${SECRETS_PATH}${encodeURIComponent(name)}`, {
        ...(credential === undefined ? {} : { headers: { Authorization: `Bearer ${credential}` } }),
        cache: "no-store",
        credentials: "omit",
        mode: "same-origin",
        redirect: "error",
      });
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
