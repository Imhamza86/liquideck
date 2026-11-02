/**
 * A hold on an OmniFocus ring opens OmniFocus on that ring's state; a short
 * press does nothing. Proven on the headless deck with the layout mounted as
 * the deck would mount it, a mock in place of the OmniFocus counts and a
 * recorder in place of the OmniFocus client, pressing each key against the
 * deck's clock: a press released under core's threshold leaves the ring as
 * it was and fires nothing; a press held to the threshold fires `open` with
 * the ring's own state and nothing else, and leaves the ring as it was. The
 * other keys keep their short press: the attention key still acknowledges a
 * tap, and the AV dial still switches mode on a short press.
 */
import { LONG_PRESS_MS } from "@liquideck/core";
import { createHeadlessDeck, mockSource } from "@liquideck/testing";
import { describe, expect, it } from "vitest";

import layout from "../src/layout.js";
import { omnifocusCounts } from "../src/sources/omnifocus.js";

const PAST_DUE_KEY = { row: 2, column: 0 };
const DUE_TODAY_KEY = { row: 2, column: 1 };
const DUE_SOON_KEY = { row: 2, column: 2 };
const ATTENTION_KEY = { row: 0, column: 2 };
const AV_DIAL = 0;

/**
 * The sample deck fed from a quiet mock of the OmniFocus counts, with a
 * recorder in place of the OmniFocus client on every ring, the states it
 * was asked to open collected in `opened`.
 */
function deckWithRecorder() {
  const opened: string[] = [];
  const open = (state: string) => {
    opened.push(state);
  };
  const mock = mockSource(omnifocusCounts, { data: { pastDue: 3, dueToday: 0, dueSoon: 7 }, log: () => undefined });
  const deck = createHeadlessDeck(layout, {
    sources: [mock],
    actions: [
      { slot: PAST_DUE_KEY, actions: { open } },
      { slot: DUE_TODAY_KEY, actions: { open } },
      { slot: DUE_SOON_KEY, actions: { open } },
    ],
  });
  return { deck, opened };
}

describe("a press on an OmniFocus ring", () => {
  it("does nothing when released under the threshold: nothing opens and the ring is as it was", async () => {
    const { deck, opened } = deckWithRecorder();
    await deck.advance(omnifocusCounts.cadenceMs);
    const before = deck.key(PAST_DUE_KEY).renders.length;

    deck.down(PAST_DUE_KEY);
    await deck.advance(LONG_PRESS_MS - 1);
    deck.up(PAST_DUE_KEY);

    expect(opened).toEqual([]);
    expect(deck.key(PAST_DUE_KEY).fired).toEqual([]);
    expect(deck.key(PAST_DUE_KEY).renders).toHaveLength(before + 1);
    expect(deck.key(PAST_DUE_KEY).renders.at(-1)).toEqual(deck.key(PAST_DUE_KEY).renders.at(-2));
  });

  it("opens OmniFocus on past due when held to the threshold, and nothing else", async () => {
    const { deck, opened } = deckWithRecorder();
    await deck.advance(omnifocusCounts.cadenceMs);
    const before = deck.key(PAST_DUE_KEY).renders.at(-1);

    deck.down(PAST_DUE_KEY);
    await deck.advance(LONG_PRESS_MS);
    deck.up(PAST_DUE_KEY);

    expect(opened).toEqual(["past due"]);
    expect(deck.key(PAST_DUE_KEY).fired).toEqual([{ action: "open", payload: "past due" }]);
    expect(deck.key(DUE_TODAY_KEY).fired).toEqual([]);
    expect(deck.key(DUE_SOON_KEY).fired).toEqual([]);
    expect(deck.key(PAST_DUE_KEY).renders.at(-1)).toEqual(before);
  });

  it("opens each ring's own state: due today from the orange ring, due soon from the yellow", async () => {
    const { deck, opened } = deckWithRecorder();

    deck.down(DUE_TODAY_KEY);
    await deck.advance(LONG_PRESS_MS);
    deck.up(DUE_TODAY_KEY);
    deck.down(DUE_SOON_KEY);
    await deck.advance(LONG_PRESS_MS + 250);
    deck.up(DUE_SOON_KEY);

    expect(opened).toEqual(["due today", "due soon"]);
    expect(deck.key(DUE_TODAY_KEY).fired).toEqual([{ action: "open", payload: "due today" }]);
    expect(deck.key(DUE_SOON_KEY).fired).toEqual([{ action: "open", payload: "due soon" }]);
  });

  it("fires the layout's own sink when nobody stands in for it", async () => {
    const mock = mockSource(omnifocusCounts, { data: { pastDue: 3, dueToday: 0, dueSoon: 7 }, log: () => undefined });
    const deck = createHeadlessDeck(layout, { sources: [mock] });

    deck.down(PAST_DUE_KEY);
    await deck.advance(LONG_PRESS_MS);
    deck.up(PAST_DUE_KEY);

    expect(deck.key(PAST_DUE_KEY).fired).toEqual([{ action: "open", payload: "past due" }]);
  });
});

describe("the other keys keep their short press", () => {
  it("lets the attention key acknowledge a tap", async () => {
    const { deck, opened } = deckWithRecorder();

    deck.down(ATTENTION_KEY);
    await deck.advance(LONG_PRESS_MS - 1);
    deck.up(ATTENTION_KEY);

    expect(deck.key(ATTENTION_KEY).renders.at(-1)).toEqual({ type: "icon", icon: "bell", color: "#ff3b30", glow: 0 });
    expect(opened).toEqual([]);
  });

  it("lets the AV dial switch mode on a short press", async () => {
    const { deck } = deckWithRecorder();

    deck.dial(AV_DIAL).down();
    await deck.advance(LONG_PRESS_MS - 1);
    deck.dial(AV_DIAL).up();

    expect(deck.dial(AV_DIAL).surfaces.at(-1)).toEqual({ strip: { type: "text", text: "brightness\n80" } });
  });
});
