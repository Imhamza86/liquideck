/**
 * The mic key, as the design says: down goes live; on release, a tap mutes
 * a mic that was live when it went down and leaves a muted one live, and a
 * hold mutes. The key reads the mic's own data, which its down changes, so
 * each release is decided from what the key showed at the down.
 */
import { Icon, STREAM_DECK_PLUS_XL, at, defineDeck, page } from "@liquideck/core";
import { serving, startDeck } from "@liquideck/testing";
import { describe, expect, it } from "vitest";
import { micKey } from "../src/keys/mic.js";
import { mic } from "../src/sources/mic.js";

const deck = defineDeck({ device: STREAM_DECK_PLUS_XL, pages: [page("call", [at(0, 0, micKey)])] });

/** The deck started with the mic as given. */
const startedWith = (live: boolean) => startDeck(deck, { at: "2026-11-02T10:40", data: [serving(mic, { live })] });

describe("the mic key", () => {
  it("goes live on a tap of a muted mic, and stays live", async () => {
    const live = await startedWith(false);
    await live.key(0, 0).tap();
    expect(live.fired).toEqual([{ action: "goLive" }]);
    expect(live.key(0, 0).shows).toEqual(<Icon name="mic" color="#ff3b30" glow={1} label="live" />);
  });

  it("mutes on a tap of a live mic", async () => {
    const live = await startedWith(true);
    await live.key(0, 0).tap();
    expect(live.fired).toEqual([{ action: "mute" }]);
    expect(live.key(0, 0).shows).toEqual(<Icon name="mic-slash" color="#ffffff" glow={0} label="muted" />);
  });

  it("is live while held from muted, and mutes on release", async () => {
    const live = await startedWith(false);
    await live.key(0, 0).hold();
    expect(live.fired).toEqual([{ action: "goLive" }, { action: "mute" }]);
    expect(live.key(0, 0).shows).toEqual(<Icon name="mic-slash" color="#ffffff" glow={0} label="muted" />);
  });

  it("stays live while held from live, and mutes on release", async () => {
    const live = await startedWith(true);
    await live.key(0, 0).hold();
    expect(live.fired).toEqual([{ action: "mute" }]);
    expect(live.key(0, 0).shows).toEqual(<Icon name="mic-slash" color="#ffffff" glow={0} label="muted" />);
  });
});
