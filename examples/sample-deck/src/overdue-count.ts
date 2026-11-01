/**
 * The overdue key: how many tasks are overdue, as a number on the key.
 *
 * The key is fed from a source at the layout; here it only says what it
 * reads, an `overdue` count, and how that reads on the key. Before the first
 * count arrives it shows `…`. Each data event replaces the count. A failure
 * keeps the last count and marks it stale, `3 (stale)`, rather than showing a
 * zero the source never delivered. A tap does nothing.
 */
import { defineButton } from "@liquideck/core";

/**
 * A button that shows the overdue count it was last fed, marked stale after
 * the source has failed.
 */
export const overdueCount = defineButton({
  accepts: { overdue: "integer" },
  initialState: { count: undefined as number | undefined, stale: false },
  onInput: (shown, event) => {
    switch (event.type) {
      case "data":
        return { count: event.data.overdue, stale: false };
      case "failure":
        return { ...shown, stale: true };
      case "tap":
        return shown;
    }
  },
  render: ({ count, stale }) => ({
    type: "text",
    text: count === undefined ? "…" : stale ? `${String(count)} (stale)` : String(count),
  }),
});
