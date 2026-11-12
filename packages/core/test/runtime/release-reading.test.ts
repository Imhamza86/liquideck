/**
 * A release decides from what the control showed when it went down. A key's
 * `tap`, `hold` and `up`, and a dial's `press` and `hold`, are given what
 * `read` returned at the down, not a read at the release: that is the
 * picture the user pressed. Whatever changes the data between the down and
 * the release (the key's own `down`, a fetch that lands, a message), the
 * release still gets the down's reading. The view a press is handed is the
 * view at the release.
 *
 * The runtime's own side of this, on a recording world: here a fetch lands
 * between a down and its release, which the test deck cannot arrange. The
 * test deck's side (a key whose `down` changes its own data) is in the
 * testing package.
 *
 * @see ../../src/controls.ts (`KeySpec`, `DialSpec`)
 */
import { describe, expect, it } from "vitest";

import { HOLD_MS, STREAM_DECK_PLUS_XL, action, at, defineActions, defineDeck, defineSource, dial, key, mountDeck, page, showPage, state, type Deck, type Reading } from "../../src/index.js";
import { MONDAY, flush, label, recordingWorld, type RecordingWorld } from "./helpers.js";

/** A polled source: one number, fetched every 30 s by default. */
const level = defineSource({ name: "level", shape: { n: "integer" }, fetch: () => Promise.resolve({ n: 0 }) });

/** Records what a press was handed, as its payload. */
const { saw } = defineActions({ saw: action<string>(() => undefined) });

/** A reading of the level as a word: its number, or `none` before the first data. */
const word = (reading: Reading<{ readonly n: number }>): string => (reading.value === undefined ? "none" : String(reading.value.n));

/** What each `saw` recorded, in order. */
const seen = (world: RecordingWorld): unknown[] => world.runs.filter((run) => run.request.action === "saw").map((run) => run.request.payload);

/** A key that reads the level, and whose tap, hold and up each record what they were handed. */
const levelKey = key({
  read: (view) => view.data(level),
  show: (reading) => label(word(reading)),
  tap: (reading) => saw(`tap ${word(reading)}`),
  hold: (reading) => saw(`hold ${word(reading)}`),
  up: (reading) => saw(`up ${word(reading)}`),
});

/** A dial that reads the level, and whose press and hold each record what they were handed. */
const levelDial = dial({
  read: (view) => view.data(level),
  show: (reading) => label(word(reading)),
  press: (reading) => saw(`press ${word(reading)}`),
  hold: (reading) => saw(`hold ${word(reading)}`),
});

const deck = defineDeck({ device: STREAM_DECK_PLUS_XL, pages: [page("p", [at(0, 0, levelKey)])], dials: { 1: levelDial } });

/** Mount the deck on a recording world; the first fetch of the level stays open until the test answers it. */
function mount(of: Deck = deck) {
  const world = recordingWorld();
  const running = mountDeck(of, { at: MONDAY, world: world.world });
  return { running, world };
}

/** Mount the deck and answer its first fetch with `n`. */
async function mountedAt(n: number) {
  const mounted = mount();
  mounted.world.answer(level, { n });
  await flush();
  return mounted;
}

/** Move the deck clock on by a number of milliseconds. */
const advance = (running: ReturnType<typeof mount>["running"], ms: number) => { running.advanceTo(new Date(running.clock.getTime() + ms)); };

