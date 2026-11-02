/**
 * A key test reads as data in and keys out. `startHeadlessDeck` mounts a
 * layout and starts it: the data each source serves is paired with the source
 * by `serving`, every source is refreshed once, and the deck resolves once what
 * that refresh brought has reached the keys. A source named in `failing` has failed
 * its first refresh, so its keys show what they show before any data, and
 * `deck.source` hands back the mock the deck made, to fail or serve anew.
 * Data of the wrong shape is a compile error, data the schema refuses is
 * refused at mount, and so is a source named twice or two ways.
 */
import { STREAM_DECK_PLUS_XL, defineDataButton, defineLayout, defineSource } from "@liquideck/core";
import { describe, expect, expectTypeOf, it } from "vitest";

import { createHeadlessDeck, createStandIns, mockSource, serving, startHeadlessDeck } from "../src/index.js";
import type { MockSource } from "../src/index.js";

/** A client serving one count; nothing here reaches its fetch. */
const taskCounts = defineSource({
  name: "task-counts",
  shape: { overdue: "integer" },
  cadenceMs: 60_000,
  fetch: () => Promise.reject(new Error("the real client is never reached here")),
});

/** A second client the layout never names. */
const calendar = defineSource({
  name: "calendar",
  shape: { meetings: "integer" },
  fetch: () => Promise.resolve({ meetings: 2 }),
});

/** The overdue count as a ring, `…` before any data, with `(stale)` in the label once the data is stale. */
const overdueRing = defineDataButton({
  accepts: { overdue: "integer" },
  render: (counts, { stale }) => ({
    type: "ring",
    color: "#ff3b30",
    text: counts === undefined ? "…" : String(counts.overdue),
    label: stale ? "overdue (stale)" : "overdue",
    glow: counts === undefined ? 0 : 1,
  }),
});

const layout = defineLayout({
  device: STREAM_DECK_PLUS_XL,
  keys: [{ slot: { row: 0, column: 0 }, button: overdueRing, source: taskCounts }],
});

