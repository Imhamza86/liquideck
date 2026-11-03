/**
 * The plugin's surface against the fake deck: the device's events reach the
 * running deck as the contract's inputs, its frames reach the device as
 * images, and nothing is sent that did not change.
 *
 * - A slot that appears is matched to a control by its coordinates and its
 *   image is sent; a slot of another page flips the deck to that page.
 * - A key or dial going down and coming up is a tap or a hold by the deck's
 *   clock, which follows the wall clock the surface is given.
 * - A moving tree is redrawn on the frame tick; a still deck sends nothing
 *   and sets no timer beyond what next falls due.
 * - A refusal at a press is logged, and the plugin goes on.
 * - The deck's page and the device's stay in step: a page the deck moves to
 *   for any reason but a device flip is asked of the device by its index,
 *   the device's answer does not echo back, and late slots from the page it
 *   left do not move the deck back (`findings/08-device-checks.md`).
 *
 * @see https://docs.elgato.com/streamdeck/sdk/references/events-received
 */
import { FRAME_MS, HOLD_MS, IMAGES_PER_SECOND, STREAM_DECK_PLUS_XL, action, at, defineActions, defineDeck, defineSource, dial, key, page, showPage, state, stripLayer, type Node, type World } from "@liquideck/core";
import { describe, expect, it } from "vitest";

import { hostDeck } from "../src/surface.js";
import type { HostedDeck } from "../src/surface.js";
import { FAKE_DEVICE_ID, createFakeSdk } from "./fake-sdk.js";
import type { FakeSdk } from "./fake-sdk.js";

/** A tree that shows one string. */
const label = (text: string): Node => ({ type: "text", x: 72, y: 72, children: [text] });

/** A world that records runs and answers nothing. */
function recording(): { readonly world: World; readonly fired: string[] } {
  const fired: string[] = [];
  return {
    fired,
    world: {
      perform: (request) => {
        fired.push(`${request.action}${request.hasPayload ? ` ${JSON.stringify(request.payload)}` : ""}`);
        return Promise.resolve(undefined);
      },
      fetch: () => new Promise(() => undefined),
      connect: () => new Promise(() => undefined),
    },
  };
}

/** The wall clock and the timers a test drives by hand. */
interface Time {
  now: number;
  readonly timers: { at: number; fire: () => void }[];
  /** Move the clock, firing each timer at its moment. */
  advance(ms: number): void;
  /** Fire whatever is due now. */
  flush(): void;
}

function fakeTime(): Time {
  const time: Time = {
    now: new Date("2026-11-02T10:40").getTime(),
    timers: [],
    advance(ms) {
      const target = time.now + ms;
      for (;;) {
        const next = time.timers.filter((timer) => timer.at <= target).sort((a, b) => a.at - b.at)[0];
        if (next === undefined) break;
        time.now = Math.max(time.now, next.at);
        time.timers.splice(time.timers.indexOf(next), 1);
        next.fire();
      }
      time.now = target;
    },
    flush() {
      time.advance(0);
    },
  };
  return time;
}

const { fire } = defineActions({ fire: action<string>(() => undefined) });

/** Host a deck on a fake + XL with a hand-driven clock, and let the first frame go out. */
function host(deck: Parameters<typeof hostDeck>[1], withLog?: (line: string, cause?: unknown) => void) {
  const time = fakeTime();
  const sdk: FakeSdk = createFakeSdk({ now: () => time.now, maxBacklogMs: 1_000 });
  const logged: string[] = [];
  const { world, fired } = recording();
  const hosted: HostedDeck = hostDeck(sdk, deck, {
    world,
    log: withLog ?? ((line, cause) => { logged.push(cause === undefined ? line : `${line}: ${cause instanceof Error ? cause.message : JSON.stringify(cause)}`); }),
    now: () => time.now,
    setTimer: (fn, ms) => {
      const timer = { at: time.now + ms, fire: fn };
      time.timers.push(timer);
      return () => { time.timers.splice(time.timers.indexOf(timer), 1); };
    },
  });
  return { time, sdk, hosted, logged, fired };
}

/** A deck of one page with the given key at 0,0, and a second page `away`. */
const oneKey = (control: ReturnType<typeof key>) =>
  defineDeck({ device: STREAM_DECK_PLUS_XL, pages: [page("home", [at(0, 0, control)]), page("away", [at(0, 0, key({ show: () => label("away") }))])] });

