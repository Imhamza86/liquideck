/**
 * Kept data read back by a kept source's shape: what a world keeps is plain
 * JSON, with dates as ISO 8601 strings, and the deck reads it back by the
 * shape. Expectations come from `docs/research/kept-sources.md` §3 (dates
 * are ISO 8601 strings in UTC) and §6 (data that no longer fits starts
 * from `initial`).
 *
 * @see https://www.rfc-editor.org/rfc/rfc3339
 */
import { describe, expect, it } from "vitest";

import { readKept } from "../src/kept-data.js";
import { schemaFor } from "../src/schema.js";

describe("readKept", () => {
  it("turns a date nested in an object into a Date", () => {
    const schema = schemaFor({ timer: { endsAt: "date" } });
    expect(readKept(schema, { timer: { endsAt: "2026-11-02T11:05:00.000Z" } })).toEqual({ data: { timer: { endsAt: new Date("2026-11-02T11:05:00.000Z") } } });
  });

  it("turns the date in each item of a list into a Date", () => {
    const schema = schemaFor({ ticks: [{ at: "date" }] });
    expect(readKept(schema, { ticks: [{ at: "2026-11-02T11:05:00.000Z" }, { at: "2026-11-02T11:06:00Z" }] })).toEqual({
      data: { ticks: [{ at: new Date("2026-11-02T11:05:00.000Z") }, { at: new Date("2026-11-02T11:06:00.000Z") }] },
    });
  });

  it("accepts a hand-edited date with an offset, and with no seconds", () => {
    const schema = schemaFor({ endsAt: "date" });
    expect(readKept(schema, { endsAt: "2026-11-02T12:05:00+01:00" })).toEqual({ data: { endsAt: new Date("2026-11-02T11:05:00.000Z") } });
    expect(readKept(schema, { endsAt: "2026-11-02T11:05Z" })).toEqual({ data: { endsAt: new Date("2026-11-02T11:05:00.000Z") } });
  });

  it("does not take a date with no time for a date", () => {
    const schema = schemaFor({ endsAt: "date" });
    const read = readKept(schema, { endsAt: "2026-11-02" });
    expect(read).toHaveProperty("violations");
    expect("violations" in read ? read.violations.join("; ") : "").toMatch(/\$\.endsAt: expected a date/);
  });
});
