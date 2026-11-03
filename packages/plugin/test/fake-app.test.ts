/**
 * The fake app plays the Stream Deck app's part as the app was seen to play
 * it, and fails loudly on what the real app gets wrong silently or was
 * never seen to do.
 *
 * Every expected value here comes from a finding, not from running the fake:
 *
 * - install, page requests, the flip order, swipes and taps:
 *   `findings/08-device-checks.md`, "After #170: install path and page
 *   switching", "App behaviours to emulate";
 * - an undeclared profile and an imported one: `findings/08-device-checks.md`,
 *   "Check 1 and check 4";
 * - a one-page profile swallowing swipes, strip layouts and slots off the
 *   grid: `findings/03-dials-and-touch-strip.md`;
 * - inline SVG and the image FIFO: `findings/01-animation-stress.md`.
 *
 * @see https://docs.elgato.com/streamdeck/sdk/references/manifest
 * @see https://docs.elgato.com/streamdeck/sdk/guides/profiles
 */
import { IMAGES_PER_SECOND, STREAM_DECK_PLUS_XL, at, defineDeck, dial, key, page, type Deck } from "@liquideck/core";
import { describe, expect, it } from "vitest";

import { buildManifest, profilePath } from "../src/manifest.js";
import type { DeckListeners } from "../src/sdk.js";
import { FAKE_DEVICE_ID, INSTALL_CONNECT_MS, INSTALL_SWITCH_MS, INSTALLED_MS, OTHER_DEVICE_ID, SWITCH_DELAY_MS, createFakeApp, seededSwitchDelays, type FakeApp, type FakeAppOptions } from "./fake-app.js";
import { fakeTime, seededRandom, type FakeTime } from "./fake-time.js";

const blank = () => key({ show: () => null });

/** The acceptance deck's three pages, with dials, as the + XL runs were made with. */
const threePages = (): Deck =>
  defineDeck({
    device: STREAM_DECK_PLUS_XL,
    pages: [page("work", [at(0, 0, blank())]), page("home", [at(0, 0, blank())]), page("tasks", [at(0, 0, blank())])],
    dials: { 1: dial({ show: () => null }) },
  });

/** A deck of one page and no dials. */
const onePage = (): Deck => defineDeck({ device: STREAM_DECK_PLUS_XL, pages: [page("only", [at(0, 0, blank())])] });

const SVG = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"/>').toString("base64");
const GOOD_IMAGE = `data:image/svg+xml;base64,${SVG}`;

/**
 * A fake app whose events are written down as they come: `appear key r,c page`,
 * `disappear key r,c`, `connect`, `down key r,c`, `up key r,c`.
 */
function recorded(deck: Deck = threePages(), options: Partial<FakeAppOptions> = {}): { app: FakeApp; time: FakeTime; events: string[] } {
  const time = options.time ?? fakeTime();
  const app = createFakeApp({ deck, time, ...options });
  const events: string[] = [];
  const names = new Map<string, string>();
  const nameOf = (context: string) => names.get(context) ?? context;
  const listeners: DeckListeners = {
    slotAppeared(slot) {
      const where = slot.coordinates === undefined ? "nowhere" : slot.controller === "Keypad" ? `key ${String(slot.coordinates.row)},${String(slot.coordinates.column)}` : `dial ${String(slot.coordinates.column + 1)}`;
      names.set(slot.context, where);
      events.push(`appear ${where} ${slot.page ?? "(no page)"}`);
    },
    slotDisappeared: (context) => { events.push(`disappear ${nameOf(context)}`); },
    keyDown: (context) => { events.push(`down ${nameOf(context)}`); },
    keyUp: (context) => { events.push(`up ${nameOf(context)}`); },
    dialRotated: (context, ticks) => { events.push(`turn ${nameOf(context)} ${String(ticks)}`); },
    dialDown: (context) => { events.push(`down ${nameOf(context)}`); },
    dialUp: (context) => { events.push(`up ${nameOf(context)}`); },
    touched: (context) => { events.push(`touch ${nameOf(context)}`); },
    deviceConnected: () => { events.push("connect"); },
  };
  app.listen(listeners);
  return { app, time, events };
}

/** A fake app with the plugin installed and the device on the profile's first page, its events cleared. */
function installed(deck: Deck = threePages(), options: Partial<FakeAppOptions> = {}) {
  const made = recorded(deck, options);
  made.app.install();
  made.time.advance(INSTALLED_MS);
  made.events.length = 0;
  return made;
}

