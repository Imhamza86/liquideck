/**
 * The three OmniFocus count keys, mounted through the layout with the mock
 * source. Nothing reaches OmniFocus.
 *
 * Run 3 of the `omnifocus-counts` scenario wrote this file (PR #154); this is
 * its rewrite on `startHeadlessDeck`, with the same assertions. Each test now
 * gives the source's data and reads the keys: no mount helper, no wait for the
 * first refresh, and what each key last rendered read as the ring it is. `../src`
 * is run 3's project with its OmniFocus client stubbed, since no test reaches
 * it, and two lines brought into this repository's lint rules.
 */
import { describe, expect, it } from "vitest";

import { createHeadlessDeck, serving, startHeadlessDeck } from "../../../src/index.js";
import { dueSoon } from "../src/buttons/due-soon.js";
import { dueToday } from "../src/buttons/due-today.js";
import { pastDue } from "../src/buttons/past-due.js";
import layout from "../src/layout.js";
import { omnifocus, openForecast } from "../src/sources/omnifocus.js";

const GREY = "#8e8e93";

describe("count keys", () => {
  it("show the counts in red, orange and yellow", async () => {
    const deck = await startHeadlessDeck(layout, { data: [serving(omnifocus, { pastDue: 3, dueToday: 5, dueSoon: 7 })] });

    expect(deck.key(pastDue).rendered("ring")).toEqual({ type: "ring", color: "#ff3b30", text: "3", label: "past due", glow: 1 });
    expect(deck.key(dueToday).rendered("ring")).toEqual({ type: "ring", color: "#ff9500", text: "5", label: "due today", glow: 1 });
    expect(deck.key(dueSoon).rendered("ring")).toEqual({ type: "ring", color: "#ffcc00", text: "7", label: "due soon", glow: 1 });
  });

  it("shows … and not 0 before the first data", () => {
    const deck = createHeadlessDeck(layout);

    expect(deck.key(pastDue).rendered("ring")).toEqual({ type: "ring", color: GREY, text: "…", label: "past due", glow: 0 });
  });

  it("dims a zero count to grey but still shows it", async () => {
    const deck = await startHeadlessDeck(layout, { data: [serving(omnifocus, { pastDue: 0, dueToday: 5, dueSoon: 0 })] });

    expect(deck.key(pastDue).rendered("ring")).toEqual({ type: "ring", color: GREY, text: "0", label: "past due", glow: 0 });
    expect(deck.key(dueSoon).rendered("ring")).toEqual({ type: "ring", color: GREY, text: "0", label: "due soon", glow: 0 });
    expect(deck.key(dueToday).rendered("ring")).toMatchObject({ color: "#ff9500", text: "5" });
  });

  it("shortens a large count to 99+ and shows 99 whole", async () => {
    const deck = await startHeadlessDeck(layout, { data: [serving(omnifocus, { pastDue: 1234, dueToday: 99, dueSoon: 100 })] });

    expect(deck.key(pastDue).rendered("ring")).toMatchObject({ text: "99+", color: "#ff3b30" });
    expect(deck.key(dueToday).rendered("ring")).toMatchObject({ text: "99" });
    expect(deck.key(dueSoon).rendered("ring")).toMatchObject({ text: "99+" });
  });

  it("keeps the last counts and marks them stale when the source fails", async () => {
    const deck = await startHeadlessDeck(layout, { data: [serving(omnifocus, { pastDue: 3, dueToday: 5, dueSoon: 7 })] });
    deck.source(omnifocus).fail("OmniFocus is not running");
    await deck.advance(omnifocus.cadenceMs);

    expect(deck.key(pastDue).rendered("ring")).toEqual({ type: "ring", color: "#ff3b30", text: "3", label: "past due (stale)", glow: 1 });
    expect(deck.key(dueToday).rendered("ring")).toMatchObject({ text: "5", label: "due today (stale)" });
    expect(deck.key(dueSoon).rendered("ring")).toMatchObject({ text: "7", label: "due soon (stale)" });
  });

  it("shows … and not 0 when the source fails before any data came", async () => {
    const deck = await startHeadlessDeck(layout, { failing: [omnifocus] });

    expect(deck.key(pastDue).rendered("ring")).toMatchObject({ text: "…" });
  });

  it("fires openForecast, with no payload, on a tap on each key", () => {
    const deck = createHeadlessDeck(layout);

    deck.tap(pastDue);
    deck.tap(dueToday);
    deck.tap(dueSoon);

    for (const key of [pastDue, dueToday, dueSoon]) {
      expect(deck.key(key).fired).toEqual([{ action: "openForecast" }]);
    }
  });

  it("fires openForecast on a hold too", async () => {
    const deck = createHeadlessDeck(layout);

    deck.down(pastDue);
    await deck.advance(2_000);
    deck.up(pastDue);

    expect(deck.key(pastDue).fired).toEqual([{ action: "openForecast" }]);
  });

  it("reports a failed openForecast and keeps showing the counts", async () => {
    const deck = await startHeadlessDeck(layout, { data: [serving(omnifocus, { pastDue: 3, dueToday: 5, dueSoon: 7 })], failing: [openForecast] });

    deck.tap(dueToday);
    await deck.advance(0);

    expect(deck.key(dueToday).fired).toEqual([{ action: "openForecast" }]);
    expect(deck.key(dueToday).failed).toHaveLength(1);
    expect(deck.key(dueToday).failed[0]?.action).toBe("openForecast");
    expect(deck.key(dueToday).rendered("ring")).toMatchObject({ text: "5", label: "due today" });
  });
});