describe("slots", () => {
  it("send every visible key's image when the page appears, once, and nothing more while nothing changes", () => {
    const { time, sdk } = host(oneKey(key({ show: () => label("hi") })));
    const contexts = sdk.showPage("home");
    time.flush();
    expect(sdk.calls.filter((call) => call.method === "setImage")).toHaveLength(36);
    expect(sdk.calls.filter((call) => call.method === "setFeedback")).toHaveLength(0);
    expect(sdk.imageAt(contexts.get("key 0,0") ?? "")).toMatch(/^data:image\/svg\+xml;base64,/);
    time.advance(60_000);
    expect(sdk.calls).toHaveLength(36);
  });

  it("send the slices too when the deck draws on the strip", () => {
    const deck = defineDeck({ device: STREAM_DECK_PLUS_XL, pages: [page("p", [])], dials: { 2: dial({ show: () => label("two") }) } });
    const { time, sdk } = host(deck);
    sdk.showPage("p");
    time.flush();
    expect(sdk.calls.filter((call) => call.method === "setFeedback")).toHaveLength(6);
  });

  it("flip the deck to the page the appearing slots belong to, and draw it", () => {
    const { time, sdk, hosted } = host(oneKey(key({ show: () => label("home") })));
    const home = sdk.showPage("home");
    time.flush();
    for (const context of home.values()) sdk.disappear(context);
    const away = sdk.showPage("away");
    time.flush();
    expect(hosted.deck.page).toBe("away");
    expect(hosted.deck.key(0, 0).texts).toEqual(["away"]);
    expect(sdk.imageAt(away.get("key 0,0") ?? "")).not.toBe(sdk.imageAt(home.get("key 0,0") ?? ""));
  });

  it("log a page the deck lacks and go on", () => {
    const { time, sdk, logged } = host(oneKey(key({ show: () => label("home") })));
    sdk.appear({ row: 0, column: 0 }, "Keypad", "nowhere");
    time.flush();
    expect(logged[0]).toContain('The device shows the page "nowhere", but no page has that name.');
    expect(sdk.calls).toHaveLength(1);
    expect(sdk.pageRequests).toEqual([]);
  });

  it("send a hidden control nothing, and its image again when it appears, whether or not it changed", () => {
    const { time, sdk } = host(oneKey(key({ show: () => label("home") })));
    const context = sdk.appear({ row: 0, column: 0 }, "Keypad", "home");
    time.flush();
    sdk.disappear(context);
    const again = sdk.appear({ row: 0, column: 0 }, "Keypad", "home");
    time.flush();
    expect(sdk.calls.map((call) => call.context)).toEqual([context, again]);
  });

  it("send every image again when the device connects", () => {
    const { time, sdk } = host(oneKey(key({ show: () => label("home") })));
    sdk.showPage("home");
    time.flush();
    sdk.connectDevice();
    time.flush();
    expect(sdk.calls).toHaveLength(72);
  });

  it("ignore a slot in a multi-action and a slot off the grid", () => {
    const { time, sdk } = host(oneKey(key({ show: () => label("home") })));
    sdk.appearInMultiAction();
    sdk.appearOnDevice({ row: 9, column: 9 }, 99);
    time.flush();
    expect(sdk.calls).toHaveLength(0);
  });
});

