/**
 * The focus timer, as the design says: a tap starts it for the length set
 * on dial 6 and the key counts down at once, because `startFocus` expects
 * the record it writes; the key and the dial read the same record, so they
 * agree. Dial 6's meter is a picture of the deck's own, so its look is
 * asserted through its projection: in the timer's colour, and dim until the
 * timer runs.
 */
import { projectTree } from "@liquideck/core";
import { serving, startDeck } from "@liquideck/testing";
import { describe, expect, it } from "vitest";
import deck from "../src/deck.js";
import { focus } from "../src/sources/focus.js";

/** The deck on a weekday morning, with no timer running. */
const started = () => startDeck(deck, { at: "2026-11-02T10:40", data: [serving(focus, { endsAt: undefined, pausedLeftMs: undefined })] });

describe("the focus timer", () => {
  it("starts on a tap, and the key and dial 6 count down together", async () => {
    const live = await started();
    await live.dial(6).turn(-1);
    expect(live.key(0, 3).texts).toContain("20:00");

    await live.key(0, 3).tap();
    expect(live.fired).toEqual([{ action: "startFocus", payload: { endsAt: new Date("2026-11-02T11:00") } }]);

    await live.advance(60_000);
    expect(live.key(0, 3).texts).toContain("19:00");
    expect(live.dial(6).texts).toEqual(["focus 19:00"]);
  });

  it("draws dial 6's meter in the timer's colour, dim until the timer runs", async () => {
    const live = await started();
    expect(projectTree(live.dial(6).shows)).toEqual({ texts: ["focus 25:00"], color: "#8e8e93", glow: 0, textOpacity: 0.45, moves: undefined });

    await live.key(0, 3).tap();
    expect(projectTree(live.dial(6).shows)).toMatchObject({ texts: ["focus 25:00"], color: "#5e5ce6", textOpacity: 1 });

    await live.dial(6).press();
    expect(projectTree(live.dial(6).shows)).toMatchObject({ texts: ["paused 25:00"], color: "#5e5ce6", textOpacity: 0.45 });
  });
});
