/**
 * The deck: which button sits on which key of the Stream Deck + XL, and which
 * source feeds which button.
 *
 * This is plain data. The simulator runs it (`pnpm run dev`), and the profile
 * generator reads the same object to place the same buttons on the real
 * deck. To move a button, change its slot here. A key that shows data names
 * its source here and nowhere else; whatever mounts the layout supplies the
 * live source, so the tests feed the same key from a mock.
 */
import { STREAM_DECK_PLUS_XL, defineLayout } from "@liquideck/core";

import { attention } from "./buttons/attention.js";
import { counter } from "./buttons/counter.js";
import { overdueCount } from "./buttons/overdue-count.js";
import { taskCounts } from "./sources/task-counts.js";
import { toggle } from "./buttons/toggle.js";

/**
 * The sample deck: the counter on the top-left key, the toggle beside it,
 * the attention key beside that, and the overdue count beside that, fed from
 * the task counts.
 */
export default defineLayout({
  device: STREAM_DECK_PLUS_XL,
  keys: [
    { slot: { row: 0, column: 0 }, button: counter },
    { slot: { row: 0, column: 1 }, button: toggle },
    { slot: { row: 0, column: 2 }, button: attention },
    { slot: { row: 0, column: 3 }, button: overdueCount, source: taskCounts },
  ],
});
