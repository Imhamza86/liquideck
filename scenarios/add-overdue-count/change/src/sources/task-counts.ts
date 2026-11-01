/**
 * The task counts: how many tasks are overdue and how many are due today.
 *
 * This is a source, the one kind of thing in a user project that reaches the
 * outside world. It says what its data is and how to get it; the base gives
 * it a published schema, a failure shape, logging and a mock. It knows
 * nothing about keys: the layout decides which key it feeds. The fetch here
 * is a stand-in that answers with fixed counts, until a client for a real
 * task app replaces it.
 */
import { defineSource } from "@liquideck/core";

/**
 * How many tasks are overdue and how many are due today.
 */
export const taskCounts = defineSource({
  name: "task-counts",
  shape: { overdue: "integer", dueToday: "integer" },
  fetch: () => Promise.resolve({ overdue: 3, dueToday: 5 }),
});
