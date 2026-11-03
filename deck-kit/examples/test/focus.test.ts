/**
 * The focus timer, as the design says: a tap starts it for the length set
 * on dial 6 and the key counts down at once, because `startFocus` expects
 * the record it writes; the key and the dial read the same record, so they
 * agree.
 */
import { serving, startDeck } from "@liquideck/testing/next";
import { describe, expect, it } from "vitest";
import deck from "../src/deck.js";
import { focus } from "../src/sources/focus.js";

describe("the focus timer", () => {
  it("starts on a tap, and the key and dial 6 count down together", async () => {
    const live = await startDeck(deck, { at: "2026-11-02T10:40", data: [serving(focus, { endsAt: undefined, pausedLeftMs: undefined })] });
    await live.dial(6).turn(-1);
    expect(live.key(0, 3).texts).toContain("20:00");

    await live.key(0, 3).tap();
    expect(live.fired).toEqual([{ action: "startFocus", payload: { endsAt: new Date("2026-11-02T11:00") } }]);

    await live.advance(60_000);
    expect(live.key(0, 3).texts).toContain("19:00");
    expect(live.dial(6).texts).toEqual(["focus 19:00"]);
  });
});
