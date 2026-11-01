/**
 * The overdue key: how many tasks are overdue, as a number on the key.
 *
 * The key is fed from a source at the layout; here it only says what it
 * reads, an `overdue` count, and how that reads on the key. Before the first
 * count arrives it shows `…`. Each count replaces the last. While the source
 * has stopped delivering, the deck keeps the last count and the key shows it
 * as `3 (stale)`, never a zero the source never delivered. A tap does
 * nothing.
 */
import { defineButton } from "@liquideck/core";

/**
 * A button that shows the overdue count it was last fed, marked stale while
 * the count is no longer current.
 */
export const overdueCount = defineButton({
  accepts: { overdue: "integer" },
  initialState: undefined as number | undefined,
  onInput: (count, event) => (event.type === "data" ? event.data.overdue : count),
  render: (count, { stale }) => ({
    type: "text",
    text: count === undefined ? "…" : stale ? `${String(count)} (stale)` : String(count),
  }),
});
