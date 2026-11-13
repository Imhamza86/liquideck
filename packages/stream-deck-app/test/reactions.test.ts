/** Hosting passes the commitment lifecycle through without changing entry rules. */
import { setImmediate } from "node:timers/promises";
import { STREAM_DECK_PLUS_XL, action, at, key, defineActions, defineDeck, liveWorld, page, reaction } from "@liquideck/core";
import { expect, it } from "vitest";
import { hostDeck, type StreamDeckApp } from "../src/index.js";
import { fakeTime } from "./fake-time.js";

it("draws before commitment, takes commitment's state as its baseline, and stops all later reactions", async () => {
  let on = false;
  const fired: string[] = [];
  const { light } = defineActions({ light: action(() => { fired.push("light"); }) });
  const deck = defineDeck({
    device: STREAM_DECK_PLUS_XL, pages: [page("home", [at(0, 0, key({ show: () => ({ type: "text", x: 72, y: 72, children: ["uncommitted picture"] }) }))])],
    reactions: [reaction({ read: (view) => { return view.now.getTime() >= 0 && on ? "on" : undefined; }, enter: light() })],
  });
  const images: string[] = [];
  let appeared: (() => void) | undefined;
  const app: StreamDeckApp = {
    listen: listeners => { appeared = () => { listeners.slotAppeared({ slot: "key", kind: "key", deviceId: "sentinel", pageIndex: 0, coordinates: { row: 0, column: 0 } }); }; },
    setKeyImage: (_slot, image) => { images.push(image); return Promise.resolve(); }, setSliceImage: () => Promise.resolve(),
    showDevicePage: () => Promise.resolve(), alertSlot: () => Promise.resolve(),
  };
  const time = fakeTime();
  const hosted = hostDeck(app, deck, { world: liveWorld(), log: () => undefined, now: time.now, setTimer: time.setTimer, committed: false });
  try {
    appeared?.(); time.flush();
    expect(Buffer.from((images.at(-1) ?? "").split(",")[1] ?? "", "base64").toString("utf8")).toContain("uncommitted picture");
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


it("does not move the clock or perform work when an already-committed host is committed again", async () => {
  let now = 0;
  const fired: string[] = [];
  const { mark } = defineActions({ mark: action(() => { fired.push("mark"); }) });
  const deck = defineDeck({
    device: STREAM_DECK_PLUS_XL, pages: [page("home", [])],
    reactions: [reaction({ read: view => view.now.getTime() > 0 ? "later" : undefined, enter: mark() })],
  });
  const app: StreamDeckApp = {
    listen: () => undefined, setKeyImage: () => Promise.resolve(), setSliceImage: () => Promise.resolve(),
    showDevicePage: () => Promise.resolve(), alertSlot: () => Promise.resolve(),
  };
  const hosted = hostDeck(app, deck, { world: liveWorld(), log: () => undefined, now: () => now, setTimer: () => () => undefined });
  try {
    now = 125;
    hosted.commit(); await setImmediate();
    expect(fired).toEqual([]);
  } finally { hosted.stop(); }
});
