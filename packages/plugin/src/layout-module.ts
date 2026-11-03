/**
 * Loading a layout of the model being retired, for the pack that still
 * serves `examples/` and the `counter-only` fixture; a deck made by
 * `defineDeck` is loaded by `deck-module.ts`.
 *
 * The pack step bundles the user project's layout module into `layout.js`
 * beside the plugin's own script, so the running plugin finds its layout by
 * position, not by path or configuration. That file is the one piece of the
 * installed plugin that came from the user, so what it exports is checked
 * before it is trusted as a `DeckLayout`.
 */

import { isDeviceType } from "@liquideck/core";
import type { DeckLayout } from "@liquideck/core";

/**
 * Whether a value is a plain object: not `null`, not an array, not a
 * function, and not a class instance.
 */
function isPlainObject(value: unknown): value is Record<string, unknown> {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    return false;
  }
  const prototype: unknown = Object.getPrototypeOf(value);
  return prototype === Object.prototype || prototype === null;
}

/** Whether a value is a non-negative integer, as a slot coordinate must be. */
function isCoordinate(value: unknown): value is number {
  return typeof value === "number" && Number.isInteger(value) && value >= 0;
}

/** Whether a value has the shape of a key placement: a slot and a button definition. */
function isKeyPlacement(value: unknown): boolean {
  if (!isPlainObject(value)) {
    return false;
  }
  const { slot, button } = value;
  return (
    isPlainObject(slot) &&
    isCoordinate(slot["row"]) &&
    isCoordinate(slot["column"]) &&
    isPlainObject(button) &&
    "initialState" in button &&
    typeof button["onInput"] === "function" &&
    typeof button["render"] === "function"
  );
}

/**
 * Whether a value has the shape of a {@link DeckLayout}: a known device type
 * and a list of key placements.
 *
 * This checks shape, not validity: slots may still lie outside the device's
 * grid or repeat, which the adapter reports when it mounts the layout.
 *
 * @param value - Anything, typically a module's default export.
 * @returns `true` when the value can be used as a layout.
 */
export function isDeckLayout(value: unknown): value is DeckLayout {
  if (!isPlainObject(value)) {
    return false;
  }
  const { device, keys } = value;
  return typeof device === "number" && isDeviceType(device) && Array.isArray(keys) && keys.every(isKeyPlacement);
}

/**
 * Import the layout module at a URL and return its default export as a
 * layout.
 *
 * @param url - The module's `file:` URL, normally `layout.js` beside the
 * calling script.
 * @returns The layout the module exports.
 * @throws Error when the module has no default export or it is not shaped
 * like a layout.
 */
export async function loadLayoutModule(url: URL): Promise<DeckLayout> {
  const loaded: unknown = await import(url.href);
  const layout: unknown = typeof loaded === "object" && loaded !== null && "default" in loaded ? loaded.default : undefined;
  if (!isDeckLayout(layout)) {
    throw new Error(`${url.href} does not default-export a DeckLayout.`);
  }
  return layout;
}
