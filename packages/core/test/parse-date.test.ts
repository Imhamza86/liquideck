/**
 * A client's date string crosses the boundary before a fetch counts or
 * filters. The contract in docs/date-parsing.md gives a valid Date or no
 * date, and an unreadable string fails the refresh rather than disappearing.
 */
import { afterAll, beforeAll, describe, expect, expectTypeOf, it } from "vitest";

import { days, parseDate, within } from "../src/index.js";

/** The caller's zone is restored so these cases own only their local calendar. */
let zoneBefore: string | undefined;

beforeAll(() => {
  zoneBefore = process.env["TZ"];
  process.env["TZ"] = "America/New_York";
  expect(new Date(2026, 10, 4).getTimezoneOffset()).toBe(300);
});

afterAll(() => {
  if (zoneBefore === undefined) delete process.env["TZ"];
  else process.env["TZ"] = zoneBefore;
});

describe("parseDate at a client's string boundary", () => {
  it("returns a Date for an instant written in UTC or with an offset", () => {
    expect(parseDate("2026-11-04T15:00:00.000Z")).toEqual(new Date("2026-11-04T15:00:00.000Z"));
    expect(parseDate("2026-11-04T10:00:00-05:00")).toEqual(new Date("2026-11-04T15:00:00.000Z"));
    expectTypeOf(parseDate("2026-11-04")).toEqualTypeOf<Date | undefined>();
  });

  it.each([null, undefined, 0, 1_700_000_000_000, false, {}, new Date(0)])("returns no date for a non-string value: %s", (value) => {
    expect(parseDate(value)).toBeUndefined();
  });

  it.each(["", "not a date"])("refuses an unreadable string instead of returning an invalid or missing Date: %s", (value) => {
    expect(() => parseDate(value)).toThrow(RangeError);
  });

  it("reads a date-only string as midnight UTC, which is the previous local calendar day", () => {
    const due = parseDate("2026-11-04");
    expect(due).toEqual(new Date("2026-11-04T00:00:00.000Z"));
    expect(within(due, days(new Date("2026-11-03T12:00:00-05:00")))).toBe(true);
    expect(within(due, days(new Date("2026-11-04T12:00:00-05:00")))).toBe(false);
  });

  it("reads a date-time with no offset in the process's local zone", () => {
    expect(parseDate("2026-11-04T10:00:00")).toEqual(new Date("2026-11-04T15:00:00.000Z"));
  });
});
