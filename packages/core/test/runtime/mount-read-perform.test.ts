/**
 * What a mounted deck does for a caller that has no key: `read` gives a
 * source's reading as a key's `view.data` sees it, and `perform` runs
 * effects as a press does.
 */
import { describe, expect, it } from "vitest";

import { MissingSecretError, STREAM_DECK_PLUS_XL, action, at, defineActions, defineDeck, defineSource, key, mountDeck, openUrl, page, showPage, state, type Reading, type View, type World } from "../../src/index.js";
import { MONDAY, flush, label, oneKey, openApp, recordingWorld, tap } from "./helpers.js";

const counter = defineSource({ name: "counter", shape: { n: "integer" }, fetch: () => Promise.resolve({ n: 0 }) });

describe("MountedDeck.read", () => {
  it("gives the reading a key's view.data sees, with an expected change laid over it", async () => {
    const { complete } = defineActions({ complete: action(() => undefined, { expect: () => counter.patch((data) => ({ n: data.n + 1 })) }) });
    const recording = recordingWorld();
    let seen: Reading<{ n: number }> | undefined;
    const running = mountDeck(
      oneKey(key({ read: (view: View) => { seen = view.data(counter); return seen; }, show: () => label("x"), tap: complete() })),
      { at: MONDAY, world: recording.world },
    );
    running.frame();
    recording.answer(counter, { n: 7 });
    await flush();
    tap(running, 0, 0);
    running.frame();
    expect(seen).toMatchObject({ value: { n: 8 }, expected: true });
    expect(running.read(counter)).toEqual(seen);
  });

  it("gives the reading a key sees for a stale source", async () => {
    let seen: Reading<{ n: number }> | undefined;
    const failing: World = { ...recordingWorld().world, fetch: () => Promise.reject(new Error("down")) };
    const running = mountDeck(oneKey(key({ read: (view: View) => { seen = view.data(counter); return seen; }, show: () => label("x") })), { at: MONDAY, world: failing, log: () => undefined });
    running.frame();
    await flush();
    running.frame();
    expect(seen).toMatchObject({ stale: true });
    expect(running.read(counter)).toEqual(seen);
  });

  it("gives the reading a key sees for a missing secret", async () => {
    const keyed = defineSource({ name: "keyed", secrets: ["apiKey"], shape: { n: "integer" }, fetch: () => Promise.resolve({ n: 0 }) });
    let seen: Reading<{ n: number }> | undefined;
    const missing: World = { ...recordingWorld().world, fetch: () => Promise.reject(new MissingSecretError("keyed", { name: "apiKey", howToStore: "Store it." })) };
    const running = mountDeck(oneKey(key({ read: (view: View) => { seen = view.data(keyed); return seen; }, show: () => label("x") })), { at: MONDAY, world: missing, log: () => undefined });
    running.frame();
    await flush();
    running.frame();
    expect(seen?.missingSecret?.name).toBe("apiKey");
    expect(running.read(keyed)).toEqual(seen);
  });

  it("reads a source no key reads, undefined and not stale before its first report", () => {
    const running = mountDeck(oneKey(key({ show: () => label("x") })), { at: MONDAY, world: recordingWorld().world });
    expect(running.read(counter)).toEqual({ value: undefined, stale: false, expected: false, missingSecret: undefined });
  });

  it("starts a source no key reads, once, and reads the data it reports", async () => {
    const recording = recordingWorld();
    const running = mountDeck(oneKey(key({ show: () => label("x") })), { at: MONDAY, world: recording.world });
    running.read(counter);
    running.read(counter);
    await flush();
    expect(recording.fetched).toEqual([counter]);
    recording.answer(counter, { n: 3 });
    await flush();
    expect(running.read(counter).value).toEqual({ n: 3 });
  });

  it("starts a source once when a key asks first", async () => {
    const recording = recordingWorld();
    const running = mountDeck(oneKey(key({ read: (view: View) => view.data(counter), show: () => label("x") })), { at: MONDAY, world: recording.world });
    running.read(counter);
    await flush();
    expect(recording.fetched).toEqual([counter]);
  });

  it("starts a source once when the mount asks first, then a key starts reading it", async () => {
    const recording = recordingWorld();
    const reading = state({ initial: false, on: { start: () => true } });
    const running = mountDeck(
      oneKey(key({ read: (view: View) => (view.state(reading) ? view.data(counter) : undefined), show: () => label("x") })),
      { at: MONDAY, world: recording.world },
    );
    running.read(counter);
    await flush();
    expect(recording.fetched).toEqual([counter]);
    running.perform(reading.start());
    running.frame();
    await flush();
    expect(recording.fetched).toEqual([counter]);
  });
});

