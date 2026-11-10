/**
 * What a mounted deck does for a caller that has no key: `read` gives a
 * source's reading as a key's `view.data` sees it, and `perform` runs
 * effects as a press does.
 */
import { describe, expect, it } from "vitest";

import { action, at, defineActions, defineSource, key, mountDeck, openUrl, showPage, type Reading, type View } from "../../src/index.js";
import { MONDAY, flush, label, oneKey, onePage, openApp, recordingWorld, tap } from "./helpers.js";

const counter = defineSource({ name: "counter", shape: { n: "integer" }, fetch: () => Promise.resolve({ n: 0 }) });

describe("MountedDeck.read", () => {
  it("gives the reading a key's view.data sees", async () => {
    const recording = recordingWorld();
    let seen: Reading<{ n: number }> | undefined;
    const running = mountDeck(
      oneKey(key({ read: (view: View) => { seen = view.data(counter); return seen; }, show: () => label("x") })),
      { at: MONDAY, world: recording.world },
    );
    running.frame();
    recording.answer(counter, { n: 7 });
    await flush();
    running.frame();
    expect(running.read(counter)).toEqual(seen);
    expect(running.read(counter).value).toEqual({ n: 7 });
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

  it("starts a source once whether a key or the mount asks first", async () => {
    const keyFirst = recordingWorld();
    const first = mountDeck(oneKey(key({ read: (view: View) => view.data(counter), show: () => label("x") })), { at: MONDAY, world: keyFirst.world });
    first.read(counter);
    await flush();
    expect(keyFirst.fetched).toEqual([counter]);

    const mountFirst = recordingWorld();
    const second = mountDeck(oneKey(key({ read: (view: View) => view.data(counter), show: () => label("x") })), { at: MONDAY, world: mountFirst.world });
    second.read(counter);
    second.frame();
    await flush();
    expect(mountFirst.fetched).toEqual([counter]);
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
    running.perform([openApp("a"), openUrl("omnifocus:///inbox")]);
    expect(recording.runs.map((run) => run.request.action)).toEqual(["openApp", "openUrl"]);
  });

  it("shows a page a press would show", () => {
    const running = mountDeck(
      onePage(at(0, 0, key({ show: () => label("x") }))),
      { at: MONDAY, world: recordingWorld().world },
    );
    expect(() => { running.perform(showPage("p")); }).not.toThrow();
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
