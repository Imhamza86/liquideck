/**
 * The counter shows one more on each tap, and the counter beneath the task
 * cascade keeps a count of its own. Proven on the test deck: the deck
 * starts headless, the keys are tapped, and what they show is read back.
 *
 * @see ../src/keys/counter.tsx
 */
import { Words } from "@liquideck/core/next";
import { startDeck } from "@liquideck/testing/next";
import { describe, expect, it } from "vitest";

import deck from "../src/deck.js";

describe("the counter", () => {
  it("shows 0 before any tap", async () => {
    const live = await startDeck(deck, { at: "2026-11-02T10:40" });
    expect(live.key(0, 0).shows).toEqual(<Words text="0" />);
  });

  it("shows 1 then 2 after two taps, and fires nothing", async () => {
    const live = await startDeck(deck, { at: "2026-11-02T10:40" });
    await live.key(0, 0).tap();
    expect(live.key(0, 0).texts).toEqual(["1"]);
    await live.key(0, 0).tap();
    expect(live.key(0, 0).shows).toEqual(<Words text="2" />);
    expect(live.fired).toEqual([]);
  });

  it("counts on its own: a tap on the top-left counter leaves the one beneath the cascade at 0", async () => {
    const live = await startDeck(deck, { at: "2026-11-02T10:40" });
    await live.key(0, 0).tap();
    expect(live.key(1, 4).texts).toEqual(["0"]);
  });
});
