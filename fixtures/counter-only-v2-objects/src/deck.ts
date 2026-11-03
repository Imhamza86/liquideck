/**
 * The deck: its pages, and which key sits where on the Stream Deck + XL.
 *
 * One page with the counter on the top-left key. To move a key, change
 * where it is placed here; this is the only module that places keys.
 */
import { at, defineDeck, page } from "@liquideck/core/next";

import { counter } from "./keys/counter.js";

/**
 * The deck: the counter on the top-left key of its one page.
 */
export default defineDeck({
  device: "stream-deck-plus-xl",
  pages: [page("Home", [at(0, 0, counter())])],
});
