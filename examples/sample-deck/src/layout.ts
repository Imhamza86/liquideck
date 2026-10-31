/**
 * The deck: which button sits on which key of the Stream Deck + XL.
 *
 * This is plain data. The simulator runs it (`pnpm run dev`), and the profile
 * generator reads the same object to place the same buttons on the real
 * deck. To move a button, change its slot here.
 */
import { STREAM_DECK_PLUS_XL, defineLayout } from "@liquideck/core";

import { attention } from "./attention.js";
import { counter } from "./counter.js";
import { toggle } from "./toggle.js";

/**
 * The sample deck: the counter on the top-left key, the toggle beside it,
 * and the attention key beside that.
 */
export default defineLayout({
  device: STREAM_DECK_PLUS_XL,
  keys: [
    { slot: { row: 0, column: 0 }, button: counter },
    { slot: { row: 0, column: 1 }, button: toggle },
    { slot: { row: 0, column: 2 }, button: attention },
  ],
});
