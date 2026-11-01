/**
 * The OmniFocus counts: how many tasks are past due, due today and due soon.
 *
 * This is a source, the one kind of thing in a user project that reaches the
 * outside world. It says what its data is and how to get it; the base gives
 * it a published schema, a failure shape, logging and a mock. It knows
 * nothing about keys: the layout decides which keys it feeds. The fetch here
 * is a stand-in that answers with fixed counts, until a client for the real
 * OmniFocus replaces it.
 */
import { defineSource } from "@liquideck/core";

/**
 * How many tasks are past due, due today and due soon.
 */
export const omnifocusCounts = defineSource({
  name: "omnifocus-counts",
  shape: { pastDue: "integer", dueToday: "integer", dueSoon: "integer" },
  fetch: () => Promise.resolve({ pastDue: 3, dueToday: 0, dueSoon: 7 }),
});
