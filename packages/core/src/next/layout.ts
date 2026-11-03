/**
 * Layout and the deck: where each control sits, which pages there are,
 * the dials, the strip and the style.
 *
 * Placement is by row and column from 0. Placements are plain records made
 * here and checked when the deck starts (overlaps, places off the grid,
 * unknown pages), so a mistake is reported by the deck that would run it.
 * The runtime reaches a placement's or deck's contents through
 * {@link placementsOf} and {@link deckSpec}.
 */
import { STREAM_DECK_PLUS_XL, deviceFacts } from "../device.js";
import { makeDo } from "./actions.js";
import type { Container, Dial, Key, StripLayer } from "./controls.js";
import type { Style } from "./draw/style.js";
import type { Do } from "./types.js";

/** The Stream Deck + XL's facts: a 9 × 4 grid of 144-pixel keys, six dials and a strip of six 200 × 100 slices. */
export const DEVICE = deviceFacts(STREAM_DECK_PLUS_XL);

/**
 * Where something sits on a page, by row and column from 0. Two placements
 * may not overlap, except a container over keys.
 *
 * @public
 */
export interface Placement {
  /** Tells a placement from other values. */
  readonly kind: "placement";
}

/** One control at one place. */
export interface Placed {
  readonly row: number;
  readonly column: number;
  readonly control: Key | Container;
}

const placements = new WeakMap<object, readonly Placed[]>();

/**
 * The controls a placement puts down, each at its place.
 *
 * @param placement - A placement made by `at`, `across` or `columns`.
 * @returns Each control with its row and column.
 * @throws TypeError for an object none of them made.
 */
export function placementsOf(placement: Placement): readonly Placed[] {
  const found = placements.get(placement);
  if (found === undefined) throw new TypeError("A page was given a placement that at, across or columns did not make.");
  return found;
}

function placement(placed: readonly Placed[]): Placement {
  const made: Placement = Object.freeze({ kind: "placement" });
  placements.set(made, Object.freeze(placed));
  return made;
}

/**
 * One key or container at a row and column.
 *
 * @param row - The row, from 0 at the top.
 * @param column - The column, from 0 at the left.
 * @param control - What sits there; a container covers its area from here.
 * @returns The placement.
 *
 * @public
 */
export function at(row: number, column: number, control: Key | Container): Placement {
  return placement([{ row, column, control }]);
}

/**
 * Keys left to right from a row and column.
 *
 * @param row - The row.
 * @param column - The first key's column.
 * @param keys - The keys, left to right.
 * @returns The placement.
 *
 * @public
 */
export function across(row: number, column: number, keys: readonly Key[]): Placement {
  return placement(keys.map((control, index) => ({ row, column: column + index, control })));
}

/**
 * Columns of keys, each top to bottom, side by side from a row and column.
 *
 * @param row - The top row.
 * @param column - The first column's column.
 * @param keys - Each column's keys, top to bottom.
 * @returns The placement.
 *
 * @public
 */
export function columns(row: number, column: number, keys: readonly (readonly Key[])[]): Placement {
  return placement(keys.flatMap((each, across) => each.map((control, down) => ({ row: row + down, column: column + across, control }))));
}

/**
 * A page: what is placed on it. On the device it is a page of the profile,
 * so the swipe flips it.
 *
 * @typeParam Name - The page's name.
 *
 * @public
 */
export interface Page<Name extends string = string> {
  /** The page's name, as `showPage` and `view.page` give it. */
  readonly name: Name;
}

const pages = new WeakMap<object, readonly Placement[]>();

/**
 * The placements on a page.
 *
 * @param page - A page made by `page`.
 * @returns Its placements, as given.
 */
export function pagePlacements(page: Page): readonly Placement[] {
  const found = pages.get(page);
  if (found === undefined) throw new TypeError(`The page ${JSON.stringify(page.name)} was not made by page(...).`);
  return found;
}

/**
 * Make a page.
 *
 * @param name - Its name.
 * @param placed - What is placed on it.
 * @returns The page.
 *
 * @public
 */
export function page<const Name extends string>(name: Name, placed: readonly Placement[]): Page<Name> {
  const made: Page<Name> = Object.freeze({ name });
  pages.set(made, Object.freeze([...placed]));
  return made;
}

/**
 * Show a page, by name. A name no page has is refused when the deck starts
 * (or, from a press that is a function, when it is pressed).
 *
 * @param name - The page's name.
 * @returns The `Do` that shows it.
 *
 * @public
 */
export function showPage(name: string): Do {
  return makeDo({ kind: "page", page: name }, "showPage", name, true);
}

/**
 * The dials by number, 1 to 6, left to right.
 *
 * @public
 */
export type DialNumber = 1 | 2 | 3 | 4 | 5 | 6;

/**
 * What a deck is made of.
 *
 * @public
 */
export interface DeckSpec {
  /** The device the deck is for. */
  readonly device: "stream-deck-plus-xl";
  /** Its pages; the names are unique. */
  readonly pages: readonly Page[];
  /** The page the deck starts on, from the deck clock when it mounts. The first, when left out. */
  start?(now: Date): string;
  /** The dials by number, 1 to 6, left to right; the same on every page. */
  readonly dials?: Partial<Record<DialNumber, Dial>>;
  /** The layer over the whole strip. */
  readonly strip?: StripLayer;
  /** How the deck restyles every finished tree. */
  readonly style?: Style;
}

/**
 * A deck, made by {@link defineDeck}, to mount on a surface.
 *
 * @public
 */
export interface Deck {
  /** Tells a deck from other values. */
  readonly kind: "deck";
}

const decks = new WeakMap<object, DeckSpec>();

/**
 * What a deck is made of.
 *
 * @param deck - A deck made by `defineDeck`.
 * @returns Its spec.
 */
export function deckSpec(deck: Deck): DeckSpec {
  const found = decks.get(deck);
  if (found === undefined) throw new TypeError("This deck was not made by defineDeck(...).");
  return found;
}

/**
 * Define the deck.
 *
 * @param spec - The device, pages, start page, dials, strip layer and style.
 * @returns The deck. It is checked when it starts, not here.
 *
 * @public
 */
export function defineDeck(spec: DeckSpec): Deck {
  const made: Deck = Object.freeze({ kind: "deck" });
  decks.set(made, spec);
  return made;
}

/**
 * A number moved by dial ticks, `by` a tick, kept within `min` and `max`,
 * or wrapping round.
 *
 * @param value - Where it is now.
 * @param ticks - How far the dial turned.
 * @param range - The step, the bounds, and whether it wraps.
 * @returns The new value.
 *
 * @public
 */
export function step(value: number, ticks: number, range: { readonly by: number; readonly min: number; readonly max: number; readonly wrap?: boolean }): number {
  const next = value + ticks * range.by;
  if (range.wrap !== true) return Math.min(range.max, Math.max(range.min, next));
  const span = range.max - range.min;
  return span <= 0 ? range.min : range.min + ((((next - range.min) % span) + span) % span);
}
