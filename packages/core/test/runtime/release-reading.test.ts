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

import { HOLD_MS, STREAM_DECK_PLUS_XL, action, at, container, defineActions, defineDeck, defineSource, dial, key, mountDeck, page, showPage, state, type Deck, type Key, type Message, type Reading } from "../../src/index.js";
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

describe("a release where a container's showing and a key placed beneath it changed places since the down", () => {
  it("is the press of the placed key a contained key's down uncovered, given what that key reads at the release", () => {
    const open = state({ initial: true, on: { close: () => false } });
    const closing = key({ read: () => "closing's reading", show: () => label("close"), down: open.close(), tap: (it) => saw(it) });
    const menu = container({ area: { rows: 1, columns: 1 }, shows: (view) => (view.state(open) ? "menu" : undefined), content: () => [closing] });
    const beneath = key({ read: () => "beneath's reading", show: () => label("beneath"), tap: (it) => saw(it) });
    const { running, world } = mount(defineDeck({ device: STREAM_DECK_PLUS_XL, pages: [page("p", [at(0, 0, beneath), at(0, 0, menu)])] }));
    running.keyDown(0, 0);
    expect(running.key(0, 0).texts).toEqual(["beneath"]);
    running.keyUp(0, 0);
    expect(seen(world)).toEqual(["beneath's reading"]);
  });

  it("is the press of the contained key at the place when the placed key's down opened a container over it, given what that key reads at the release", () => {
    const open = state({ initial: false, on: { open: () => true } });
    const opening = key({ read: () => "opening's reading", show: () => label("open"), down: open.open(), tap: (it) => saw(it) });
    const choice = key({ read: () => "choice's reading", show: () => label("choice"), tap: (it) => saw(it) });
    const menu = container({ area: { rows: 1, columns: 1 }, shows: (view) => (view.state(open) ? "menu" : undefined), content: () => [choice] });
    const { running, world } = mount(defineDeck({ device: STREAM_DECK_PLUS_XL, pages: [page("p", [at(0, 0, opening), at(0, 0, menu)])] }));
    running.keyDown(0, 0);
    expect(running.key(0, 0).texts).toEqual(["choice"]);
    running.keyUp(0, 0);
    expect(seen(world)).toEqual(["choice's reading"]);
  });
});

