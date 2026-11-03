/**
 * The object-form copy of ../../model-a-deck-jsx/test/toast.test.tsx: the same behaviour,
 * run against the object-form deck, with each expected tree written as the
 * object calls that mean the same as the JSX.
 *
 * The toast on the strip: the latest notification, pushed by an event
 * source, across the whole strip. Info shows for 3 s and slides down over
 * 300 ms; urgent stays until tapped. While none shows, each slice is its
 * dial's.
 *
 * @see ../../../../brief-simplification.md, "A toast on the strip"
 */
import { Lines } from "@liquideck/core/next";
import { serving, startDeck } from "@liquideck/testing/next";
import { focus } from "../../model-a-deck-jsx/src/shared/sources/focus.js";
import { notifications } from "../../model-a-deck-jsx/src/shared/sources/notifications.js";
import { BUILD_DONE, FOCUS_STOPPED, PAGED } from "../../model-a-deck-jsx/src/shared/test-data.js";
import { describe, expect, it } from "vitest";
import deck from "../src/deck.js";

describe("the toast", () => {
  it("shows an info notification for 3 s, slides it down, then gives the dials back", async () => {
    const live = await startDeck(deck, { at: "2026-11-02T10:40", data: [serving(focus, FOCUS_STOPPED)] });
    expect(live.strip.layer).toBeNull();

    await live.emit(notifications, BUILD_DONE);
    expect(live.strip.texts).toEqual(["Build passed", "liquideck main, 2m 14s", "10:40"]);
    expect(live.strip.layer).toMatchObject({ type: "animate", start: new Date("2026-11-02T10:40:03"), duration: 300, translate: [[0, 0], [0, 100]] });

    await live.advance(3_300);
    expect(live.strip.layer).toBeNull();
    expect(live.dial(6).shows).toEqual(Lines({ lines: ["focus", "25:00"] }));
  });

  it("keeps an urgent notification until the strip is tapped", async () => {
    const live = await startDeck(deck, { at: "2026-11-02T10:40" });
    await live.emit(notifications, PAGED);
    await live.advance(60_000);
    expect(live.strip.texts).toEqual(["Paged", "api-gateway 5xx above 2%", "10:40"]);

    await live.strip.tap();
    expect(live.strip.layer).toBeNull();
  });

  it("sends a tap to the dial under it while no toast shows", async () => {
    const live = await startDeck(deck, { at: "2026-11-02T10:40" });
    await live.strip.tap();
    expect(live.fired).toEqual([]);
  });
});
