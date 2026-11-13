/** Hosting passes the held-mount lifecycle through without changing entry rules. */
import { setImmediate } from "node:timers/promises";
import { STREAM_DECK_PLUS_XL, action, defineActions, defineDeck, liveWorld, page, reaction } from "@liquideck/core";
import { expect, it } from "vitest";
import { hostDeck, type StreamDeckApp } from "../src/index.js";
import { fakeTime } from "./fake-time.js";

it("draws held, takes commitment's state as its baseline, and stops all later reactions", async () => {
  let on = false;
  const fired: string[] = [];
  const { light } = defineActions({ light: action(() => { fired.push("light"); }) });
  const deck = defineDeck({
    device: STREAM_DECK_PLUS_XL, pages: [page("home", [])],
    reactions: [reaction({ read: (view) => { return view.now.getTime() >= 0 && on ? "on" : undefined; }, enter: light() })],
  });
  const app: StreamDeckApp = {
    listen: () => undefined, setKeyImage: () => Promise.resolve(), setSliceImage: () => Promise.resolve(),
    showDevicePage: () => Promise.resolve(), alertSlot: () => Promise.resolve(),
  };
  const time = fakeTime();
  const hosted = hostDeck(app, deck, { world: liveWorld(), log: () => undefined, now: time.now, setTimer: time.setTimer, held: true });
  try {
    on = true; time.advance(1_000); await setImmediate();
    expect(fired).toEqual([]);
    hosted.commit();
    expect(fired).toEqual([]);
    on = false; time.advance(125); await setImmediate();
    on = true; time.advance(125); await setImmediate();
    expect(fired).toEqual(["light"]);
    hosted.commit(); hosted.stop(); hosted.commit();
    on = false; time.advance(125); on = true; time.advance(125); await setImmediate();
    expect(fired).toEqual(["light"]);
  } finally { hosted.stop(); }
});
