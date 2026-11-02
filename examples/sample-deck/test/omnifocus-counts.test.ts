/**
 * The three OmniFocus keys show their counts as rings fed from one source,
 * with nobody asking for them. Proven on the headless deck with the layout
 * mounted as the deck would mount it and the OmniFocus counts' mock the
 * test's own, serving known values; every expected description below
 * is written by hand from the three buttons as they are written. A count of
 * zero sits dim and still, a count lights the ring, and past due with a count
 * breathes; new counts change the keys; and once the mock fails each key
 * keeps its count with its label marked stale.
 */
import { pulse } from "@liquideck/core";
import { createHeadlessDeck, mockSource } from "@liquideck/testing";
import { describe, expect, it } from "vitest";

import { dueSoon } from "../src/buttons/due-soon.js";
import { dueToday } from "../src/buttons/due-today.js";
import { pastDue } from "../src/buttons/past-due.js";
import layout from "../src/layout.js";
import { omnifocusCounts } from "../src/sources/omnifocus.js";

/** The sample deck fed from a mock of the OmniFocus counts serving `counts`. */
function deckWith(counts: { pastDue: number; dueToday: number; dueSoon: number }) {
  const mock = mockSource(omnifocusCounts, { data: counts });
  const deck = createHeadlessDeck(layout, { sources: [mock] });
  return { mock, deck };
}

describe("the OmniFocus keys", () => {
  it("show … in a dim ring until the first counts arrive", () => {
    const { deck } = deckWith({ pastDue: 3, dueToday: 0, dueSoon: 7 });
    expect(deck.key(pastDue).renders).toEqual([{ type: "ring", color: "#ff3b30", text: "…", label: "past due", glow: 0 }]);
    expect(deck.key(dueToday).renders).toEqual([{ type: "ring", color: "#ff9500", text: "…", label: "due today", glow: 0 }]);
    expect(deck.key(dueSoon).renders).toEqual([{ type: "ring", color: "#ffcc00", text: "…", label: "due soon", glow: 0 }]);
  });

  it("breathe past due with a count, sit dim at zero, and light up a count, once a cadence has passed", async () => {
    const { deck } = deckWith({ pastDue: 3, dueToday: 0, dueSoon: 7 });
    await deck.advance(omnifocusCounts.cadenceMs);

    expect(deck.key(pastDue).renders.at(-1)).toEqual({
      type: "effect",
      effect: pulse,
      params: { frame: { type: "ring", color: "#ff3b30", text: "3", label: "past due" }, periodMs: 1200 },
    });
    expect(deck.key(dueToday).renders.at(-1)).toEqual({ type: "ring", color: "#ff9500", text: "0", label: "due today", glow: 0 });
    expect(deck.key(dueSoon).renders.at(-1)).toEqual({ type: "ring", color: "#ffcc00", text: "7", label: "due soon", glow: 1 });
  });

  it("draw the past-due ring breathing: at rest when the count lands, brightest half a breath later", async () => {
    const { deck } = deckWith({ pastDue: 3, dueToday: 0, dueSoon: 7 });
    await deck.advance(omnifocusCounts.cadenceMs);
    expect(deck.shown(pastDue).at(-1)).toEqual({ type: "ring", color: "#ff3b30", text: "3", label: "past due", glow: 0 });

    await deck.advance(600);
    expect(deck.shown(pastDue).at(-1)).toEqual({ type: "ring", color: "#ff3b30", text: "3", label: "past due", glow: 1 });
    expect(deck.shown(dueSoon)).toEqual([
      { type: "ring", color: "#ffcc00", text: "…", label: "due soon", glow: 0 },
      { type: "ring", color: "#ffcc00", text: "7", label: "due soon", glow: 1 },
    ]);
  });

  it("change with the counts: past due stops breathing at zero and due today lights up at two", async () => {
    const { mock, deck } = deckWith({ pastDue: 3, dueToday: 0, dueSoon: 7 });
    await deck.advance(omnifocusCounts.cadenceMs);

    mock.serve({ pastDue: 0, dueToday: 2, dueSoon: 7 });
    await deck.advance(omnifocusCounts.cadenceMs);

    expect(deck.key(pastDue).renders.at(-1)).toEqual({ type: "ring", color: "#ff3b30", text: "0", label: "past due", glow: 0 });
    expect(deck.key(dueToday).renders.at(-1)).toEqual({ type: "ring", color: "#ff9500", text: "2", label: "due today", glow: 1 });
    expect(deck.key(dueSoon).renders.at(-1)).toEqual({ type: "ring", color: "#ffcc00", text: "7", label: "due soon", glow: 1 });
  });

  it("keep their counts with the label marked stale once the source fails", async () => {
    const { mock, deck } = deckWith({ pastDue: 3, dueToday: 0, dueSoon: 7 });
    await deck.advance(omnifocusCounts.cadenceMs);

    mock.fail("OmniFocus is not running");
    await deck.advance(omnifocusCounts.cadenceMs);

    expect(deck.key(pastDue).renders.at(-1)).toEqual({
      type: "effect",
      effect: pulse,
      params: { frame: { type: "ring", color: "#ff3b30", text: "3", label: "past due (stale)" }, periodMs: 1200 },
    });
    expect(deck.key(dueToday).renders.at(-1)).toEqual({ type: "ring", color: "#ff9500", text: "0", label: "due today (stale)", glow: 0 });
    expect(deck.key(dueSoon).renders.at(-1)).toEqual({ type: "ring", color: "#ffcc00", text: "7", label: "due soon (stale)", glow: 1 });
  });
});
