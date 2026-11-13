/** The public host relays only core's unsettled execution count, without exposing the mounted runtime. */
import { setImmediate } from "node:timers/promises";
import { STREAM_DECK_PLUS_XL, action, at, defineActions, defineDeck, defineSource, key, liveWorld, page } from "@liquideck/core";
import { expect, it } from "vitest";

import { hostDeck, type AppListeners, type StreamDeckApp } from "../src/index.js";
import { fakeTime } from "./fake-time.js";

it.each(["resolve", "reject"] as const)("reports real %s settlement after stop, without equating abort with completion", async outcome => {
  const work = Promise.withResolvers<undefined>();
  let signal: AbortSignal | undefined;
  const { write } = defineActions({ write: action((_: undefined, context) => { signal = context.signal; return work.promise; }) });
  const deck = defineDeck({ device: STREAM_DECK_PLUS_XL, pages: [page("Home", [at(0, 0, key({ show: () => null, tap: write() }))])] });
  const time = fakeTime();
  let listeners: AppListeners | undefined;
  const app: StreamDeckApp = {
    listen(next) { listeners = next; },
    setKeyImage: () => Promise.resolve(), setSliceImage: () => Promise.resolve(),
    showDevicePage: () => Promise.resolve(), alertSlot: () => Promise.resolve(),
  };
  const hosted = hostDeck(app, deck, { world: liveWorld(), log: () => undefined, now: time.now, elapsedNow: time.now, setTimer: time.setTimer });
  try {
    expect(hosted.openRuns).toBe(0);
    listeners?.slotAppeared({ slot: "key", kind: "key", deviceId: "sentinel", pageIndex: 0, coordinates: { row: 0, column: 0 } });
    listeners?.keyUp("key");
    await setImmediate();
    expect(hosted.openRuns).toBe(1);
    hosted.stop();
    expect(signal?.aborted).toBe(true);
    expect(hosted.openRuns).toBe(1);
    if (outcome === "resolve") work.resolve(undefined);
    else work.reject(new Error("sentinel rejection"));
    await setImmediate();
    expect(hosted.openRuns).toBe(0);
    expect(time.pending()).toBe(0);
    listeners?.keyUp("key");
    await setImmediate();
    expect(hosted.openRuns).toBe(0);
  } finally { hosted.stop(); }
});

it("reports zero while a successful execution's expected change still awaits source confirmation", async () => {
  const work = Promise.withResolvers<undefined>();
  const source = defineSource({ name: "sentinel", shape: { on: "boolean" }, fetch: () => Promise.resolve({ on: false }) });
  const { write } = defineActions({ write: action(() => work.promise, { expect: () => source.patch(() => ({ on: true })) }) });
  let expected = false;
  const deck = defineDeck({ device: STREAM_DECK_PLUS_XL, pages: [page("Home", [at(0, 0, key({
    read: view => view.data(source),
    show: reading => { expected = reading.expected; return null; },
    tap: write(),
  }))])] });
  const time = fakeTime();
  let listeners: AppListeners | undefined;
  const app: StreamDeckApp = {
    listen(next) { listeners = next; },
    setKeyImage: () => Promise.resolve(), setSliceImage: () => Promise.resolve(),
    showDevicePage: () => Promise.resolve(), alertSlot: () => Promise.resolve(),
  };
  const hosted = hostDeck(app, deck, { world: liveWorld(), log: () => undefined, now: time.now, elapsedNow: time.now, setTimer: time.setTimer });
  try {
    await setImmediate();
    listeners?.slotAppeared({ slot: "key", kind: "key", deviceId: "sentinel", pageIndex: 0, coordinates: { row: 0, column: 0 } });
    listeners?.keyUp("key");
    time.advance(125);
    expect(hosted.openRuns).toBe(1);
    expect(expected).toBe(true);
    work.resolve(undefined);
    await setImmediate();
    time.advance(125);
    expect(hosted.openRuns).toBe(0);
    expect(expected).toBe(true);
  } finally { hosted.stop(); }
});
