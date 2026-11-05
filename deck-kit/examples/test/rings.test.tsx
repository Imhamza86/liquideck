/**
 * The rings, as the design says: each list's count in its colour, lit when
 * there is a count and breathing for past due; "…" before OmniFocus first
 * answers; the last counts marked stale when it stops answering; Forecast
 * on a hold. Every expected tree is written from the design.
 */
import { Ring } from "@liquideck/core";
import { serving, startDeck } from "@liquideck/testing";
import { describe, expect, it } from "vitest";
import deck from "../src/deck.js";
import { OMNIFOCUS_CADENCE_MS, omnifocus } from "../src/sources/omnifocus.js";
import { LISTS } from "./data.js";

/** The deck on a weekday morning, with OmniFocus answering the test lists. */
const started = () => startDeck(deck, { at: "2026-11-02T10:40", data: [serving(omnifocus, LISTS)] });

describe("the rings", () => {
  it("shows each list's count in its colour", async () => {
    const live = await started();
    expect(live.key(0, 0).shows).toEqual(<Ring color="#ff3b30" text="2" label="past due" glow={1} breathe={1200} />);
    expect(live.key(0, 1).shows).toEqual(<Ring color="#ff9500" text="0" label="due today" glow={0} />);
  });

  it("waits with … for the first data, and keeps the last counts, marked stale, when OmniFocus stops answering", async () => {
    const live = await startDeck(deck, { at: "2026-11-02T10:40" });
    expect(live.key(0, 2).shows).toEqual(<Ring color="#ffcc00" text="…" label="due soon" glow={0} />);

    await live.serve(omnifocus, LISTS);
    await live.fail(omnifocus, "OmniFocus is not running");
    // The deck sees the failure at its next fetch, one cadence later.
    await live.advance(OMNIFOCUS_CADENCE_MS);
    expect(live.key(0, 2).shows).toEqual(<Ring color="#ffcc00" text="1" label="due soon (stale)" glow={1} />);
  });

  it("opens Forecast on a hold", async () => {
    const live = await started();
    await live.key(0, 0).hold();
    expect(live.fired).toEqual([{ action: "openUrl", payload: "omnifocus:///forecast" }]);
  });
});
