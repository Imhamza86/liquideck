/** Entering live mic mode chimes once, whether a press or reported data enters it. */
import { STREAM_DECK_PLUS_XL, at, defineDeck, page } from "@liquideck/core";
import { serving, startDeck } from "@liquideck/testing";
import { expect, it } from "vitest";
import { liveChime } from "../src/keys/mic-chime.js";
import { micKey } from "../src/keys/mic.js";
import { mic } from "../src/sources/mic.js";

const deck = defineDeck({
  device: STREAM_DECK_PLUS_XL,
  pages: [page("call", [at(0, 0, micKey)])],
  reactions: [liveChime],
});

it("chimes on entry from a press, with no second copy in the press", async () => {
  const live = await startDeck(deck, {
    at: "2026-11-02T10:40",
    data: [serving(mic, { live: false })],
  });
  await live.key(0, 0).tap();
  expect(live.fired).toEqual([{ action: "goLive" }, { action: "chime" }]);
});

it("chimes on reported entry, but not at startup or on replug", async () => {
  const live = await startDeck(deck, {
    at: "2026-11-02T10:40",
    data: [serving(mic, { live: false })],
  });
  await live.serve(mic, { live: true });
  await live.advanceToNextFetch(mic);
  expect(live.fired).toEqual([{ action: "chime" }]);
  await live.replug();
  expect(live.fired).toEqual([{ action: "chime" }]);
  const restarted = await startDeck(deck, {
    at: "2026-11-02T10:40",
    data: [serving(mic, { live: true })],
  });
  expect(restarted.fired).toEqual([]);
});
