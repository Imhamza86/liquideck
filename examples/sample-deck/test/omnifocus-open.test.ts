/**
 * A hold on an OmniFocus ring opens OmniFocus on that ring's state; a short
 * press does nothing. Proven on the headless deck with the layout mounted as
 * the deck would mount it, a mock of the OmniFocus counts and the OmniFocus
 * client recorded by the deck, pressing each key against the deck's clock: a press released under core's threshold leaves the ring as
 * it was and fires nothing; a press held to the threshold fires `open` with
 * the ring's own state and nothing else, and leaves the ring as it was. The
 * other keys keep their short press: the attention key still acknowledges a
 * tap, and the AV dial still switches mode on a short press.
 */
import { LONG_PRESS_MS } from "@liquideck/core";
import { createHeadlessDeck, mockSource } from "@liquideck/testing";
import { describe, expect, it } from "vitest";

import { attention } from "../src/buttons/attention.js";
import { dueSoon } from "../src/buttons/due-soon.js";
import { dueToday } from "../src/buttons/due-today.js";
import { pastDue } from "../src/buttons/past-due.js";
import { avDial } from "../src/flows/av-dial.js";
import layout from "../src/layout.js";
import { omnifocusCounts } from "../src/sources/omnifocus.js";

/** The sample deck fed from a mock of the OmniFocus counts. */
function deckWithCounts() {
  const mock = mockSource(omnifocusCounts, { data: { pastDue: 3, dueToday: 0, dueSoon: 7 } });
  return { deck: createHeadlessDeck(layout, { sources: [mock] }) };
}

/** Everything the three rings fired, ring by ring: empty when nothing opened. */
function ringsFired(deck: ReturnType<typeof deckWithCounts>["deck"]) {
  return [pastDue, dueToday, dueSoon].flatMap((ring) => deck.key(ring).fired);
}

/** The rings' slots, as the layout places them: a stand-in is addressed by where it sits. */
const RINGS = [0, 1, 2].map((column) => ({ row: 2, column }));

/**
 * The sample deck with one recorder in place of the OmniFocus client on
 * every ring, the states it was asked to open collected in `opened` in the
 * order they reached it: the one record that orders opens across keys.
 */
function deckWithRecorder() {
  const opened: string[] = [];
  const open = (state: string) => {
    opened.push(state);
  };
  const mock = mockSource(omnifocusCounts, { data: { pastDue: 3, dueToday: 0, dueSoon: 7 } });
  const deck = createHeadlessDeck(layout, {
    sources: [mock],
    actions: RINGS.map((slot) => ({ slot, actions: { open } })),
  });
  return { deck, opened };
}

describe("a press on an OmniFocus ring", () => {
  it("does nothing when released under the threshold: nothing opens and the ring is as it was", async () => {
    const { deck } = deckWithCounts();
    await deck.advance(omnifocusCounts.cadenceMs);
    const before = deck.key(pastDue).renders.length;

    deck.down(pastDue);
    await deck.advance(LONG_PRESS_MS - 1);
    deck.up(pastDue);

    expect(ringsFired(deck)).toEqual([]);
    expect(deck.key(pastDue).fired).toEqual([]);
    expect(deck.key(pastDue).renders).toHaveLength(before + 1);
    expect(deck.key(pastDue).renders.at(-1)).toEqual(deck.key(pastDue).renders.at(-2));
  });

  it("opens OmniFocus on past due when held to the threshold, and nothing else", async () => {
    const { deck } = deckWithCounts();
    await deck.advance(omnifocusCounts.cadenceMs);
    const before = deck.key(pastDue).renders.at(-1);

    deck.down(pastDue);
    await deck.advance(LONG_PRESS_MS);
    deck.up(pastDue);

    expect(deck.key(pastDue).fired).toEqual([{ action: "open", payload: "past due" }]);
    expect(deck.key(dueToday).fired).toEqual([]);
    expect(deck.key(dueSoon).fired).toEqual([]);
    expect(deck.key(pastDue).renders.at(-1)).toEqual(before);
  });

  it("opens each ring's own state: due today from the orange ring, due soon from the yellow", async () => {
    const { deck, opened } = deckWithRecorder();

    deck.down(dueToday);
    await deck.advance(LONG_PRESS_MS);
    deck.up(dueToday);
    deck.down(dueSoon);
    await deck.advance(LONG_PRESS_MS + 250);
    deck.up(dueSoon);

    expect(opened).toEqual(["due today", "due soon"]);
    expect(deck.key(dueToday).fired).toEqual([{ action: "open", payload: "due today" }]);
    expect(deck.key(dueSoon).fired).toEqual([{ action: "open", payload: "due soon" }]);
  });

  it("records the open when nobody stands in for the OmniFocus client, and opens nothing real", async () => {
    const mock = mockSource(omnifocusCounts, { data: { pastDue: 3, dueToday: 0, dueSoon: 7 } });
    const deck = createHeadlessDeck(layout, { sources: [mock] });

    deck.down(pastDue);
    await deck.advance(LONG_PRESS_MS);
    deck.up(pastDue);

    expect(deck.key(pastDue).fired).toEqual([{ action: "open", payload: "past due" }]);
  });
});

describe("the other keys keep their short press", () => {
  it("lets the attention key acknowledge a tap", async () => {
    const { deck } = deckWithCounts();

    deck.down(attention);
    await deck.advance(LONG_PRESS_MS - 1);
    deck.up(attention);

    expect(deck.key(attention).renders.at(-1)).toEqual({ type: "icon", icon: "bell", color: "#ff3b30", glow: 0 });
    expect(ringsFired(deck)).toEqual([]);
  });

  it("lets the AV dial switch mode on a short press", async () => {
    const { deck } = deckWithCounts();

    deck.dial(avDial).down();
    await deck.advance(LONG_PRESS_MS - 1);
    deck.dial(avDial).up();

    expect(deck.dial(avDial).surfaces.at(-1)).toEqual({ strip: { type: "text", text: "brightness\n80" } });
  });
});