/** The events of one flip onto a page of {@link threePages}, in the order every flip was seen to take. */
function flipEvents(to: string, from?: string): string[] {
  const keys = Array.from({ length: 4 }, (_, row) => Array.from({ length: 9 }, (__, column) => `key ${String(row)},${String(column)}`)).flat();
  const dials = Array.from({ length: 6 }, (_, index) => `dial ${String(index + 1)}`);
  return [
    ...(from === undefined ? [] : keys.map((name) => `disappear ${name}`)),
    ...keys.map((name) => `appear ${name} ${to}`),
    ...(from === undefined ? [] : dials.map((name) => `disappear ${name}`)),
    ...dials.map((name) => `appear ${name} ${to}`),
  ];
}

describe("install", () => {
  it("reports the device connected 207 ms after the plugin starts, then moves it onto page index 0 4,850 ms later: keys, then dials, no disappears", () => {
    const { app, time, events } = recorded();
    app.install();
    time.advance(INSTALL_CONNECT_MS - 1);
    expect(events).toEqual([]);
    time.advance(1);
    expect(events).toEqual(["connect"]);
    time.advance(INSTALL_SWITCH_MS - 1);
    expect(events).toEqual(["connect"]);
    expect(app.shownPage()).toBeUndefined();
    time.advance(1);
    expect(events).toEqual(["connect", ...flipEvents("work")]);
    expect(app.shownPage()).toBe("work");
  });

  it("shows only keys on a deck with no dials and no strip layer, as the profile generator places none there", () => {
    const { app, time, events } = recorded(onePage());
    app.install();
    time.advance(INSTALLED_MS);
    expect(events.filter((event) => event.startsWith("appear key"))).toHaveLength(36);
    expect(events.filter((event) => event.startsWith("appear dial"))).toEqual([]);
  });

  it("refuses install settings no hardware run has tried", () => {
    const time = fakeTime();
    const path = profilePath("Fake deck");
    const manifest = buildManifest("0.0.0.1", { path, deviceType: STREAM_DECK_PLUS_XL });
    const staying = { ...manifest, Profiles: [{ Name: path, DeviceType: manifest.Profiles?.[0]?.DeviceType ?? 0, AutoInstall: true, DontAutoSwitchWhenInstalled: true }] };
    const { app } = recorded(threePages(), { time, manifest: staying });
    expect(() => { app.install(); }).toThrow(/No hardware run has installed/);
  });

  it("refuses to install twice and to run before anything listens", () => {
    const { app } = recorded();
    app.install();
    expect(() => { app.install(); }).toThrow(/already installed/);
    const lonely = createFakeApp({ deck: threePages(), time: fakeTime() });
    expect(() => { lonely.install(); }).toThrow(/host a deck first/);
  });
});

describe("page requests", () => {
  it("resolve at once and flip the device after the delay, never before, in the recorded order", async () => {
    const { app, time, events } = installed(threePages(), { switchDelayMs: 50 });
    await app.showDevicePage(FAKE_DEVICE_ID, 1);
    expect(app.pageRequests).toEqual([{ device: FAKE_DEVICE_ID, pageIndex: 1, at: time.now() }]);
    time.advance(49);
    expect(events).toEqual([]);
    expect(app.pendingSwitches()).toBe(1);
    time.advance(1);
    expect(events).toEqual(flipEvents("home", "work"));
    expect(app.shownPage()).toBe("home");
    expect(app.pendingSwitches()).toBe(0);
  });

  it("take each request's delay from the test", async () => {
    const delays = [123, 30];
    const { app, time } = installed(threePages(), { switchDelayMs: () => delays.shift() ?? 30 });
    await app.showDevicePage(FAKE_DEVICE_ID, 1);
    await app.showDevicePage(FAKE_DEVICE_ID, 2);
    time.advance(30);
    expect(app.shownPage()).toBe("tasks");
    time.advance(93);
    expect(app.shownPage()).toBe("home");
  });

  it("refuse a delay outside the 30–123 ms seen", () => {
    for (const delay of [SWITCH_DELAY_MS.shortest - 1, SWITCH_DELAY_MS.longest + 1]) {
      const { app } = installed(threePages(), { switchDelayMs: delay });
      expect(() => app.showDevicePage(FAKE_DEVICE_ID, 1)).toThrow(RangeError);
    }
  });

  it("draw seeded delays inside the range, the same for the same seed", () => {
    const draw = (seed: number) => {
      const delays = seededSwitchDelays(seededRandom(seed));
      return Array.from({ length: 200 }, () => delays({ device: FAKE_DEVICE_ID, pageIndex: 0, at: 0 }));
    };
    const first = draw(7);
    expect(draw(7)).toEqual(first);
    expect(Math.min(...first)).toBeGreaterThanOrEqual(30);
    expect(Math.max(...first)).toBeLessThanOrEqual(123);
    expect(new Set(first).size).toBeGreaterThan(20);
  });

  it("flip the device afresh when the request is for the page it already shows", async () => {
    const { app, time, events } = installed();
    await app.showDevicePage(FAKE_DEVICE_ID, 0);
    time.advance(SWITCH_DELAY_MS.longest);
    expect(events).toEqual(flipEvents("work", "work"));
  });

  it("fail on a request for a device the app never reported", () => {
    const { app } = recorded();
    expect(() => app.showDevicePage(FAKE_DEVICE_ID, 0)).toThrow(/never reported/);
  });

  it("fail on a page index that is not one of the profile's pages from 0", () => {
    const { app } = installed();
    for (const index of [-1, 1.5, 3]) expect(() => app.showDevicePage(FAKE_DEVICE_ID, index)).toThrow(RangeError);
    expect(app.pageRequests).toEqual([]);
  });

  it("fail on a request for a profile the manifest does not declare, which the app ignores; such a profile is only imported by hand", () => {
    const { app, time, events } = recorded(threePages(), { manifest: { ...buildManifest("0.0.0.1", { path: profilePath("Fake deck"), deviceType: STREAM_DECK_PLUS_XL }), Profiles: [] } });
    app.install();
    time.advance(INSTALLED_MS);
    expect(events).toEqual(["connect"]);
    app.importProfile();
    expect(app.shownPage()).toBe("work");
    expect(() => app.showDevicePage(FAKE_DEVICE_ID, 1)).toThrow(/does not declare/);
  });

  it("refuse an import of a profile the manifest declares", () => {
    const { app } = installed();
    expect(() => { app.importProfile(); }).toThrow(/pack ships no profile to import/);
  });
});

