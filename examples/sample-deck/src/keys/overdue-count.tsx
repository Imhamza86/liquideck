/**
 * The overdue key: how many tasks are overdue, as a number on the key.
 *
 * The key reads the task counts and draws the overdue one as words fitted
 * to the key. Before the first count arrives it shows `…`. Each count
 * replaces the last. When the source stops answering, the deck keeps the
 * last count it had and marks it stale, and the key shows it as
 * `3 (stale)`, never a zero the source never delivered. While the task
 * app's API key is not stored, the key says which secret to store
 * (`store tasksApiKey`), so a person can tell a missing key from an app
 * that stopped answering. A tap does nothing.
 */
import { Words, key } from "@liquideck/core";
import type { Key } from "@liquideck/core";

import { taskCounts } from "../sources/task-counts.js";

/**
 * A key that shows the last overdue count, marked stale while it is no
 * longer current, or the secret to store while one is missing.
 */
export function overdueCount(): Key {
  return key({
    read: (view) => view.data(taskCounts),
    show: ({ value, stale, missingSecret }) => {
      if (missingSecret !== undefined) {
        return <Words text={`store ${missingSecret.name}`} />;
      }
      if (value === undefined) {
        return <Words text="…" />;
      }
      const count = String(value.overdue);
      return <Words text={stale ? `${count} (stale)` : count} />;
    },
  });
}
