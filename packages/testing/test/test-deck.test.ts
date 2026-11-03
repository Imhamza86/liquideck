/**
 * The test deck: a deck started headless at a local time, driven through
 * the same contract a device drives, on a recording world. Every expected
 * value here is written from the package's documented contract
 * (`src/index.ts`) and the model's words: a tap is a key down and up, a
 * hold has the hold threshold pass on the deck clock between them, every
 * action is recorded and none runs, a run stays open with its expected
 * change laid over the data until the test settles it, and a source reads
 * as `undefined` until the test serves it.
 *
 * @see ../src/index.ts
 */
import { HOLD_MS, STREAM_DECK_PLUS_XL, action, at, defineActions, defineDeck, defineEventSource, defineSource, dial, key, page, showPage, state, stripLayer } from "@liquideck/core";
import type { Node, Reading, Stamped } from "@liquideck/core";
import { describe, expect, it } from "vitest";

import { serving, startDeck } from "../src/index.js";

/** The local time every deck here starts at: a Monday morning. */
const AT = "2026-11-02T10:40";

/** A tree that shows one string, as a key or a slice might. */
const label = (text: string): Node => ({ type: "text", x: 72, y: 72, children: [text] });

/** A polled source: how many tasks are overdue. */
const counts = defineSource({ name: "counts", shape: { overdue: "integer" }, fetch: () => Promise.resolve({ overdue: 0 }) });

/** An event source: pings, the last three kept. */
const pings = defineEventSource({ name: "pings", shape: { n: "integer" }, keep: 3, connect: () => new Promise(() => undefined) });

/** What the actions would do to the world if they ran; stays empty, since the test deck records runs and never performs them. */
const completed: string[] = [];

const { complete, nudge } = defineActions({
  /** Completes a task, and expects one fewer overdue until the source reports again. */
  complete: action((id: string) => { completed.push(id); }, { expect: () => counts.patch((data) => ({ overdue: data.overdue - 1 })) }),
  /** Carries nothing and expects nothing. */
  nudge: action(() => undefined),
});

/** How a reading of the counts is written on a key: the count, then whether it is stale or expected. */
const overdueText = (reading: Reading<{ readonly overdue: number }>): string =>
  reading.value === undefined ? "…" : `${String(reading.value.overdue)}${reading.stale ? " stale" : ""}${reading.expected ? " expected" : ""}`;

/** The overdue count: a tap completes a task, a hold nudges. */
const overdue = key({ read: (view) => view.data(counts), show: (reading) => label(overdueText(reading)), tap: complete("task-1"), hold: nudge() });

/** A counter with a count of its own. */
function counter() {
  const count = state({ initial: 0, on: { add: (taps: number) => taps + 1 } });
  return key({ read: (view) => view.state(count), show: (taps) => label(String(taps)), tap: count.add() });
}

/** How many pings are kept: an event source's data is the kept events, so it is an empty list, never undefined, from the start. */
const lastPing = key({
  read: (view) => view.data(pings),
  show: (reading: Reading<readonly Stamped<{ readonly n: number }>[]>) =>
    label(reading.value === undefined ? "no pings" : `${String(reading.value.length)} pings${reading.stale ? " stale" : ""}`),
});

/** A key whose tap shows the second page. */
const goSecond = key({ show: () => label("go"), tap: showPage("second") });

/** A toast that shows for one second of the deck clock after its tap. */
function toast() {
  const shownAt = state<Date | undefined, { show: (_: Date | undefined, message: { readonly now: Date }) => Date }>({
    initial: undefined,
    on: { show: (_, message) => message.now },
    expires: (at) => (at === undefined ? undefined : new Date(at.getTime() + 1000)),
  });
  return key({ read: (view) => view.state(shownAt), show: (at) => label(at === undefined ? "quiet" : "toast"), tap: shownAt.show() });
}

/** A level a dial turns, presses to reset, and whose slice a touch names. */
function level() {
  const value = state({ initial: 5, on: { by: (level: number, message: { readonly payload: number }) => level + message.payload, reset: () => 5 } });
  return dial({
    read: (view) => view.state(value),
    slice: (it) => label(`level ${String(it)}`),
    turn: (ticks) => value.by(ticks),
    press: value.reset(),
    hold: nudge(),
    touch: complete("touched"),
  });
}