describe("a release where nothing sits since the down", () => {
  it("does nothing when a contained key's down closed its container with nothing placed beneath", () => {
    const open = state({ initial: true, on: { close: () => false } });
    const closing = key({ read: () => "closing's reading", show: () => label("close"), down: open.close(), tap: (it) => saw(it), up: (it) => saw(`up ${it}`) });
    const menu = container({ area: { rows: 1, columns: 1 }, shows: (view) => (view.state(open) ? "menu" : undefined), content: () => [closing] });
    const { running, world } = mount(defineDeck({ device: STREAM_DECK_PLUS_XL, pages: [page("p", [at(0, 0, menu)])] }));
    running.keyDown(0, 0);
    expect(running.key(0, 0).texts).toEqual([]);
    running.keyUp(0, 0);
    expect(seen(world)).toEqual([]);
  });

  it("does nothing when a contained key's down showed a page with nothing at that place", () => {
    const leaving = key({ read: () => "leaving's reading", show: () => label("go"), down: showPage("empty"), tap: (it) => saw(it), up: (it) => saw(`up ${it}`) });
    const box = container({ area: { rows: 1, columns: 1 }, shows: () => "box", content: () => [leaving] });
    const { running, world } = mount(defineDeck({ device: STREAM_DECK_PLUS_XL, pages: [page("p", [at(0, 0, box)]), page("empty", [])] }));
    running.keyDown(0, 0);
    expect(running.page).toBe("empty");
    running.keyUp(0, 0);
    expect(seen(world)).toEqual([]);
  });

  it("does nothing when a placed key's down showed a page with nothing at that place", () => {
    const leaving = key({ read: () => "leaving's reading", show: () => label("go"), down: showPage("empty"), tap: (it) => saw(it), up: (it) => saw(`up ${it}`) });
    const { running, world } = mount(defineDeck({ device: STREAM_DECK_PLUS_XL, pages: [page("p", [at(0, 0, leaving)]), page("empty", [])] }));
    running.keyDown(0, 0);
    running.keyUp(0, 0);
    expect(seen(world)).toEqual([]);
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


describe("a key a container builds from the view, whose keys are built anew when what they read changes", () => {
  /** A container over 0,0 that always shows one item, and builds its key from the level each time the level changes. */
  const levelRow = (keyFor: (reading: Reading<{ readonly n: number }>) => Key) =>
    container({ area: { rows: 1, columns: 1 }, shows: () => "level", content: () => (view) => [keyFor(view.data(level))] });

  /** A key built from a reading the container took, as a list's keys are built from their items. */
  const builtFrom = (reading: Reading<{ readonly n: number }>) =>
    key({ read: () => reading, show: (it) => label(word(it)), tap: (it) => saw(`tap ${word(it)}`), up: (it) => saw(`up ${word(it)}`) });

  it("gives tap and up what the key read at down, though a fetch landing before the release built the key anew", async () => {
    const { running, world } = mount(defineDeck({ device: STREAM_DECK_PLUS_XL, pages: [page("p", [at(0, 0, levelRow(builtFrom))])] }));
    running.keyDown(0, 0);
    world.answer(level, { n: 3 });
    await flush();
    expect(running.key(0, 0).texts).toEqual(["3"]);
    running.keyUp(0, 0);
    expect(seen(world)).toEqual(["tap none", "up none"]);
  });

  it("gives tap what the key read at down, though the key's own down changed what the container reads", () => {
    const live = state({ initial: false, on: { goLive: () => true } });
    const talk = container({
      area: { rows: 1, columns: 1 },
      shows: () => "mic",
      content: () => (view) => {
        const now = view.state(live);
        return [key({ read: () => now, show: (it) => label(it ? "live" : "muted"), down: (it) => (it ? [] : live.goLive()), tap: (it) => saw(`tap ${it ? "live" : "muted"}`) })];
      },
    });
    const { running, world } = mount(defineDeck({ device: STREAM_DECK_PLUS_XL, pages: [page("p", [at(0, 0, talk)])] }));
    running.keyDown(0, 0);
    expect(running.key(0, 0).texts).toEqual(["live"]);
    running.keyUp(0, 0);
    expect(seen(world)).toEqual(["tap muted"]);
  });

  it("gives tap what the key's own read of the view returned at down, though its down rebuilt it and the view now reads otherwise", () => {
    const live = state({ initial: false, on: { goLive: () => true } });
    const talk = container({
      area: { rows: 1, columns: 1 },
      shows: () => "mic",
      content: () => (view) => {
        const shown = view.state(live) ? "live" : "muted";
        return [key({ read: (now) => now.state(live), show: () => label(shown), down: (it) => (it ? [] : live.goLive()), tap: (it) => saw(`tap ${it ? "live" : "muted"}`) })];
      },
    });
    const { running, world } = mount(defineDeck({ device: STREAM_DECK_PLUS_XL, pages: [page("p", [at(0, 0, talk)])] }));
    running.keyDown(0, 0);
    expect(running.key(0, 0).texts).toEqual(["live"]);
    running.keyUp(0, 0);
    expect(seen(world)).toEqual(["tap muted"]);
  });

  it("gives the pressed key's tap what its read of the view returned at down, though the content laid another key there since", () => {
    const editing = state({ initial: false, on: { edit: () => true } });
    const viewing = key({ read: (view) => view.state(editing), show: () => label("view"), down: editing.edit(), tap: (it) => saw(`view tap ${it ? "editing" : "viewing"}`) });
    const edit = key({ read: () => "edit's reading", show: () => label("edit"), tap: (it) => saw(it) });
    const note = container({ area: { rows: 1, columns: 1 }, shows: () => "note", content: () => (view) => [view.state(editing) ? edit : viewing] });
    const { running, world } = mount(defineDeck({ device: STREAM_DECK_PLUS_XL, pages: [page("p", [at(0, 0, note)])] }));
    running.keyDown(0, 0);
    expect(running.key(0, 0).texts).toEqual(["edit"]);
    running.keyUp(0, 0);
    expect(seen(world)).toEqual(["view tap viewing"]);
  });

  it("gives the key at the release what it reads at the release when the container shows another item, since it was not the key pressed", () => {
    const shown = state({ initial: "first", on: { next: () => "second" } });
    const turns = container({
      area: { rows: 1, columns: 1 },
      shows: (view) => view.state(shown),
      content: (item) => [key({ read: () => `${item}'s reading`, show: () => label(item), down: item === "first" ? shown.next() : [], tap: (it) => saw(it) })],
    });
    const { running, world } = mount(defineDeck({ device: STREAM_DECK_PLUS_XL, pages: [page("p", [at(0, 0, turns)])] }));
    running.keyDown(0, 0);
    expect(running.key(0, 0).texts).toEqual(["second"]);
    running.keyUp(0, 0);
    expect(seen(world)).toEqual(["second's reading"]);
  });

  it("finishes the press of the key pressed, on its own reading, when its down made the content lay another key there", () => {
    const editing = state({ initial: false, on: { edit: () => true } });
    const viewing = key({ read: () => 42, show: () => label("view"), down: editing.edit(), tap: (n) => saw(`view tap ${String(n)}`), up: (n) => saw(`view up ${String(n)}`) });
    const edit = key({ read: () => ({ title: "draft" }), show: () => label("edit"), tap: (it) => saw(`edit tap ${it.title.toUpperCase()}`), up: (it) => saw(`edit up ${it.title}`) });
    const note = container({ area: { rows: 1, columns: 1 }, shows: () => "note", content: () => (view) => [view.state(editing) ? edit : viewing] });
    const { running, world } = mount(defineDeck({ device: STREAM_DECK_PLUS_XL, pages: [page("p", [at(0, 0, note)])] }));
    running.keyDown(0, 0);
    expect(running.key(0, 0).texts).toEqual(["edit"]);
    running.keyUp(0, 0);
    expect(seen(world)).toEqual(["view tap 42", "view up 42"]);
    // The next press is the key the container lays now, on its own reading.
    running.keyDown(0, 0);
    running.keyUp(0, 0);
    expect(seen(world)).toEqual(["view tap 42", "view up 42", "edit tap DRAFT", "edit up draft"]);
  });

  it("finishes the press of the key pressed when its down left the content no key at that place", () => {
    const gone = state({ initial: false, on: { go: () => true } });
    const leaving = key({ read: () => "leaving's reading", show: () => label("leaving"), down: gone.go(), tap: (it) => saw(it) });
    const shrinking = container({ area: { rows: 1, columns: 1 }, shows: () => "list", content: () => (view) => (view.state(gone) ? [] : [leaving]) });
    const { running, world } = mount(defineDeck({ device: STREAM_DECK_PLUS_XL, pages: [page("p", [at(0, 0, shrinking)])] }));
    running.keyDown(0, 0);
    expect(running.key(0, 0).texts).toEqual([]);
    running.keyUp(0, 0);
    expect(seen(world)).toEqual(["leaving's reading"]);
  });

  it("does nothing at the release when the key pressed has nothing to press, though the content laid a key with a tap there since", () => {
    const armed = state({ initial: false, on: { arm: () => true } });
    const display = key({ read: () => "display's reading", show: () => label("display") });
    const fire = key({ read: () => "fire's reading", show: () => label("fire"), tap: (it) => saw(`tap ${it}`), up: (it) => saw(`up ${it}`) });
    const panel = container({ area: { rows: 1, columns: 1 }, shows: () => "panel", content: () => (view) => [view.state(armed) ? fire : display] });
    const { running, world } = mount(defineDeck({ device: STREAM_DECK_PLUS_XL, pages: [page("p", [at(0, 0, panel)])] }));
    running.keyDown(0, 0);
    running.perform(armed.arm());
    expect(running.key(0, 0).texts).toEqual(["fire"]);
    running.keyUp(0, 0);
    expect(seen(world)).toEqual([]);
    // The next press is of the key laid there now.
    running.keyDown(0, 0);
    running.keyUp(0, 0);
    expect(seen(world)).toEqual(["tap fire's reading", "up fire's reading"]);
  });

  it("does nothing at the release of a press on a cell the showing left empty, though a fetch laid a key there since", async () => {
    const item = key({ read: (view) => view.data(level), show: (reading) => label(word(reading)), tap: (reading) => saw(`tap ${word(reading)}`), up: (reading) => saw(`up ${word(reading)}`) });
    const list = container({ area: { rows: 1, columns: 1 }, shows: () => "list", content: () => (view) => (view.data(level).value === undefined ? [] : [item]) });
    const { running, world } = mount(defineDeck({ device: STREAM_DECK_PLUS_XL, pages: [page("p", [at(0, 0, list)])] }));
    running.keyDown(0, 0);
    world.answer(level, { n: 3 });
    await flush();
    expect(running.key(0, 0).texts).toEqual(["3"]);
    running.keyUp(0, 0);
    expect(seen(world)).toEqual([]);
  });

  it("gives the key at the release what it reads at the release when another page's container, showing the same item, now sits there", async () => {
    const twoPages = defineDeck({ device: STREAM_DECK_PLUS_XL, pages: [page("first", [at(0, 0, levelRow(builtFrom))]), page("second", [at(0, 0, levelRow(builtFrom))])] });
    const { running, world } = mount(twoPages);
    running.keyDown(0, 0);
    world.answer(level, { n: 3 });
    await flush();
    running.perform(showPage("second"));
    running.keyUp(0, 0);
    expect(seen(world)).toEqual(["tap 3", "up 3"]);
  });

  it("counts one container placed on two pages as two controls, so a release on the other page reads afresh", async () => {
    const row = levelRow(builtFrom);
    const { running, world } = mount(defineDeck({ device: STREAM_DECK_PLUS_XL, pages: [page("first", [at(0, 0, row)]), page("second", [at(0, 0, row)])] }));
    running.keyDown(0, 0);
    world.answer(level, { n: 3 });
    await flush();
    running.perform(showPage("second"));
    running.keyUp(0, 0);
    expect(seen(world)).toEqual(["tap 3", "up 3"]);
  });

  it("gives the key at the release what it reads at the release when the container closed and showed the same item again, since that is another showing", () => {
    const open = state({ initial: true, on: { close: () => false, reopen: () => true } });
    let showings = 0;
    const reopening = container({
      area: { rows: 1, columns: 1 },
      shows: (view) => (view.state(open) ? "a" : undefined),
      content: (item) => {
        showings += 1;
        const showing = showings;
        return [key({ read: () => `showing ${String(showing)} of ${item}`, show: () => label(`showing ${String(showing)}`), tap: (it) => saw(it) })];
      },
    });
    const { running, world } = mount(defineDeck({ device: STREAM_DECK_PLUS_XL, pages: [page("p", [at(0, 0, reopening)])] }));
    running.keyDown(0, 0);
    running.perform(open.close());
    expect(running.key(0, 0).texts).toEqual([]);
    running.perform(open.reopen());
    expect(running.key(0, 0).texts).toEqual(["showing 2"]);
    running.keyUp(0, 0);
    expect(seen(world)).toEqual(["showing 2 of a"]);
  });
});

describe("a press whose read throws at the down", () => {
  /** A read that works until the test breaks it, so the deck draws and the press then fails to read. */
  const breakable = () => {
    const at = { broken: false };
    const read = () => {
      if (at.broken) throw new Error("no reading");
      return "ok";
    };
    return { at, read };
  };

  it("is refused once, at the down: a key with only a tap does nothing at its release", () => {
    const { at: reading, read } = breakable();
    const { running, world } = mount(defineDeck({ device: STREAM_DECK_PLUS_XL, pages: [page("p", [at(0, 0, key({ read, show: () => label("k"), tap: (it) => saw(it), up: (it) => saw(it) }))])] }));
    reading.broken = true;
    expect(() => { running.keyDown(0, 0); }).toThrow("no reading");
    expect(() => { running.keyUp(0, 0); }).not.toThrow();
    expect(seen(world)).toEqual([]);
  });

  it("is refused once, at the down: a dial does nothing at its release", () => {
    const { at: reading, read } = breakable();
    const { running, world } = mount(defineDeck({ device: STREAM_DECK_PLUS_XL, pages: [page("p", [])], dials: { 3: dial({ read, show: () => label("d"), press: (it) => saw(it) }) } }));
    reading.broken = true;
    expect(() => { running.dialDown(3); }).toThrow("no reading");
    expect(() => { running.dialUp(3); }).not.toThrow();
    expect(seen(world)).toEqual([]);
  });

  it("does not stop the next press, which reads afresh at its own down", () => {
    const { at: reading, read } = breakable();
    const { running, world } = mount(defineDeck({ device: STREAM_DECK_PLUS_XL, pages: [page("p", [at(0, 0, key({ read, show: () => label("k"), tap: (it) => saw(it) }))])] }));
    reading.broken = true;
    expect(() => { running.keyDown(0, 0); }).toThrow("no reading");
    running.keyUp(0, 0);
    reading.broken = false;
    running.keyDown(0, 0);
    running.keyUp(0, 0);
    expect(seen(world)).toEqual(["ok"]);
  });

  it("refuses only the key that could not read: a release where another key now sits reads that key and performs", () => {
    const { at: reading, read } = breakable();
    const refusing = key({ read, show: () => label("k"), tap: (it) => saw(it) });
    const other = key({ read: () => "other's reading", show: () => label("other"), tap: (it) => saw(it), up: (it) => saw(`up ${it}`) });
    const { running, world } = mount(defineDeck({ device: STREAM_DECK_PLUS_XL, pages: [page("first", [at(0, 0, refusing)]), page("second", [at(0, 0, other)])] }));
    reading.broken = true;
    expect(() => { running.keyDown(0, 0); }).toThrow("no reading");
    running.perform(showPage("second"));
    running.keyUp(0, 0);
    expect(seen(world)).toEqual(["other's reading", "up other's reading"]);
  });

  it("stays refused at the release though the read works again by then, while the key shows what it reads now", () => {
    const fault = state({ initial: false, on: { set: (_: boolean, { payload }: Message<boolean>) => payload } });
    const faulty = key({
      read: (view) => {
        if (view.state(fault)) throw new Error("no reading");
        return "ok";
      },
      show: (it) => label(it),
      tap: (it) => saw(it),
      up: (it) => saw(`up ${it}`),
    });
    const { running, world } = mount(defineDeck({ device: STREAM_DECK_PLUS_XL, pages: [page("p", [at(0, 0, faulty)])] }));
    running.perform(fault.set(true));
    expect(() => { running.keyDown(0, 0); }).toThrow("no reading");
    running.perform(fault.set(false));
    expect(running.key(0, 0).texts).toEqual(["ok"]);
    running.keyUp(0, 0);
    expect(seen(world)).toEqual([]);
  });
});

describe("a control with only some of its presses keeps its reading for the ones it has", () => {
  it("gives a key with only up what it read at down", async () => {
    const onlyUp = key({ read: (view) => view.data(level), show: (reading) => label(word(reading)), up: (reading) => saw(`up ${word(reading)}`) });
    const { running, world } = mount(defineDeck({ device: STREAM_DECK_PLUS_XL, pages: [page("p", [at(0, 0, onlyUp)])] }));
    running.keyDown(0, 0);
    world.answer(level, { n: 3 });
    await flush();
    running.keyUp(0, 0);
    expect(seen(world)).toEqual(["up none"]);
  });

  it("gives a key with only hold what it read at down", async () => {
    const onlyHold = key({ read: (view) => view.data(level), show: (reading) => label(word(reading)), hold: (reading) => saw(`hold ${word(reading)}`) });
    const { running, world } = mount(defineDeck({ device: STREAM_DECK_PLUS_XL, pages: [page("p", [at(0, 0, onlyHold)])] }));
    running.keyDown(0, 0);
    world.answer(level, { n: 3 });
    await flush();
    advance(running, HOLD_MS);
    running.keyUp(0, 0);
    expect(seen(world)).toEqual(["hold none"]);
  });

  it("gives a dial with only hold what it read at down", async () => {
    const onlyHold = dial({ read: (view) => view.data(level), show: (reading) => label(word(reading)), hold: (reading) => saw(`hold ${word(reading)}`) });
    const { running, world } = mount(defineDeck({ device: STREAM_DECK_PLUS_XL, pages: [page("p", [])], dials: { 4: onlyHold } }));
    running.dialDown(4);
    world.answer(level, { n: 3 });
    await flush();
    advance(running, HOLD_MS);
    running.dialUp(4);
    expect(seen(world)).toEqual(["hold none"]);
  });
});

describe("a second down with no up between", () => {
  it("replaces the first down's reading with its own", async () => {
    const { running, world } = mount();
    running.keyDown(0, 0);
    world.answer(level, { n: 3 });
    await flush();
    running.keyDown(0, 0);
    running.keyUp(0, 0);
    expect(seen(world)).toEqual(["tap 3", "up 3"]);
  });

  it("drops the first down's reading though it found no key to read, so the release reads afresh", async () => {
    const twoPages = defineDeck({ device: STREAM_DECK_PLUS_XL, pages: [page("first", [at(0, 0, levelKey)]), page("second", [])] });
    const { running, world } = mount(twoPages);
    running.keyDown(0, 0);
    running.perform(showPage("second"));
    world.answer(level, { n: 3 });
    await flush();
    running.keyDown(0, 0);
    running.perform(showPage("first"));
    running.keyUp(0, 0);
    expect(seen(world)).toEqual(["tap 3", "up 3"]);
  });

  it("replaces the first down's time with its own, so a key released straight after the second down is tapped", async () => {
    const { running, world } = await mountedAt(3);
    running.keyDown(0, 0);
    advance(running, HOLD_MS);
    running.keyDown(0, 0);
    running.keyUp(0, 0);
    expect(seen(world)).toEqual(["tap 3", "up 3"]);
  });

  it("replaces the first down's time with its own, so a dial released straight after the second down is pressed", async () => {
    const { running, world } = await mountedAt(3);
    running.dialDown(1);
    advance(running, HOLD_MS);
    running.dialDown(1);
    running.dialUp(1);
    expect(seen(world)).toEqual(["press 3"]);
  });
});

describe("a release on another page than its down, where the same key sits", () => {
  it("is given what the key read at down, since it is the key pressed", () => {
    // A key placed on two pages has presses that are values, so what it read shows only in whether reading succeeds: here it fails on the second page.
    const shared = key({
      read: (view) => {
        if (view.page === "second") throw new Error("read on the second page");
        return view.page;
      },
      show: () => label("shared"),
      tap: saw("tapped"),
    });
    const { running, world } = mount(defineDeck({ device: STREAM_DECK_PLUS_XL, pages: [page("first", [at(0, 0, shared)]), page("second", [at(0, 0, shared)])] }));
    running.keyDown(0, 0);
    running.perform(showPage("second"));
    running.keyUp(0, 0);
    expect(seen(world)).toEqual(["tapped"]);
  });
});

describe("a dial turned while it is held", () => {
  it("gives its release what it read at down, before the turn changed it", () => {
    const count = state({ initial: 0, on: { add: (n: number, { payload }: Message<number>) => n + payload } });
    const counted = dial({
      read: (view) => view.state(count),
      show: (n) => label(String(n)),
      turn: (ticks) => count.add(ticks),
      press: (n) => saw(`press ${String(n)}`),
    });
    const { running, world } = mount(defineDeck({ device: STREAM_DECK_PLUS_XL, pages: [page("p", [])], dials: { 5: counted } }));
    running.dialDown(5);
    running.dialTurn(5, 2);
    expect(running.dial(5).texts).toEqual(["2"]);
    running.dialUp(5);
    expect(seen(world)).toEqual(["press 0"]);
  });
});

describe("the view a release is handed", () => {
  it("is the view at the release, beside what the key read at down", async () => {
    const both = key({
      read: (view) => view.data(level),
      show: (reading) => label(word(reading)),
      tap: (reading, view) => saw(`read ${word(reading)}, view ${word(view.data(level))}`),
    });
    const { running, world } = mount(defineDeck({ device: STREAM_DECK_PLUS_XL, pages: [page("p", [at(0, 0, both)])] }));
    running.keyDown(0, 0);
    world.answer(level, { n: 3 });
    await flush();
    running.keyUp(0, 0);
    expect(seen(world)).toEqual(["read none, view 3"]);
  });
});

describe("a dial's second down with no up between", () => {
  it("drops the first down's reading though finding the dial throws, so the release reads afresh", () => {
    const count = state({ initial: 0, on: { add: (n: number) => n + 1 } });
    const broken = state({ initial: false, on: { set: (_: boolean, { payload }: Message<boolean>) => payload } });
    // A container whose `shows` throws while `broken` is set, so finding any control on the page throws then.
    const fragile = container({
      area: { rows: 1, columns: 1 },
      shows: (view) => {
        if (view.state(broken)) throw new Error("cannot show");
        return undefined;
      },
      content: () => [],
    });
    const counted = dial({ read: (view) => view.state(count), show: (n) => label(String(n)), press: (n) => saw(`press ${String(n)}`) });
    const { running, world } = mount(defineDeck({ device: STREAM_DECK_PLUS_XL, pages: [page("p", [at(0, 0, fragile)])], dials: { 6: counted } }));
    running.dialDown(6);
    running.perform([count.add(), broken.set(true)]);
    expect(() => { running.dialDown(6); }).toThrow("cannot show");
    running.perform(broken.set(false));
    running.dialUp(6);
    expect(seen(world)).toEqual(["press 1"]);
  });
});

describe("a key's down and its release", () => {
  it("are handed the one reading, read once at the down", () => {
    const handed: unknown[] = [];
    const once = key({
      read: () => ({ fresh: true }),
      show: () => label("k"),
      down: (it) => { handed.push(it); return []; },
      tap: (it) => { handed.push(it); return []; },
      up: (it) => { handed.push(it); return []; },
    });
    const { running } = mount(defineDeck({ device: STREAM_DECK_PLUS_XL, pages: [page("p", [at(0, 0, once)])] }));
    running.keyDown(0, 0);
    running.keyUp(0, 0);
    expect(handed).toHaveLength(3);
    expect(handed[1]).toBe(handed[0]);
    expect(handed[2]).toBe(handed[0]);
  });
});