describe("MountedDeck.perform", () => {
  it("runs an action as a press of the same effect does", () => {
    const pressed = recordingWorld();
    tap(mountDeck(oneKey(key({ show: () => label("x"), tap: openApp("a") })), { at: MONDAY, world: pressed.world }), 0, 0);

    const performed = recordingWorld();
    mountDeck(oneKey(key({ show: () => label("x") })), { at: MONDAY, world: performed.world }).perform(openApp("a"));

    expect(performed.runs.map((run) => [run.request.action, run.request.payload, run.request.hasPayload])).toEqual(
      pressed.runs.map((run) => [run.request.action, run.request.payload, run.request.hasPayload]),
    );
  });

  it("runs a list of effects in order and takes nothing as nothing", () => {
    const recording = recordingWorld();
    const running = mountDeck(oneKey(key({ show: () => label("x") })), { at: MONDAY, world: recording.world });
    running.perform(undefined);
    running.perform([openApp("a"), openUrl("https://example.com/inbox")]);
    expect(recording.runs.map((run) => run.request.action)).toEqual(["openApp", "openUrl"]);
  });

  it("shows a page a press would show", () => {
    const running = mountDeck(
      defineDeck({ device: STREAM_DECK_PLUS_XL, pages: [page("first", [at(0, 0, key({ show: () => label("a") }))]), page("second", [at(0, 0, key({ show: () => label("b") }))])] }),
      { at: MONDAY, world: recordingWorld().world },
    );
    expect(running.page).toBe("first");
    running.perform(showPage("second"));
    expect(running.page).toBe("second");
  });

  it("performs a message, changing UI state as a press does", () => {
    const count = state({ initial: 0, on: { up: (n: number) => n + 1 } });
    const running = mountDeck(oneKey(key({ read: (view: View) => view.state(count), show: (n: number) => label(String(n)) })), { at: MONDAY, world: recordingWorld().world });
    expect(running.key(0, 0).texts).toEqual(["0"]);
    running.perform(count.up());
    expect(running.key(0, 0).texts).toEqual(["1"]);
  });

  it("refuses a different action with a name the deck already fires, whole, as a press does", () => {
    const own = defineActions({ openUrl: action<string>(() => undefined) }).openUrl;
    const recording = recordingWorld();
    const running = mountDeck(
      oneKey(key({ show: () => label("a"), tap: openUrl("omnifocus:///forecast") })),
      { at: MONDAY, world: recording.world },
    );
    expect(() => { running.perform([openApp("x"), own("y")]); }).toThrow("different action with that name");
    expect(recording.runs).toEqual([]);
  });

  it("refuses a page no page has, as a press does", () => {
    const running = mountDeck(oneKey(key({ show: () => label("x") })), { at: MONDAY, world: recordingWorld().world });
    expect(() => { running.perform(showPage("nowhere")); }).toThrow('shows the page "nowhere", but no page has that name');
  });
});

describe("a refused set of effects is refused whole", () => {
  const count = state({ initial: 0, on: { up: (n: number) => n + 1 } });

  // Bug (#257): the unknown-page check ran when an effect's turn came, so the effects before it had already started.
  it("perform: an action then an unknown page starts no run", async () => {
    const recording = recordingWorld();
    const running = mountDeck(oneKey(key({ show: () => label("x") })), { at: MONDAY, world: recording.world });
    expect(() => { running.perform([openApp("a"), showPage("nowhere")]); }).toThrow('shows the page "nowhere"');
    await flush();
    expect(recording.runs).toEqual([]);
    expect(running.openRuns).toBe(0);
    expect(running.page).toBe("p");
  });

  it("perform: a message then an unknown page leaves UI state unchanged", () => {
    const running = mountDeck(oneKey(key({ read: (view: View) => view.state(count), show: (n: number) => label(String(n)) })), { at: MONDAY, world: recordingWorld().world });
    expect(() => { running.perform([count.up(), showPage("nowhere")]); }).toThrow('shows the page "nowhere"');
    expect(running.key(0, 0).texts).toEqual(["0"]);
  });

  it("a function press: an action then an unknown page starts no run", async () => {
    const recording = recordingWorld();
    const running = mountDeck(oneKey(key({ show: () => label("x"), tap: () => [openApp("a"), showPage("nowhere")] })), { at: MONDAY, world: recording.world });
    expect(() => { tap(running, 0, 0); }).toThrow('shows the page "nowhere"');
    await flush();
    expect(recording.runs).toEqual([]);
  });

  it("a function press: a message then an unknown page leaves UI state unchanged", () => {
    const running = mountDeck(
      oneKey(key({ read: (view: View) => view.state(count), show: (n: number) => label(String(n)), tap: () => [count.up(), showPage("nowhere")] })),
      { at: MONDAY, world: recordingWorld().world },
    );
    expect(() => { tap(running, 0, 0); }).toThrow('shows the page "nowhere"');
    expect(running.key(0, 0).texts).toEqual(["0"]);
  });

  it("names who showed the page: the mount's perform, not a press", () => {
    const running = mountDeck(oneKey(key({ show: () => label("x") })), { at: MONDAY, world: recordingWorld().world });
    expect(() => { running.perform(showPage("nowhere")); }).toThrow("The mount's perform shows the page");
  });
});