describe("presses", () => {
  const pressable = () => oneKey(key({ show: () => label("k"), down: fire("down"), up: fire("up"), tap: fire("tap"), hold: fire("hold") }));

  it("reach the deck as down and up, a tap when released before HOLD_MS on the wall clock", () => {
    const { time, sdk, fired } = host(pressable());
    const context = sdk.appear({ row: 0, column: 0 }, "Keypad", "home");
    sdk.keyDown(context);
    time.advance(HOLD_MS - 1);
    sdk.keyUp(context);
    expect(fired).toEqual(['fire "down"', 'fire "tap"', 'fire "up"']);
  });

  it("are a hold when released at HOLD_MS or later", () => {
    const { time, sdk, fired } = host(pressable());
    const context = sdk.appear({ row: 0, column: 0 }, "Keypad", "home");
    sdk.keyDown(context);
    time.advance(HOLD_MS);
    sdk.keyUp(context);
    expect(fired).toEqual(['fire "down"', 'fire "hold"', 'fire "up"']);
  });

  it("reach a dial as press, hold, turn and touch, and the strip layer's tap while it draws", () => {
    const showing = state({ initial: false, on: { toggle: (on: boolean) => !on } });
    const deck = defineDeck({
      device: STREAM_DECK_PLUS_XL,
      pages: [page("p", [at(0, 0, key({ show: () => null, tap: showing.toggle() }))])],
      dials: { 3: dial({ show: () => null, press: fire("press"), hold: fire("hold"), turn: (ticks) => fire(`turn ${String(ticks)}`), tap: fire("touch") }) },
      strip: stripLayer({ read: (view) => view.state(showing), show: (on) => (on ? label("layer") : null), tap: fire("layer") }),
    });
    const { time, sdk, fired } = host(deck);
    const contexts = sdk.showPage("p");
    const three = contexts.get("slice 3") ?? "";
    sdk.pressDial(three);
    sdk.dialDown(three);
    time.advance(HOLD_MS);
    sdk.dialUp(three);
    sdk.rotate(three, -2);
    sdk.touch(three);
    sdk.tap(contexts.get("key 0,0") ?? "");
    sdk.touch(contexts.get("slice 1") ?? "");
    expect(fired).toEqual(['fire "press"', 'fire "hold"', 'fire "turn -2"', 'fire "touch"', 'fire "layer"']);
  });

  it("redraw what the press changed, and only that", () => {
    const count = state({ initial: 0, on: { up: (n: number) => n + 1 } });
    const deck = defineDeck({
      device: STREAM_DECK_PLUS_XL,
      pages: [page("p", [at(0, 0, key({ read: (view) => view.state(count), show: (n) => label(String(n)), tap: count.up() })), at(0, 1, key({ show: () => label("still") }))])],
    });
    const { time, sdk } = host(deck);
    const contexts = sdk.showPage("p");
    time.flush();
    const before = sdk.calls.length;
    sdk.tap(contexts.get("key 0,0") ?? "");
    time.flush();
    expect(sdk.calls.slice(before).map((call) => call.context)).toEqual([contexts.get("key 0,0")]);
  });

  it("follow a press that shows a page: the deck's page changes and its keys are drawn on the slots in view", () => {
    const deck = defineDeck({
      device: STREAM_DECK_PLUS_XL,
      pages: [page("home", [at(0, 0, key({ show: () => label("home"), tap: showPage("away") }))]), page("away", [at(0, 0, key({ show: () => label("away") }))])],
    });
    const { time, sdk, hosted } = host(deck);
    const contexts = sdk.showPage("home");
    time.flush();
    sdk.tap(contexts.get("key 0,0") ?? "");
    time.flush();
    expect(hosted.deck.page).toBe("away");
    expect(hosted.deck.key(0, 0).texts).toEqual(["away"]);
  });

  it("log a refusal at a press and go on", () => {
    const deck = oneKey(key({ show: () => label("k"), tap: () => { state({ initial: 0, on: {} }); } }));
    const { time, sdk, logged } = host(deck);
    const context = sdk.appear({ row: 0, column: 0 }, "Keypad", "home");
    sdk.tap(context);
    time.flush();
    expect(logged.some((line) => line.includes("A key coming up was refused: state(...) was made while pressing the key at home 0,0"))).toBe(true);
    expect(sdk.calls).toHaveLength(1);
  });
});

