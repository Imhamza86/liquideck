/**
 * The task counts: how many tasks are overdue and how many are due today.
 *
 * This is a source, the one kind of thing in a user project that reaches the
 * outside world. It says what its data is and how to get it, and the deck
 * refreshes it on its cadence and marks it stale when a refresh fails. It
 * knows nothing about keys: a key reads it with `view.data`. The fetch here
 * is a stand-in that answers with fixed counts, until a client for a real
 * task app replaces it.
 *
 * It declares the API key such a client needs, `tasksApiKey`, so the deck
 * fetches only once the user has stored it with
 * `pbpaste | pnpm exec liquideck-secrets set tasksApiKey`. Until then the
 * source is stale with the secret on its reading, and the overdue key says
 * which one to store. The stand-in is handed the key and ignores it.
 */
import { defineSource } from "@liquideck/core";

/**
 * How many tasks are overdue and how many are due today, fetched every 30 s
 * with the task app's API key.
 */
export const taskCounts = defineSource({
  name: "task-counts",
  cadenceMs: 30_000,
  secrets: ["tasksApiKey"],
  shape: { overdue: "integer", dueToday: "integer" },
  fetch: () => Promise.resolve({ overdue: 3, dueToday: 5 }),
});
