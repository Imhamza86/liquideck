/**
 * `openUrl` and `openApp` on the test deck, as a user's project tests
 * them: recorded in `fired` with the URL or bundle id as their payload and
 * never run, like any other action, and failed with `failRun` into the
 * deck's log like any other run.
 *
 * @see ../src/index.ts `fired` and `failRun`
 */
import { STREAM_DECK_PLUS_XL, across, defineDeck, key, openApp, openUrl, page } from "@liquideck/core";
import type { Node } from "@liquideck/core";
import { describe, expect, it } from "vitest";

import { startDeck } from "../src/index.js";

const label = (text: string): Node => ({ type: "text", x: 72, y: 72, children: [text] });

/** A ring that opens Forecast on a hold, and a launcher that opens Ghostty on a tap. */
const deck = defineDeck({
  device: STREAM_DECK_PLUS_XL,
  pages: [
    page("p", [
      across(0, 0, [
        key({ show: () => label("ring"), hold: openUrl("omnifocus:///forecast") }),
        key({ show: () => label("Ghostty"), tap: openApp("com.mitchellh.ghostty") }),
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
      { action: "openApp", payload: "com.mitchellh.ghostty" },
    ]);
    // A run that ran would have settled; a recorded one is open until the test fails it, so failing both proves neither ran.
    await live.failRun(openUrl, "OmniFocus is not installed");
    await live.failRun(openApp, "Ghostty is not installed");
    expect(live.logged).toEqual(["openUrl failed: OmniFocus is not installed", "openApp failed: Ghostty is not installed"]);
  });
});