describe("frames", () => {
  const turning = (text: string): Node => ({ type: "animate", period: 1_000, rotate: [0, 360], children: [label(text)] });

  it("redraw a moving tree on the frame tick, and a still deck not at all", () => {
    const { time, sdk } = host(oneKey(key({ show: () => turning("x") })));
    const contexts = sdk.showPage("home");
    time.flush();
    const before = sdk.calls.length;
    time.advance(FRAME_MS * 4);
    const moving = sdk.calls.slice(before);
    expect(moving).toHaveLength(4);
    expect(moving.every((call) => call.context === contexts.get("key 0,0"))).toBe(true);
    expect(new Set(moving.map((call) => call.image)).size).toBe(4);
  });

  it("wake for what next falls due when nothing moves, and draw it then", () => {
    const note = state({ initial: "initial", on: { set: () => "set" }, expires: (value) => (value === "set" ? new Date(new Date("2026-11-02T10:40").getTime() + 5_000) : undefined) });
    const { time, sdk } = host(oneKey(key({ read: (view) => view.state(note), show: (value) => label(value), tap: note.set() })));
    const contexts = sdk.showPage("home");
    time.flush();
    sdk.tap(contexts.get("key 0,0") ?? "");
    time.flush();
    const before = sdk.calls.length;
    time.advance(4_999);
    expect(sdk.calls).toHaveLength(before);
    time.advance(1);
    expect(sdk.calls.slice(before).map((call) => call.context)).toEqual([contexts.get("key 0,0")]);
    expect(time.timers).toEqual([]);
  });

  it("draw when the world answers, which the deck tells the surface", async () => {
    let answer: (data: { n: number }) => void = () => undefined;
    const counter = defineSource({ name: "counter", shape: { n: "integer" }, fetch: () => Promise.resolve({ n: 0 }) });
    const time = fakeTime();
    const sdk = createFakeSdk({ now: () => time.now });
    const world: World = { perform: () => Promise.resolve(undefined), fetch: () => new Promise((resolve) => { answer = resolve; }), connect: () => new Promise(() => undefined) };
    hostDeck(sdk, oneKey(key({ read: (view) => view.data(counter).value?.n, show: (n) => label(String(n)) })), {
      world,
      log: () => undefined,
      now: () => time.now,
      setTimer: (fn, ms) => {
        const timer = { at: time.now + ms, fire: fn };
        time.timers.push(timer);
        return () => { time.timers.splice(time.timers.indexOf(timer), 1); };
      },
    });
    const contexts = sdk.showPage("home");
    time.flush();
    const before = sdk.calls.length;
    answer({ n: 7 });
    await new Promise((resolve) => { setTimeout(resolve, 0); });
    time.flush();
    expect(sdk.calls.slice(before).map((call) => call.context)).toEqual([contexts.get("key 0,0")]);
  });

  it("keep every key moving within the app's image queue: 36 moving keys over a second never wait longer than the fake allows", () => {
    const everywhere = Array.from({ length: 4 }, (_, row) => Array.from({ length: 9 }, (__, column) => at(row, column, key({ show: () => turning(`${String(row)},${String(column)}`) })))).flat();
    const time = fakeTime();
    const sdk = createFakeSdk({ now: () => time.now });
    const { world } = recording();
    hostDeck(sdk, defineDeck({ device: STREAM_DECK_PLUS_XL, pages: [page("p", everywhere)] }), {
      world,
      log: () => undefined,
      now: () => time.now,
      setTimer: (fn, ms) => {
        const timer = { at: time.now + ms, fire: fn };
        time.timers.push(timer);
        return () => { time.timers.splice(time.timers.indexOf(timer), 1); };
      },
    });
    sdk.showPage("p");
    time.advance(1_000);
    // Over the budget at the frame rate, so drawn on the beat: 8 a second for 36 keys, plus the first frame.
    expect(sdk.calls.length).toBeLessThanOrEqual(36 * 9);
    expect(sdk.calls.length).toBeGreaterThanOrEqual(36 * 8);
    expect(36 * 8).toBeLessThan(IMAGES_PER_SECOND);
  });

  it("stop: no timer stays, and nothing more is sent", () => {
    const { time, sdk, hosted } = host(oneKey(key({ show: () => turning("x") })));
    sdk.showPage("home");
    time.flush();
    hosted.stop();
    const before = sdk.calls.length;
    time.advance(1_000);
    expect(sdk.calls).toHaveLength(before);
    expect(time.timers).toEqual([]);
  });
});

