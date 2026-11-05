/**
 * The profile layout: which slots of each profile page carry the plugin's
 * action.
 *
 * A profile is how LiquiDeck takes over a deck. The Stream Deck app only
 * places actions where a profile says, so the profile has one page per page
 * of the deck, in the deck's order, and on each the plugin's action at
 * every key of the grid, and on every dial when the deck places a dial or a
 * strip layer: the deck draws every cell, blank ones included, and a touch
 * anywhere on the strip is the deck's. Each action carries its page's name,
 * which is how the running plugin learns which page the device flipped to.
 *
 * This module decides that layout once. The plugin's profile generator
 * writes it in the app's file format, and the emulated app shows its slots,
 * so the two cannot place slots differently.
 */

import type { DeckDescription, DeviceFacts, DialNumber } from "@liquideck/core";

import type { SlotCoordinates } from "./app.js";

/**
 * One page of a deck's profile: the deck page it shows, and the slots that
 * carry the plugin's action on it.
 *
 * @public
 */
export interface ProfilePage {
  /** The deck page's name, which every action on this profile page carries in its settings. */
  readonly name: string;
  /** The keys carrying the action, row by row from the top left. */
  readonly keys: readonly SlotCoordinates[];
  /** The dials carrying the action, left to right; none for a deck with no dial and no strip layer. */
  readonly dials: readonly DialNumber[];
}

/**
 * A deck's profile, as far as the Stream Deck app places the plugin's
 * action on it.
 *
 * @public
 */
export interface ProfileLayout {
  /** The device the profile is laid out for: the deck's. */
  readonly device: DeviceFacts;
  /** One page per page of the deck, in the deck's order: a page's index here is its index in the profile. */
  readonly pages: readonly ProfilePage[];
}

/**
 * Lay out a deck's profile: one page per deck page, in the deck's order,
 * each placing the plugin's action on every key of the device's grid, and on
 * every dial when the deck places a dial or a strip layer.
 *
 * Every page, its keys and its dials are frozen, as are the layout and its
 * list of pages, and no two pages share a value, so nothing a reader does
 * to one page reaches another. `device` is the deck's own facts, passed
 * through as core gives them.
 *
 * @param deck - The deck, as {@link @liquideck/core#describeDeck} describes it.
 * @returns The profile's pages and the slots each places the plugin's action on.
 *
 * @public
 */
export function profileLayout(deck: DeckDescription): ProfileLayout {
  const { device } = deck;
  const onStrip = deck.stripLayer || deck.dials.length > 0;
  /** Every key of the grid, row by row from the top left, as fresh values for one page. */
  const keys = (): readonly SlotCoordinates[] => {
    const placed: SlotCoordinates[] = [];
    for (let row = 0; row < device.keys.rows; row += 1) {
      for (let column = 0; column < device.keys.columns; column += 1) placed.push(Object.freeze({ row, column }));
    }
    return Object.freeze(placed);
  };
  /** The dials carrying the action, as a fresh array for one page. */
  const dials = (): readonly DialNumber[] => Object.freeze(([1, 2, 3, 4, 5, 6] as const).filter((dial) => onStrip && dial <= device.dials));
  const pages = deck.pages.map((name): ProfilePage => Object.freeze({ name, keys: keys(), dials: dials() }));
  return Object.freeze({ device, pages: Object.freeze(pages) });
}
