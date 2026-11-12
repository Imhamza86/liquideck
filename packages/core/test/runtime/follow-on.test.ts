/**
 * A follow-on (`ActionDo.whenWorked`) as the runtime performs it: after
 * what the run resolves to, checked with it as one set, only once the run
 * has worked; read at mount with a press that is a value. Each expected
 * value is written from the TSDoc of `ActionDo.whenWorked`, `Run`, and the
 * refusals listed on `MountedDeck` and `MountOptions.log`.
 *
 * @see ../../src/types.ts `ActionDo.whenWorked`
 * @see ../../src/runtime.ts `MountedDeck`, `MountOptions.log`
 */
import { describe, expect, it } from "vitest";

import { action, at, defineActions, key, mountDeck, showPage, state, type Do, type Effects } from "../../src/index.js";
import { MONDAY, flush, label, oneKey, onePage, openApp, recordingWorld, tap } from "./helpers.js";

const { launch } = defineActions({ launch: action<string>(() => undefined) });

/** A deck with one key whose tap is `tap`, on a recording world, with what it logs. */
function deckWith(tapEffects: Effects | (() => Effects)) {
  const recording = recordingWorld();
  const logged: string[] = [];
  const running = mountDeck(oneKey(key({ show: () => label("x"), tap: tapEffects })), { at: MONDAY, world: recording.world, log: (line) => logged.push(line) });
  const started = () => recording.runs.map(({ request }) => `${request.action} ${String(request.payload)}`);
  return { recording, logged, running, started };
}

describe("whenWorked", () => {
  it("throws a TypeError for a value that no action, message or showPage made", () => {
    expect(() => openApp("a").whenWorked({ kind: "do" })).toThrow(TypeError);
    expect(() => openApp("a").whenWorked([launch("b"), { kind: "do" }])).toThrow(TypeError);
  });

  it("leaves a Do comparing equal to any other Do, with or without a follow-on", () => {
    expect(openApp("a")).toEqual(showPage("p"));
    expect(openApp("a").whenWorked(launch("b"))).toEqual(showPage("p"));
  });

  it("exists only on the Do an action call makes, and not on the Do it returns: a follow-on is given once", () => {
    const mode = state({ initial: 0, on: { end: () => 1 } });
    // @ts-expect-error A message starts no run, so there is nothing for a follow-on to wait on.
    expect(mode.end().whenWorked).toBeUndefined();
    // @ts-expect-error A page shown starts no run either.
    expect(showPage("p").whenWorked).toBeUndefined();
    const followed: Do = openApp("a").whenWorked(launch("b"));
    // @ts-expect-error The Do whenWorked returns carries its follow-on already.
    expect(followed.whenWorked).toBeUndefined();
  });

  it("takes nothing, or an empty list, as no follow-on: the run works and nothing more starts", async () => {
    for (const nothing of [undefined, []] as const) {
      const { running, recording, started, logged } = deckWith(openApp("a").whenWorked(nothing));
      tap(running, 0, 0);
      recording.runs[0]?.work();
      await flush();
      expect(started()).toEqual(["openApp a"]);
      expect(logged).toEqual([]);
    }
  });
});

describe("a run's follow-on", () => {
  it("is performed after what the run resolves to, in order", async () => {
    const { running, recording, started } = deckWith(openApp("a").whenWorked([launch("c"), launch("d")]));
    tap(running, 0, 0);
    expect(started()).toEqual(["openApp a"]);
    recording.runs[0]?.work(launch("b"));
    await flush();
    expect(started()).toEqual(["openApp a", "launch b", "launch c", "launch d"]);
  });

  it("is checked with what the run resolves to as one set: a refusal drops both, logged as the run's", async () => {
    const { running, recording, started, logged } = deckWith(() => openApp("a").whenWorked(showPage("nowhere")));
    tap(running, 0, 0);
    recording.runs[0]?.work(launch("b"));
    await flush();
    expect(started()).toEqual(["openApp a"]);
    expect(running.page).toBe("p");
    expect(logged).toEqual(['the run of openApp: A follow-on effect shows the page "nowhere", but no page has that name. The pages are "p".']);
  });

  it("logs a follow-on message whose handler throws as the run's, after the effects ahead of it ran", async () => {
    const broken = state({ initial: 0, on: { bump: (): number => { throw new Error("the handler broke"); } } });
    const { running, recording, started, logged } = deckWith(() => openApp("a").whenWorked([launch("b"), broken.bump(), launch("c")]));
    tap(running, 0, 0);
    recording.runs[0]?.work();
    await flush();
    expect(started()).toEqual(["openApp a", "launch b"]);
    expect(logged).toEqual(["the run of openApp: the handler broke"]);
  });

  it("may hold an action with a follow-on of its own, performed once that run has worked", async () => {
    const { running, recording, started } = deckWith(openApp("a").whenWorked(launch("b").whenWorked(launch("c"))));
    tap(running, 0, 0);
    recording.runs[0]?.work();
    await flush();
    expect(started()).toEqual(["openApp a", "launch b"]);
    recording.runs[1]?.work();
    await flush();
    expect(started()).toEqual(["openApp a", "launch b", "launch c"]);
  });

  it("is not performed when the deck stops before the run has worked", async () => {
    const { running, recording, started, logged } = deckWith(openApp("a").whenWorked(launch("b")));
    tap(running, 0, 0);
    running.stop();
    recording.runs[0]?.work();
    await flush();
    expect(started()).toEqual(["openApp a"]);
    expect(logged).toEqual([]);
  });

  it("is performed by perform's effects as by a press's", async () => {
    const { running, recording, started } = deckWith(undefined);
    running.perform(openApp("a").whenWorked(launch("b")));
    recording.runs[0]?.work();
    await flush();
    expect(started()).toEqual(["openApp a", "launch b"]);
  });
});

describe("a follow-on in a press that is a value, read at mount", () => {
  it("refuses a key placed twice whose press's follow-on sends a message", () => {
    const mode = state({ initial: 0, on: { end: () => 1 } });
    const leave = key({ show: () => label("x"), tap: openApp("a").whenWorked(mode.end()) });
    expect(() => mountDeck(onePage(at(0, 0, leave), at(0, 1, leave)), { at: MONDAY, world: recordingWorld().world })).toThrow(
      "The key at p 0,0 is also at p 0,1, and its presses change UI state",
    );
  });

  it("refuses a follow-on that shows a page no page has", () => {
    expect(() => mountDeck(oneKey(key({ show: () => label("x"), tap: openApp("a").whenWorked(showPage("nowhere")) })), { at: MONDAY, world: recordingWorld().world })).toThrow(
      'shows the page "nowhere"',
    );
  });

  it("refuses a follow-on that fires a different action under a name the press already fires", () => {
    const other = defineActions({ openApp: action<string>(() => undefined) }).openApp;
    expect(() => mountDeck(oneKey(key({ show: () => label("x"), tap: openApp("a").whenWorked(other("b")) })), { at: MONDAY, world: recordingWorld().world })).toThrow(
      'fires an action named "openApp"',
    );
  });

  it("accepts a key placed twice whose follow-on only fires actions and shows pages", () => {
    const go = key({ show: () => label("x"), tap: openApp("a").whenWorked([launch("b"), showPage("p")]) });
    expect(() => mountDeck(onePage(at(0, 0, go), at(0, 1, go)), { at: MONDAY, world: recordingWorld().world })).not.toThrow();
  });
});
