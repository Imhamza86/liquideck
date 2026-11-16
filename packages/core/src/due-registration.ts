/** Registration validation shared by mounted decks and framework test serving, without discovering data. */
import { deckSpec, type Deck } from "./layout.js";
import { sourceInternals } from "./source.js";
import type { KeptSource, Source } from "./types.js";

/**
 * Refuse an encountered obligation absent from the deck's explicit loading list.
 * @internal
 */
export function assertListedDue(listed: readonly KeptSource<unknown>[], source: Source<unknown>): void {
  const definition = sourceInternals(source);
  if (definition.kind === "kept" && definition.due !== undefined && !listed.some(entry => entry === source)) {
    throw new Error(`${source.name} has due work but is not listed in the deck's dueSources.`);
  }
}

/**
 * Framework integration check that a source with a due obligation belongs to
 * the deck. Checks registration only; does not load or claim the source.
 * Deck authors register obligations with `DeckSpec.dueSources` instead.
 *
 * @param deck - The deck whose framework adapter encounters the source.
 * @param source - The source being served, read or changed.
 * @throws Error when a due source is absent from the deck's dueSources.
 *
 * @public
 */
export function assertDueSourceRegistration(deck: Deck, source: Source<unknown>): void {
  assertListedDue(deckSpec(deck).dueSources ?? [], source);
}