describe("a key's release, when a fetch lands between its down and its release", () => {
  it("gives tap and up what the key read at down, before the first data arrived", async () => {
    const { running, world } = mount();
    running.keyDown(0, 0);
    world.answer(level, { n: 3 });
    await flush();
    expect(running.key(0, 0).texts).toEqual(["3"]);
    running.keyUp(0, 0);
    expect(seen(world)).toEqual(["tap none", "up none"]);
  });

  it("gives hold and up what the key read at down, though the fetch during the hold changed the data", async () => {
    const { running, world } = await mountedAt(1);
    running.keyDown(0, 0);
    // The level's cadence is the default 30 s, longer than a hold, so the hold lasts until the next fetch.
    advance(running, 30_000);
    world.answer(level, { n: 2 });
    await flush();
    expect(running.key(0, 0).texts).toEqual(["2"]);
    running.keyUp(0, 0);
    expect(seen(world)).toEqual(["hold 1", "up 1"]);
  });

  it("reads afresh at the next down, so the next press sees the new data", async () => {
    const { running, world } = mount();
    running.keyDown(0, 0);
    world.answer(level, { n: 3 });
    await flush();
    running.keyUp(0, 0);
    running.keyDown(0, 0);
    running.keyUp(0, 0);
    expect(seen(world)).toEqual(["tap none", "up none", "tap 3", "up 3"]);
  });
});

describe("a dial's release, when a fetch lands between its down and its release", () => {
  it("gives press what the dial read at down", async () => {
    const { running, world } = mount();
    running.dialDown(1);
    world.answer(level, { n: 4 });
    await flush();
    expect(running.dial(1).texts).toEqual(["4"]);
    running.dialUp(1);
    expect(seen(world)).toEqual(["press none"]);
  });

  it("gives hold what the dial read at down", async () => {
    const { running, world } = await mountedAt(1);
    running.dialDown(1);
    advance(running, 30_000);
    world.answer(level, { n: 5 });
    await flush();
    running.dialUp(1);
    expect(seen(world)).toEqual(["hold 1"]);
  });
});

describe("a release after a message changed what the control reads", () => {
  it("gives the dial's press what it read at down, not the message's new state", () => {
    const count = state({ initial: 0, on: { add: (n: number) => n + 1 } });
    const counted = dial({ read: (view) => view.state(count), show: (n) => label(String(n)), press: (n) => saw(`press ${String(n)}`) });
    const { running, world } = mount(defineDeck({ device: STREAM_DECK_PLUS_XL, pages: [page("p", [])], dials: { 2: counted } }));
    running.dialDown(2);
    running.perform(count.add());
    expect(running.dial(2).texts).toEqual(["1"]);
    running.dialUp(2);
    expect(seen(world)).toEqual(["press 0"]);
  });
});

describe("a release whose place holds another key than at its down", () => {
  it("gives the key at the release what it reads at the release, since it was not the key pressed", () => {
    const pressed = key({ read: () => "first's reading", show: () => label("go"), down: showPage("second") });
    const other = key({ read: () => "second's reading", show: () => label("here"), tap: (it) => saw(it) });
    const { running, world } = mount(defineDeck({ device: STREAM_DECK_PLUS_XL, pages: [page("first", [at(0, 0, pressed)]), page("second", [at(0, 0, other)])] }));
    running.keyDown(0, 0);
    expect(running.page).toBe("second");
    running.keyUp(0, 0);
    expect(seen(world)).toEqual(["second's reading"]);
  });
});

describe("a release with no down", () => {
  it("is a tap given what the key reads at the release", async () => {
    const { running, world } = await mountedAt(6);
    running.keyUp(0, 0);
    running.dialUp(1);
    expect(seen(world)).toEqual(["tap 6", "up 6", "press 6"]);
  });

  it("does not take the reading of an earlier press", async () => {
    const { running, world } = mount();
    running.keyDown(0, 0);
    running.keyUp(0, 0);
    world.answer(level, { n: 7 });
    await flush();
    advance(running, HOLD_MS);
    running.keyUp(0, 0);
    expect(seen(world)).toEqual(["tap none", "up none", "tap 7", "up 7"]);
  });
});

describe("a key with no down, whose data did not change between its down and its release", () => {
  it("gives tap, hold and up what it read, as at any moment of the press", async () => {
    const { running, world } = await mountedAt(8);
    running.keyDown(0, 0);
    running.keyUp(0, 0);
    running.keyDown(0, 0);
    advance(running, HOLD_MS);
    running.keyUp(0, 0);
    expect(seen(world)).toEqual(["tap 8", "up 8", "hold 8", "up 8"]);
  });
});