describe("the device's page", () => {
  /**
   * The acceptance deck's pages in its order, each with a key at 3,8 that
   * shows the page after it ("Home ›" on work, "‹ Work" on home), and on
   * tasks a key that shows nothing.
   */
  const threePages = () =>
    defineDeck({
      device: STREAM_DECK_PLUS_XL,
      pages: [
        page("work", [at(3, 8, key({ show: () => label("Home ›"), tap: showPage("home") }))]),
        page("home", [at(3, 8, key({ show: () => label("‹ Work"), tap: showPage("work") }))]),
        page("tasks", [at(3, 8, key({ show: () => label("tasks") }))]),
      ],
    });

  /** The device flipping from one page to another, as on a swipe or a switch: the old slots go, the new ones come. */
  function flip(sdk: FakeSdk, from: ReadonlyMap<string, string>, to: string): ReadonlyMap<string, string> {
    for (const context of from.values()) sdk.disappear(context);
    return sdk.showPage(to);
  }

  /** The key at 3,8 on a page's slots. */
  const pageKey = (contexts: ReadonlyMap<string, string>) => contexts.get("key 3,8") ?? "";

  it("ask the device for a page the deck shows on a press, by its index in the deck's pages", () => {
    const { time, sdk, hosted } = host(threePages());
    const work = sdk.showPage("work");
    time.flush();
    sdk.tap(pageKey(work));
    time.flush();
    expect(hosted.deck.page).toBe("home");
    expect(sdk.pageRequests).toEqual([{ device: FAKE_DEVICE_ID, pageIndex: 1 }]);
  });

  it("follow a device flip without asking the device for the page it already shows", () => {
    const { time, sdk, hosted } = host(threePages());
    const work = sdk.showPage("work");
    time.flush();
    flip(sdk, work, "tasks");
    time.flush();
    expect(hosted.deck.page).toBe("tasks");
    expect(sdk.pageRequests).toEqual([]);
  });

  it("take the device's answer to a request for that page, not a flip to echo", () => {
    const { time, sdk, hosted } = host(threePages());
    const work = sdk.showPage("work");
    time.flush();
    sdk.tap(pageKey(work));
    flip(sdk, work, "home");
    time.flush();
    expect(hosted.deck.page).toBe("home");
    expect(sdk.pageRequests).toEqual([{ device: FAKE_DEVICE_ID, pageIndex: 1 }]);
  });

  it("keep the deck's page when a late slot of the page the device is leaving appears before the answer, and follow flips again once it comes", () => {
    const { time, sdk, hosted } = host(threePages());
    const work = sdk.showPage("work");
    time.flush();
    sdk.tap(pageKey(work));
    // A swipe racing the switch: a slot of work appears after the deck asked for home.
    sdk.appear({ row: 0, column: 0 }, "Keypad", "work");
    time.flush();
    expect(hosted.deck.page).toBe("home");
    const home = flip(sdk, work, "home");
    time.flush();
    expect(hosted.deck.page).toBe("home");
    expect(sdk.pageRequests).toEqual([{ device: FAKE_DEVICE_ID, pageIndex: 1 }]);
    flip(sdk, home, "tasks");
    time.flush();
    expect(hosted.deck.page).toBe("tasks");
    expect(sdk.pageRequests).toHaveLength(1);
  });

  it("follow the device to a third page while a request is unanswered, as when the app dropped it", () => {
    const { time, sdk, hosted } = host(threePages());
    const work = sdk.showPage("work");
    time.flush();
    const home = flip(sdk, work, "home");
    time.flush();
    sdk.tap(pageKey(home));
    expect(hosted.deck.page).toBe("work");
    flip(sdk, home, "tasks");
    time.flush();
    expect(hosted.deck.page).toBe("tasks");
    expect(sdk.pageRequests).toEqual([{ device: FAKE_DEVICE_ID, pageIndex: 0 }]);
  });

  it("move the device with a tap on home's ‹ Work, so the next swipe goes from work (regression: finding 08, 11:00:08, the device stayed on home)", () => {
    const { time, sdk, hosted } = host(threePages());
    const work = sdk.showPage("work");
    time.flush();
    const home = flip(sdk, work, "home");
    time.flush();
    sdk.tap(pageKey(home));
    time.flush();
    // Before the fix the device was asked nothing and stayed on home.
    expect(sdk.pageRequests).toEqual([{ device: FAKE_DEVICE_ID, pageIndex: 0 }]);
    const answered = flip(sdk, home, "work");
    time.flush();
    expect(hosted.deck.page).toBe("work");
    // A right-to-left swipe from work now leads to home, as the user expects from what they see.
    flip(sdk, answered, "home");
    time.flush();
    expect(hosted.deck.page).toBe("home");
    expect(sdk.pageRequests).toHaveLength(1);
  });

  it("ask nothing of a device showing a page the deck does not have", () => {
    const { time, sdk, hosted } = host(threePages());
    const work = sdk.showPage("work");
    time.flush();
    // Another profile's slots, as when an older profile stays on the device (finding 08: "p0").
    const foreign = flip(sdk, work, "p0");
    time.flush();
    expect(hosted.deck.page).toBe("work");
    sdk.tap(pageKey(foreign));
    time.flush();
    expect(hosted.deck.page).toBe("home");
    expect(sdk.pageRequests).toEqual([]);
  });

  it("log a request the app refuses and go on", async () => {
    const time = fakeTime();
    const fake = createFakeSdk({ now: () => time.now, maxBacklogMs: 1_000 });
    const logged: string[] = [];
    const hosted = hostDeck({ ...fake, showDevicePage: () => Promise.reject(new Error("not declared")) }, threePages(), {
      world: recording().world,
      log: (line, cause) => { logged.push(`${line}: ${cause instanceof Error ? cause.message : String(cause)}`); },
      now: () => time.now,
      setTimer: (fn, ms) => {
        const timer = { at: time.now + ms, fire: fn };
        time.timers.push(timer);
        return () => { time.timers.splice(time.timers.indexOf(timer), 1); };
      },
    });
    const work = fake.showPage("work");
    time.flush();
    fake.tap(pageKey(work));
    await new Promise((resolve) => { setTimeout(resolve, 0); });
    expect(logged).toEqual([`Failed to ask the device ${FAKE_DEVICE_ID} to show the page "home": not declared`]);
    expect(hosted.deck.page).toBe("home");
  });
});
