/**
 * Small things the runtime's unit tests share: a one-text tree, a deck of
 * one page, and a secret store written for the test.
 */
import type { Deck, Key, Node, Placement, SecretStore } from "../../../src/next/index.js";
import { action, at, defineActions, defineDeck, page } from "../../../src/next/index.js";

/** A tree that shows one string, so a test can read what a control shows from `texts`. */
export const label = (text: string): Node => ({ type: "text", x: 72, y: 72, children: [text] });

/** A deck of one page, `p`, with the given placements. */
export const onePage = (...placements: readonly Placement[]): Deck => defineDeck({ device: "stream-deck-plus-xl", pages: [page("p", placements)] });

/** A deck of one page with one key at 0,0. */
export const oneKey = (control: Key): Deck => onePage(at(0, 0, control));

/** Monday 2 November 2026, 10:40 local time: on the beat. */
export const MONDAY = new Date("2026-11-02T10:40");

/** A store holding the given values, written for the test. */
export function storeWith(values: Readonly<Record<string, string>>): SecretStore {
  return { read: (name) => Promise.resolve(values[name]), howToStore: (name) => `Store ${name} first.` };
}

/** An action that only records: opening an app by bundle id, as a deck's launcher would. */
export const { openApp } = defineActions({ openApp: action<string>(() => undefined) });
