/**
 * Loading the user project's deck at runtime.
 *
 * The pack step bundles the user project's deck module into `deck.js`
 * beside the plugin's own script, so the running plugin finds its deck by
 * position, not by path or configuration. That file is the one piece of the
 * installed plugin that came from the user, so what it exports is checked
 * before it is trusted as a `Deck`.
 */

import type { Deck } from "@liquideck/core/next";

/**
 * Whether a value is a deck made by `defineDeck`: the frozen marker it
 * returns. The check is on shape alone, since the module may hold its own
 * copy of core; the plugin and the deck are bundled together so that they
 * do not.
 *
 * @param value - Anything, typically a module's default export.
 * @returns `true` when the value is a deck.
 */
export function isDeck(value: unknown): value is Deck {
  return typeof value === "object" && value !== null && (value as { readonly kind?: unknown }).kind === "deck";
}

/**
 * Import the deck module at a URL and return its default export as a deck.
 *
 * @param url - The module's `file:` URL, normally `deck.js` beside the
 * calling script.
 * @returns The deck the module exports.
 * @throws Error when the module has no default export or it is not a deck.
 */
export async function loadDeckModule(url: URL): Promise<Deck> {
  const loaded: unknown = await import(url.href);
  const deck: unknown = typeof loaded === "object" && loaded !== null && "default" in loaded ? loaded.default : undefined;
  if (!isDeck(deck)) {
    throw new Error(`${url.href} does not default-export a deck made by defineDeck.`);
  }
  return deck;
}
