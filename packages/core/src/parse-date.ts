/**
 * Date strings at a client's boundary. A fetch parses before business
 * logic can discard an unreadable date; shapes validate the data that
 * logic returns. Parsing has no clock or local-calendar policy of its own.
 */

/**
 * Parse a client's date string before comparing, counting or returning it
 * in a source's data. An unreadable string throws so the refresh fails
 * rather than silently leaving out an item.
 *
 * Uses JavaScript's `Date` parsing rules, not a separate ISO grammar.
 * An ISO date-time with `Z` or an offset names an instant independent of
 * the process's time zone. A date-only string such as `2026-11-04` means
 * midnight UTC; a date-time without an offset means local time in the
 * process's zone. {@link days} uses the local calendar, so midnight UTC
 * can fall on the previous local day.
 *
 * @example
 * ```ts
 * const due = parseDate(task.dueDate);
 * if (within(due, days(now))) dueToday += 1;
 * ```
 *
 * @param value - What the client returned. Only strings are parsed;
 * every other value, including `null`, `undefined`, numbers and `Date`
 * objects, yields `undefined` without coercion.
 * @returns A valid `Date` for a readable string, or `undefined` for a
 * non-string value. Never an invalid `Date`.
 * @throws RangeError when a string cannot be parsed, including an empty
 * string.
 *
 * @public
 */
export function parseDate(value: unknown): Date | undefined {
  if (typeof value !== "string") return undefined;
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) throw new RangeError("parseDate needs a readable date string.");
  return date;
}