describe("startHeadlessDeck", () => {
  it("resolves with the first refresh's data already on the key, with no advance", async () => {
    const deck = await startHeadlessDeck(layout, { data: [serving(taskCounts, { overdue: 4 })] });

    expect(deck.key(overdueRing).rendered("ring")).toEqual({ type: "ring", color: "#ff3b30", text: "4", label: "overdue", glow: 1 });
    // The look at mount, then one refresh's: the deck refreshed once on starting.
    expect(deck.key(overdueRing).renders.map((render) => (render.type === "ring" ? render.text : render.type))).toEqual(["…", "4"]);
    // The scheduler drew it too: the frame on the key is the data's.
    expect(deck.key(overdueRing).frames.at(-1)).toMatchObject({ text: "4" });
  });

  it("has refreshed nothing when only mounted, which is why a key test starts the deck", () => {
    const deck = createHeadlessDeck(layout, { data: [serving(taskCounts, { overdue: 4 })] });

    expect(deck.key(overdueRing).renders).toEqual([{ type: "ring", color: "#ff3b30", text: "…", label: "overdue", glow: 0 }]);
  });

  it("refreshes again at the source's cadence, not before", async () => {
    const deck = await startHeadlessDeck(layout, { data: [serving(taskCounts, { overdue: 4 })] });

    await deck.advance(taskCounts.cadenceMs - 1);
    expect(deck.key(overdueRing).renders).toHaveLength(2);
    await deck.advance(1);
    expect(deck.key(overdueRing).renders).toHaveLength(3);
  });

  it("shows … and no stale mark when the source fails before any data came", async () => {
    const deck = await startHeadlessDeck(layout, { failing: [taskCounts] });

    expect(deck.key(overdueRing).rendered("ring")).toEqual({ type: "ring", color: "#ff3b30", text: "…", label: "overdue", glow: 0 });
    // The failure arrived: the key rendered once for it, with nothing to mark stale.
    expect(deck.key(overdueRing).renders).toHaveLength(2);
  });

  it("names the source in the failure a failing stand-in reports", async () => {
    const deck = await startHeadlessDeck(layout, { failing: [taskCounts] });

    await expect(deck.source(taskCounts).refresh()).resolves.toEqual({
      type: "failure",
      message: 'The stand-in for "task-counts" failed, as the test asked.',
    });
  });

  it("keeps the last data and hands stale when the source is made to fail after data", async () => {
    const deck = await startHeadlessDeck(layout, { data: [serving(taskCounts, { overdue: 4 })] });

    deck.source(taskCounts).fail("OmniFocus is not running");
    await deck.advance(taskCounts.cadenceMs);

    expect(deck.key(overdueRing).rendered("ring")).toEqual({ type: "ring", color: "#ff3b30", text: "4", label: "overdue (stale)", glow: 1 });
  });

  it("shows new data the test serves partway through, at the next refresh", async () => {
    const deck = await startHeadlessDeck(layout, { data: [serving(taskCounts, { overdue: 4 })] });

    deck.source(taskCounts).serve({ overdue: 9 });
    expect(deck.key(overdueRing).rendered("ring").text).toBe("4");
    await deck.advance(taskCounts.cadenceMs);

    expect(deck.key(overdueRing).rendered("ring").text).toBe("9");
  });

  it("hands back the deck's mock typed by the source's data, the same one on every call", async () => {
    const deck = await startHeadlessDeck(layout);

    expect(deck.source(taskCounts)).toBe(deck.source(taskCounts));
    expectTypeOf(deck.source(taskCounts)).toEqualTypeOf<MockSource<{ readonly overdue: number }>>();
    // @ts-expect-error `overdue` is a count, not a word.
    deck.source(taskCounts).serve({ overdue: "four" });
  });

  it("serves generated data from every source given none, as a mounted deck does", async () => {
    const deck = await startHeadlessDeck(layout);

    expect(deck.key(overdueRing).rendered("ring").text).toMatch(/^\d+$/);
  });

  it("refuses data its source's schema refuses, naming the field, before any key sees it", async () => {
    await expect(startHeadlessDeck(layout, { data: [serving(taskCounts, { overdue: 1.5 })] })).rejects.toThrow(
      new RangeError('The data given for the source "task-counts" is not what its client could serve: $.overdue: expected an integer, got 1.5.'),
    );
  });

  it("refuses at compile time data the source's shape does not describe", () => {
    // @ts-expect-error `overdue` is misspelt.
    serving(taskCounts, { overdeu: 4 });
    // @ts-expect-error `overdue` is a count, not a word.
    serving(taskCounts, { overdue: "four" });
    // @ts-expect-error `overdue` is missing.
    serving(taskCounts, {});
  });

  it("refuses data given twice for one source", () => {
    expect(() => createHeadlessDeck(layout, { data: [serving(taskCounts, { overdue: 1 }), serving(taskCounts, { overdue: 2 })] })).toThrow(
      new RangeError('Data was given twice for the source "task-counts"; give it once.'),
    );
  });

  it("refuses data for a source the layout names nowhere", async () => {
    await expect(startHeadlessDeck(layout, { data: [serving(calendar, { meetings: 2 })] })).rejects.toThrow(
      new RangeError('Data was given for a source named "calendar", but the layout feeds nothing from a source of that name (it names "task-counts").'),
    );
  });

  it("refuses data for a source the test also supplied or asked for as real", () => {
    expect(() => createHeadlessDeck(layout, { data: [serving(taskCounts, { overdue: 1 })], sources: [mockSource(taskCounts)] })).toThrow(
      new RangeError('Data was given for the source "task-counts", but it was also supplied; it can only be one.'),
    );
    expect(() => createHeadlessDeck(layout, { data: [serving(taskCounts, { overdue: 1 })], real: [taskCounts] })).toThrow(
      new RangeError('Data was given for the source "task-counts", but it was also asked for as real; it can only be one.'),
    );
  });

  it("refuses a failing source the layout names nowhere, or one also given data", () => {
    expect(() => createHeadlessDeck(layout, { failing: [calendar] })).toThrow(
      new RangeError('A failing source "calendar" was asked for, but the layout feeds nothing from it (it names "task-counts").'),
    );
    expect(() => createHeadlessDeck(layout, { failing: [taskCounts], data: [serving(taskCounts, { overdue: 1 })] })).toThrow(
      new RangeError('The source "task-counts" was asked for as failing, but it was also given data; it can only be one.'),
    );
  });

  it("rejects, as a rejection rather than a throw, every mistake createHeadlessDeck throws for", async () => {
    const started = startHeadlessDeck(layout, { secrets: { weatherKey: "x" } });

    await expect(started).rejects.toThrow(new RangeError('A secret named "weatherKey" was supplied, but no source the layout names declares it.'));
  });

  it("finds the mock by the source's name, as every option does", async () => {
    const deck = await startHeadlessDeck(layout);
    const sameName = defineSource({ name: "task-counts", shape: { overdue: "integer" }, fetch: () => Promise.resolve({ overdue: 0 }) });

    expect(deck.source(sameName)).toBe(deck.source(taskCounts));
  });

  it("hands back no mock for a source the test supplied, or one the layout does not name", async () => {
    const supplied = mockSource(taskCounts, { data: { overdue: 1 } });
    const deck = await startHeadlessDeck(layout, { sources: [supplied] });

    expect(() => deck.source(taskCounts)).toThrow(RangeError);
    expect(() => deck.source(calendar)).toThrow(new RangeError('The layout names no source "calendar".'));
  });
});

describe("createStandIns with data", () => {
  it("stands in a mock serving the data given, for the simulator to poll", async () => {
    const standIns = createStandIns(layout, { data: [serving(taskCounts, { overdue: 6 })] });

    await expect(standIns.sources[0]?.refresh()).resolves.toEqual({ type: "data", data: { overdue: 6 } });
  });
});