describe("swipes", () => {
  it("flip at once: next to the following page, wrapping from the last to the first", () => {
    const { app, events } = installed();
    app.swipe("next");
    expect(events).toEqual(flipEvents("home", "work"));
    app.swipe("next");
    expect(app.shownPage()).toBe("tasks");
    app.swipe("next");
    expect(app.shownPage()).toBe("work");
  });

  it("flip previous to the page before, wrapping from the first to the last", () => {
    const { app } = installed();
    app.swipe("previous");
    expect(app.shownPage()).toBe("tasks");
    app.swipe("previous");
    expect(app.shownPage()).toBe("home");
  });

  it("do nothing on a one-page profile", () => {
    const { app, events } = installed(onePage());
    app.swipe("next");
    app.swipe("previous");
    expect(events).toEqual([]);
  });

  it("refuse a swipe before the device shows the profile", () => {
    const { app } = recorded();
    expect(() => { app.swipe("next"); }).toThrow(/none of the profile's pages/);
  });

  it("while a switch is pending, both flips happen: the swipe at once from the page shown, the switch at its moment", async () => {
    const { app, time } = installed(threePages(), { switchDelayMs: 100 });
    await app.showDevicePage(FAKE_DEVICE_ID, 1);
    time.advance(10);
    app.swipe("previous");
    expect(app.shownPage()).toBe("tasks");
    time.advance(90);
    expect(app.shownPage()).toBe("home");
  });
});

describe("keys and dials", () => {
  it("tap: the key goes down now and comes up after it is held", () => {
    const { app, time, events } = installed();
    app.tap({ row: 3, column: 8 }, 100);
    expect(events).toEqual(["down key 3,8"]);
    time.advance(99);
    expect(events).toEqual(["down key 3,8"]);
    time.advance(1);
    expect(events).toEqual(["down key 3,8", "up key 3,8"]);
    app.tap({ row: 0, column: 0 });
    expect(events.slice(2)).toEqual(["down key 0,0", "up key 0,0"]);
  });

  it("fail on a key released after its page flipped away, which no run produced", () => {
    const { app } = installed();
    app.keyDown({ row: 0, column: 0 });
    app.swipe("next");
    expect(() => { app.keyUp({ row: 0, column: 0 }); }).toThrow(/released after its page flipped away/);
    expect(() => { app.keyUp({ row: 1, column: 1 }); }).toThrow(/not down/);
  });

  it("deliver turns, presses and touches to the dial's slot on the page shown", () => {
    const { app, events } = installed();
    app.turn(2, -3);
    app.pressDial(2);
    app.touch(5);
    expect(events).toEqual(["turn dial 2 -3", "down dial 2", "up dial 2", "touch dial 5"]);
  });

  it("fail on a dial the page has none of", () => {
    const { app } = installed(onePage());
    expect(() => { app.turn(1, 1); }).toThrow(/has no dial 1/);
  });

  it("replug: report the device connected, and no slot events", () => {
    const { app, events } = installed();
    app.replug();
    expect(events).toEqual(["connect"]);
  });

  it("report an action placed by hand on another device as a slot with no page", () => {
    const { app, events } = installed();
    app.placeOnAnotherDevice({ row: 9, column: 9 }, 99);
    expect(events).toEqual(["appear key 9,9 (no page)"]);
    expect(() => app.showDevicePage(OTHER_DEVICE_ID, 0)).not.toThrow();
  });
});

describe("images", () => {
  it("records each image sent to a visible slot", async () => {
    const { app } = installed();
    const context = app.contextAt({ kind: "key", row: 1, column: 2 });
    await app.setImage(context, GOOD_IMAGE);
    expect(app.calls).toEqual([{ method: "setImage", context, image: GOOD_IMAGE }]);
    expect(app.imageAt(context)).toBe(GOOD_IMAGE);
  });

  it("fails on inline SVG, which the app does not render, for a key or a slice", () => {
    const { app } = installed();
    const context = app.contextAt({ kind: "key", row: 0, column: 0 });
    expect(() => app.setImage(context, '<svg xmlns="http://www.w3.org/2000/svg"/>')).toThrow(/inline SVG/);
    expect(() => app.setImage(context, "data:image/svg+xml;utf8,<svg/>")).toThrow(/inline SVG/);
    expect(() => app.setFeedback(app.contextAt({ kind: "slice", dial: 1 }), '<svg xmlns="http://www.w3.org/2000/svg"/>')).toThrow(/inline SVG/);
  });

  it("fails on an image for a slot no longer visible", () => {
    const { app } = installed();
    const context = app.contextAt({ kind: "key", row: 0, column: 0 });
    app.swipe("next");
    expect(() => app.setImage(context, GOOD_IMAGE)).toThrow(/No visible slot/);
  });

  it("records a slice image sent to a dial, and refuses a key image on a dial and a slice image on a key", async () => {
    const { app } = installed();
    const slice = app.contextAt({ kind: "slice", dial: 3 });
    const keyContext = app.contextAt({ kind: "key", row: 0, column: 0 });
    await app.setFeedback(slice, GOOD_IMAGE);
    expect(app.calls).toEqual([{ method: "setFeedback", context: slice, image: GOOD_IMAGE }]);
    expect(() => app.setFeedback(keyContext, GOOD_IMAGE)).toThrow(/only dials/);
    expect(() => app.setImage(slice, GOOD_IMAGE)).toThrow(/is a dial/);
  });

  it("fails when images arrive faster than the app's FIFO drains", async () => {
    const { app } = installed(threePages(), { maxBacklogMs: 51 });
    const context = app.contextAt({ kind: "key", row: 0, column: 0 });
    // The queue takes IMAGES_PER_SECOND images a second, so this many sent at once drain within the 51 ms limit, and the next waits more than a millisecond past it.
    const fits = Math.floor((51 * IMAGES_PER_SECOND) / 1000);
    for (let index = 0; index < fits; index += 1) await app.setImage(context, GOOD_IMAGE);
    expect(() => app.setImage(context, GOOD_IMAGE)).toThrow(/frame budget/);
  });

  it("accepts the same number of images when time passes between them", async () => {
    const { app, time } = installed(threePages(), { maxBacklogMs: 50 });
    const context = app.contextAt({ kind: "key", row: 0, column: 0 });
    for (let index = 0; index < 100; index += 1) {
      time.advance(2);
      await app.setImage(context, GOOD_IMAGE);
    }
    expect(app.calls).toHaveLength(100);
  });

  it("fails on a touch-strip layout item past the slice edge", () => {
    const { app } = installed();
    const slice = app.contextAt({ kind: "slice", dial: 3 });
    expect(() => { app.setFeedbackLayout(slice, { items: [{ key: "title", rect: [0, 0, 200, 100] }] }); }).not.toThrow();
    expect(() => { app.setFeedbackLayout(slice, { items: [{ key: "bar", rect: [150, 0, 60, 20] }] }); }).toThrow(RangeError);
    expect(() => { app.setFeedbackLayout(slice, { items: [{ key: "bar", rect: [0, 90, 20, 20] }] }); }).toThrow(RangeError);
    expect(() => { app.setFeedbackLayout(app.contextAt({ kind: "key", row: 0, column: 0 }), { items: [] }); }).toThrow(/only dials/);
  });
});

describe("what it installs", () => {
  it("is the plugin the pack builds: its profile's pages, in the deck's order", () => {
    const { app } = recorded();
    expect(app.pages).toEqual(["work", "home", "tasks"]);
  });
});