/** A strip layer that draws only while a message was shown, and whose tap nudges. */
function banner() {
  const shown = state({ initial: false, on: { show: () => true, hide: () => false } });
  return {
    layer: stripLayer({ read: (view) => view.state(shown), draw: (it) => (it ? label("banner") : null), tap: nudge() }),
    show: key({ show: () => label("show"), tap: shown.show() }),
  };
}

/** The deck every test starts: the overdue count and a counter on the first page, a toast and the page key, a dial and the strip. */
function deck() {
  const strip = banner();
  return defineDeck({
    device: STREAM_DECK_PLUS_XL,
    pages: [page("first", [at(0, 0, overdue), at(0, 1, counter()), at(0, 2, goSecond), at(0, 3, toast()), at(0, 4, lastPing), at(0, 5, strip.show)]), page("second", [at(1, 1, counter())])],
    dials: { 2: level() },
    strip: strip.layer,
  });
}

describe("starting the test deck", () => {
  it("starts at a local time, ISO without a zone, and refuses any other", async () => {
    const live = await startDeck(deck(), { at: AT });
    expect(live.page).toBe("first");
    await expect(startDeck(deck(), { at: "2026-11-02T10:40Z" })).rejects.toThrow(RangeError);
    await expect(startDeck(deck(), { at: "yesterday" })).rejects.toThrow(RangeError);
  });

  it("serves the data each source is given from the start; a polled source nothing served reads undefined, an event source reads no events", async () => {
    const served = await startDeck(deck(), { at: AT, data: [serving(counts, { overdue: 3 })] });
    expect(served.key(0, 0).texts).toEqual(["3"]);
    const bare = await startDeck(deck(), { at: AT });
    expect(bare.key(0, 0).texts).toEqual(["…"]);
    expect(bare.key(0, 4).texts).toEqual(["0 pings"]);
  });

  it("rejects data outside a source's shape with the deck's refusal", async () => {
    await expect(startDeck(deck(), { at: AT, data: [serving(counts, { overdue: "many" as unknown as number })] })).rejects.toThrow(/counts/);
  });
});

describe("a key", () => {
  it("shows its tree and the text in it, read when asked", async () => {
    const live = await startDeck(deck(), { at: AT });
    const counterKey = live.key(0, 1);
    expect(counterKey.shows).toEqual(label("0"));
    await counterKey.tap();
    expect(counterKey.shows).toEqual(label("1"));
    expect(counterKey.texts).toEqual(["1"]);
  });

  it("tap fires the tap, hold fires the hold, and both are recorded without running", async () => {
    const live = await startDeck(deck(), { at: AT, data: [serving(counts, { overdue: 2 })] });
    await live.key(0, 0).tap();
    await live.key(0, 0).hold();
    expect(live.fired).toEqual([{ action: "complete", payload: "task-1" }, { action: "nudge" }]);
    expect(completed).toEqual([]);
  });

  it("hold passes the hold threshold on the deck clock", async () => {
    const live = await startDeck(deck(), { at: AT });
    await live.key(0, 3).tap();
    expect(live.key(0, 3).texts).toEqual(["toast"]);
    await live.advance(HOLD_MS);
    expect(live.key(0, 3).texts).toEqual(["toast"]);
  });
});

