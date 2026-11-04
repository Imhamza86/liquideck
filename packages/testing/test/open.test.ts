/**
 * `openUrl` on the test deck, as a user's project tests it: recorded in
 * `fired` with the URL as its payload and never run, like any other
 * action, and failed with `failRun` into the deck's log like any other run.
 *
 * @see ../src/index.ts `fired` and `failRun`
 */
import { STREAM_DECK_PLUS_XL, across, action, defineActions, defineDeck, key, openUrl, page } from "@liquideck/core";
import type { Node } from "@liquideck/core";
import { describe, expect, it } from "vitest";

import { startDeck } from "../src/index.js";

const label = (text: string): Node => ({ type: "text", x: 72, y: 72, children: [text] });

/** A ring that opens Forecast on a hold, and an Open key that opens a task on a tap. */
const deck = defineDeck({
  device: STREAM_DECK_PLUS_XL,
  pages: [
    page("p", [
      across(0, 0, [
        key({ show: () => label("ring"), hold: openUrl("omnifocus:///forecast") }),
        key({ show: () => label("Open"), tap: openUrl("omnifocus:///task/a") }),
      ]),
    ]),
  ],
});

describe("opening, on the test deck", () => {
  it("records each open by name with what it opens, and runs neither", async () => {
    const live = await startDeck(deck, { at: "2026-11-02T10:40" });
    await live.key(0, 0).hold();
    await live.key(0, 1).tap();
    expect(live.fired).toEqual([
      { action: "openUrl", payload: "omnifocus:///forecast" },
      { action: "openUrl", payload: "omnifocus:///task/a" },
    ]);
    // A run that ran would have settled; a recorded one is open until the test fails it, so failing both proves neither ran.
    await live.failRun(openUrl, "OmniFocus is not installed");
    await live.failRun(openUrl, "OmniFocus is not running");
    expect(live.logged).toEqual(["openUrl failed: OmniFocus is not installed", "openUrl failed: OmniFocus is not running"]);
    await expect(live.failRun(openUrl, "again")).rejects.toThrow(/openUrl/);
  });

  it("rejects a press that builds a URL openUrl refuses, and records nothing", async () => {
    const id = "task a";
    const live = await startDeck(
      defineDeck({ device: STREAM_DECK_PLUS_XL, pages: [page("p", [across(0, 0, [key({ show: () => label("Open"), tap: () => openUrl(id) })])])] }),
      { at: "2026-11-02T10:40" },
    );
    await expect(live.key(0, 0).tap()).rejects.toThrow(new TypeError('"task a" is not a URL with a scheme, such as "omnifocus:///forecast".'));
    expect(live.fired).toEqual([]);
  });

  it("throws when openUrl is called with a URL it refuses, before any deck starts", () => {
    expect(() => openUrl("forecast")).toThrow(TypeError);
  });

  it("cannot tell a deck's own openUrl from the built-in: the deck starts, fired names both openUrl, and failRun fails the oldest open run of either", async () => {
    const own = defineActions({ openUrl: action<string>(() => undefined) });
    const live = await startDeck(
      defineDeck({
        device: STREAM_DECK_PLUS_XL,
        pages: [page("p", [across(0, 0, [key({ show: () => label("own"), tap: own.openUrl("deck-own:1") }), key({ show: () => label("built-in"), tap: openUrl("omnifocus:///forecast") })])])],
      }),
      { at: "2026-11-02T10:40" },
    );
    await live.key(0, 0).tap();
    await live.key(0, 1).tap();
    expect(live.fired).toEqual([
      { action: "openUrl", payload: "deck-own:1" },
      { action: "openUrl", payload: "omnifocus:///forecast" },
    ]);
    // The built-in's handle fails the deck's own run, the oldest open one named openUrl; the next fails the built-in's.
    await live.failRun(openUrl, "first");
    await live.failRun(own.openUrl, "second");
    expect(live.logged).toEqual(["openUrl failed: first", "openUrl failed: second"]);
    await expect(live.failRun(openUrl, "third")).rejects.toThrow(/openUrl/);
  });
});