describe("a run and its expected change", () => {
  it("lays the expected change over the data while the run is open", async () => {
    const live = await startDeck(deck(), { at: AT, data: [serving(counts, { overdue: 2 })] });
    await live.key(0, 0).tap();
    expect(live.key(0, 0).texts).toEqual(["1 expected"]);
  });

  it("serve settles the run as worked and shows what the source reports", async () => {
    const live = await startDeck(deck(), { at: AT, data: [serving(counts, { overdue: 2 })] });
    await live.key(0, 0).tap();
    await live.serve(counts, { overdue: 1 });
    expect(live.key(0, 0).texts).toEqual(["1"]);
  });

  it("failRun drops the expected change, and rejects when no run of the action is open", async () => {
    const live = await startDeck(deck(), { at: AT, data: [serving(counts, { overdue: 2 })] });
    await live.key(0, 0).tap();
    await live.failRun(complete, "the app refused");
    expect(live.key(0, 0).texts).toEqual(["2"]);
    await expect(live.failRun(complete, "again")).rejects.toThrow(/complete/);
  });

  it("fail marks the source stale and keeps its data", async () => {
    const live = await startDeck(deck(), { at: AT, data: [serving(counts, { overdue: 2 })] });
    await live.fail(counts, "not running");
    expect(live.key(0, 0).texts).toEqual(["2 stale"]);
    await live.serve(counts, { overdue: 4 });
    expect(live.key(0, 0).texts).toEqual(["4"]);
  });
});

describe("an event source", () => {
  it("emit delivers events, disconnect marks it stale until the next emit", async () => {
    const live = await startDeck(deck(), { at: AT });
    await live.emit(pings, { n: 1 });
    await live.emit(pings, { n: 2 });
    expect(live.key(0, 4).texts).toEqual(["2 pings"]);
    await live.disconnect(pings);
    expect(live.key(0, 4).texts).toEqual(["2 pings stale"]);
    await live.emit(pings, { n: 3 });
    expect(live.key(0, 4).texts).toEqual(["3 pings"]);
  });
});

describe("the clock", () => {
  it("advance moves the deck clock, and an expiry happens on the way", async () => {
    const live = await startDeck(deck(), { at: AT });
    await live.key(0, 3).tap();
    expect(live.key(0, 3).texts).toEqual(["toast"]);
    await live.advance(999);
    expect(live.key(0, 3).texts).toEqual(["toast"]);
    await live.advance(1);
    expect(live.key(0, 3).texts).toEqual(["quiet"]);
  });
});

describe("pages", () => {
  it("a press that shows a page shows it, and flipTo follows the device", async () => {
    const live = await startDeck(deck(), { at: AT });
    await live.key(0, 2).tap();
    expect(live.page).toBe("second");
    expect(live.key(1, 1).texts).toEqual(["0"]);
    await live.flipTo("first");
    expect(live.page).toBe("first");
  });

  it("refuses to flip to a page the deck lacks", async () => {
    const live = await startDeck(deck(), { at: AT });
    await expect(async () => live.flipTo("third")).rejects.toThrow(/third/);
  });
});

describe("a dial and the strip", () => {
  it("turn is clockwise positive, press and hold are told apart, and the slice shows the dial", async () => {
    const live = await startDeck(deck(), { at: AT });
    expect(live.dial(2).texts).toEqual(["level 5"]);
    await live.dial(2).turn(3);
    expect(live.dial(2).shows).toEqual(label("level 8"));
    await live.dial(2).turn(-1);
    expect(live.dial(2).texts).toEqual(["level 7"]);
    await live.dial(2).press();
    expect(live.dial(2).texts).toEqual(["level 5"]);
    await live.dial(2).hold();
    expect(live.fired).toEqual([{ action: "nudge" }]);
  });

  it("a touch reaches the dial while the strip layer draws nothing, and the layer while it draws", async () => {
    const live = await startDeck(deck(), { at: AT });
    expect(live.strip.layer).toBeNull();
    expect(live.strip.texts).toEqual([]);
    await live.dial(2).touch();
    expect(live.fired).toEqual([{ action: "complete", payload: "touched" }]);
    await live.key(0, 5).tap();
    expect(live.strip.layer).toEqual(label("banner"));
    expect(live.strip.texts).toEqual(["banner"]);
    await live.strip.tap();
    expect(live.fired).toEqual([{ action: "complete", payload: "touched" }, { action: "nudge" }]);
  });
});

describe("a replug", () => {
  it("keeps what the test served, since only the test answers a fetch", async () => {
    const live = await startDeck(deck(), { at: AT, data: [serving(counts, { overdue: 2 })] });
    await live.key(0, 1).tap();
    await live.replug();
    expect(live.key(0, 0).texts).toEqual(["2"]);
    expect(live.key(0, 1).texts).toEqual(["1"]);
  });
});
