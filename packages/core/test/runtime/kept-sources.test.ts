/**
 * Kept sources: world data the deck keeps itself. Every expectation here
 * comes from the accepted design, `docs/research/kept-sources.md`, by
 * section: §2 what it is, §4 writes, §5 staleness and failure, §6 shape
 * changes, §9 the public API.
 */
import { describe, expect, it } from "vitest";

import { action, defineActions, defineKeptSource, defineSource, key, mountDeck, type KeptSource, type Reading, type RunContext, type View, type World } from "../../src/index.js";
import { MONDAY, flush, label, oneKey, onePage, recordingWorld, tap } from "./helpers.js";

/** The focus timer the design is shaped around (§8). */
const focus = defineKeptSource({
  name: "focus",
  shape: { "endsAt?": "date", "pausedLeftMs?": "integer" },
  initial: { endsAt: undefined, pausedLeftMs: undefined },
});

const ENDS = new Date("2026-11-02T11:05:00.000Z");

/** A counter kept by the deck, for the ordering and take-back cases. */
const taps = defineKeptSource({ name: "taps", shape: { count: "integer" }, initial: { count: 0 } });

/** A deck whose one key reads a kept source, and the reading it last saw. */
function reading<Data>(kept: KeptSource<Data>, tapEffects?: Parameters<typeof key>[0]["tap"]) {
  const seen: { last: Reading<Data> | undefined } = { last: undefined };
  const deck = oneKey(key({ read: (view: View) => { seen.last = view.data(kept); return seen.last; }, show: () => label("x"), ...(tapEffects === undefined ? {} : { tap: tapEffects }) }));
  return { deck, seen };
}

describe("defineKeptSource (§9)", () => {
  it("makes a source with its name and shape and no secrets", () => {
    expect(focus.name).toBe("focus");
    expect(focus.shape).toEqual({ "endsAt?": "date", "pausedLeftMs?": "integer" });
    expect(focus.secrets).toEqual([]);
  });

  it.each([[""], ["1focus"], ["focus-timer"], ["focus timer"], ["a".repeat(65)]])("refuses the name %j: 1 to 64 letters and digits, starting with a letter", (name) => {
    expect(() => defineKeptSource({ name, shape: { n: "integer" }, initial: { n: 0 } })).toThrow(RangeError);
  });

  it("accepts a name of 64 letters and digits", () => {
    expect(defineKeptSource({ name: `a${"1".repeat(63)}`, shape: { n: "integer" }, initial: { n: 0 } }).name).toHaveLength(64);
  });

  it("refuses a malformed shape", () => {
    expect(() => defineKeptSource({ name: "bad", shape: { "?": "integer" }, initial: {} as never })).toThrow(RangeError);
  });

  it("refuses an initial value outside the shape", () => {
    expect(() => defineKeptSource({ name: "bad", shape: { n: "integer" }, initial: { n: 1.5 } })).toThrow(RangeError);
    expect(() => defineKeptSource({ name: "bad", shape: { n: "integer" }, initial: { n: 1, extra: true } as never })).toThrow(/extra/);
  });
});

describe("what a key reads (§2, §5)", () => {
  it("reads initial, not stale and not expected, when nothing was kept, and writes nothing", async () => {
    const recording = recordingWorld();
    const { deck, seen } = reading(focus);
    const running = mountDeck(deck, { at: MONDAY, world: recording.world });
    await flush();
    running.frame();
    expect(seen.last).toEqual({ value: { endsAt: undefined, pausedLeftMs: undefined }, stale: false, expected: false, missingSecret: undefined });
    expect(recording.saves).toEqual([]);
  });

  it("reads undefined and not stale while what is kept loads", () => {
    const pending: World = { ...recordingWorld().world, kept: () => new Promise(() => undefined) };
    const { deck, seen } = reading(focus);
    mountDeck(deck, { at: MONDAY, world: pending });
    expect(seen.last).toEqual({ value: undefined, stale: false, expected: false, missingSecret: undefined });
  });

  it("reads what was kept, its dates from ISO strings and an omitted optional field as undefined", async () => {
    const recording = recordingWorld();
    recording.stored.set("focus", { endsAt: "2026-11-02T11:05:00.000Z" });
    const running = mountDeck(reading(focus).deck, { at: MONDAY, world: recording.world });
    await flush();
    expect(running.read(focus)).toEqual({ value: { endsAt: ENDS }, stale: false, expected: false, missingSecret: undefined });
    expect(running.read(focus).value?.endsAt).toBeInstanceOf(Date);
  });

  it("asks the world once, at the first read, and not again at a replug", async () => {
    const recording = recordingWorld();
    const running = mountDeck(reading(focus).deck, { at: MONDAY, world: recording.world });
    await flush();
    running.replugged();
    await flush();
    expect(recording.keptReads.get("focus")).toBe(1);
  });

  it("is refused alongside a polled source of the same name", () => {
    const polled = defineSource({ name: "focus", shape: { n: "integer" }, fetch: () => Promise.resolve({ n: 1 }) });
    const deck = onePage();
    const running = mountDeck(deck, { at: MONDAY, world: recordingWorld().world });
    running.read(polled);
    expect(() => running.read(focus)).toThrow(/Two sources or feeds are named "focus"/);
  });
});

describe("the expected change is the write (§4)", () => {
  const { startFocus, pauseFocus, resetFocus } = defineActions(
    { exclusive: true },
    {
      startFocus: action<{ readonly endsAt: Date }>(() => new Promise<undefined>(() => undefined), {
        expect: ({ endsAt }) => focus.patch(() => ({ endsAt, pausedLeftMs: undefined })),
      }),
      pauseFocus: action<number>(() => undefined, {
        expect: (left) => focus.patch(() => ({ endsAt: undefined, pausedLeftMs: left })),
      }),
      resetFocus: action(() => undefined, { expect: () => focus.patch(() => ({ endsAt: undefined, pausedLeftMs: undefined })) }),
    },
  );

  it("writes and keeps the change at the press, before the run settles, with the reading expected", async () => {
    const recording = recordingWorld();
    const running = mountDeck(reading(focus, startFocus({ endsAt: ENDS })).deck, { at: MONDAY, world: recording.world });
    await flush();
    tap(running, 0, 0);
    expect(running.read(focus)).toMatchObject({ value: { endsAt: ENDS, pausedLeftMs: undefined }, expected: true });
    expect(recording.saves).toEqual([{ source: "focus", data: { endsAt: "2026-11-02T11:05:00.000Z" } }]);
    expect(recording.runs[0]?.request.expects).toEqual([focus]);
  });

  it("keeps the change, and ends expected, when the run works", async () => {
    const recording = recordingWorld();
    const { start } = defineActions({ start: action(() => undefined, { expect: () => focus.patch(() => ({ endsAt: ENDS, pausedLeftMs: undefined })) }) });
    const running = mountDeck(reading(focus, start()).deck, { at: MONDAY, world: recording.world });
    await flush();
    tap(running, 0, 0);
    recording.runs[0]?.work();
    await flush();
    expect(running.read(focus)).toMatchObject({ value: { endsAt: ENDS }, expected: false });
    expect(recording.saves).toHaveLength(1);
  });

  it("takes the change back, writing the value from before the press, when the run fails", async () => {
    const recording = recordingWorld();
    recording.stored.set("focus", { pausedLeftMs: 60_000 });
    const lines: string[] = [];
    const { start } = defineActions({ start: action(() => undefined, { expect: () => focus.patch(() => ({ endsAt: ENDS, pausedLeftMs: undefined })) }) });
    const running = mountDeck(reading(focus, start()).deck, { at: MONDAY, world: recording.world, log: (line) => lines.push(line) });
    await flush();
    tap(running, 0, 0);
    recording.runs[0]?.fail("Do Not Disturb would not turn on");
    await flush();
    expect(running.read(focus)).toMatchObject({ expected: false });
    expect(running.read(focus).value).toEqual({ pausedLeftMs: 60_000 });
    expect(recording.saves.map((save) => save.data)).toEqual([{ endsAt: "2026-11-02T11:05:00.000Z" }, { pausedLeftMs: 60_000 }]);
    expect(lines).toEqual(["start failed: Do Not Disturb would not turn on"]);
  });

  it("takes back a superseded run's change before the next press of its exclusive group writes its own", async () => {
    const recording = recordingWorld();
    const running = mountDeck(onePage(), { at: MONDAY, world: recording.world });
    running.read(focus);
    await flush();
    running.perform(startFocus({ endsAt: ENDS }));
    running.perform(pauseFocus(42_000));
    expect(running.read(focus).value).toEqual({ endsAt: undefined, pausedLeftMs: 42_000 });
    await flush();
    // The take-back and the pause's change come while the press's save is in
    // flight, so the deck saves the latest of them and skips the one between.
    expect(recording.saves.map((save) => save.data)).toEqual([{ endsAt: "2026-11-02T11:05:00.000Z" }, { pausedLeftMs: 42_000 }]);
    expect(recording.runs[0]?.request.context.signal.aborted).toBe(true);
  });

  it("leaves a failed run's change in place when something else wrote the kept source since its press", async () => {
    const recording = recordingWorld();
    const { add } = defineActions({ add: action<number>(() => undefined, { expect: (n) => taps.patch(({ count }) => ({ count: count + n })) }) });
    const running = mountDeck(onePage(), { at: MONDAY, world: recording.world, log: () => undefined });
    running.read(taps);
    await flush();
    running.perform(add(1));
    running.perform(add(10));
    recording.runs[0]?.fail("no");
    await flush();
    expect(running.read(taps).value).toEqual({ count: 11 });
    expect(running.read(taps).expected).toBe(true);
    recording.runs[1]?.fail("no");
    await flush();
    expect(running.read(taps).value).toEqual({ count: 1 });
    expect(running.read(taps).expected).toBe(false);
  });

  it("takes nothing back once the deck has stopped", async () => {
    const recording = recordingWorld();
    const running = mountDeck(onePage(), { at: MONDAY, world: recording.world, log: () => undefined });
    running.read(focus);
    await flush();
    running.perform(resetFocus());
    running.perform(startFocus({ endsAt: ENDS }));
    running.stop();
    recording.runs[1]?.fail("stopped");
    await flush();
    expect(recording.stored.get("focus")).toEqual({ endsAt: "2026-11-02T11:05:00.000Z" });
  });
});

describe("a run's read and write (§4)", () => {
  it("reads what is kept, including its own press's change", async () => {
    const recording = recordingWorld();
    const { bump } = defineActions({ bump: action(() => undefined, { expect: () => taps.patch(({ count }) => ({ count: count + 1 })) }) });
    const running = mountDeck(onePage(), { at: MONDAY, world: recording.world });
    running.read(taps);
    await flush();
    running.perform(bump());
    const { read } = recording.runs[0]?.request.context as RunContext<never>;
    await expect(read(taps)).resolves.toEqual({ count: 1 });
  });

  it("writes mid-run, against what is kept at that moment, and ends its own take-back", async () => {
    const recording = recordingWorld();
    const { tick } = defineActions({ tick: action(() => undefined, { expect: () => taps.patch(() => ({ count: 5 })) }) });
    const running = mountDeck(onePage(), { at: MONDAY, world: recording.world, log: () => undefined });
    running.read(taps);
    await flush();
    running.perform(tick());
    const { write } = recording.runs[0]?.request.context as RunContext<never>;
    await write(taps, ({ count }) => ({ count: count * 2 }));
    expect(running.read(taps)).toMatchObject({ value: { count: 10 }, expected: false });
    recording.runs[0]?.fail("later");
    await flush();
    expect(running.read(taps).value).toEqual({ count: 10 });
    expect(recording.stored.get("taps")).toEqual({ count: 10 });
  });

  it("rejects a write whose change throws or whose result is outside the shape, and writes nothing", async () => {
    const recording = recordingWorld();
    const { go } = defineActions({ go: action(() => undefined) });
    const running = mountDeck(onePage(), { at: MONDAY, world: recording.world });
    running.read(taps);
    await flush();
    running.perform(go());
    const { write } = recording.runs[0]?.request.context as RunContext<never>;
    await expect(write(taps, () => { throw new Error("no count"); })).rejects.toThrow("no count");
    await expect(write(taps, () => ({ count: 1.5 }))).rejects.toThrow(/\$\.count: expected an integer, got 1\.5/);
    expect(running.read(taps).value).toEqual({ count: 0 });
    expect(recording.saves).toEqual([]);
  });

  it("refuses a source that is not a kept source", async () => {
    const recording = recordingWorld();
    const polled = defineSource({ name: "polled", shape: { n: "integer" }, fetch: () => Promise.resolve({ n: 1 }) });
    const { go } = defineActions({ go: action(() => undefined) });
    const running = mountDeck(onePage(), { at: MONDAY, world: recording.world });
    running.perform(go());
    const { read, write } = recording.runs[0]?.request.context as RunContext<never>;
    await expect(read(polled as unknown as KeptSource<{ n: number }>)).rejects.toThrow(TypeError);
    await expect(write(polled as unknown as KeptSource<{ n: number }>, (data) => data)).rejects.toThrow(TypeError);
  });

  it("resolves a write once its save has settled", async () => {
    const recording = recordingWorld();
    let release = (): void => undefined;
    const slow: World = { ...recording.world, keep: () => new Promise((resolve) => { release = resolve; }) };
    const { go } = defineActions({ go: action(() => undefined) });
    const running = mountDeck(onePage(), { at: MONDAY, world: slow });
    running.read(taps);
    await flush();
    running.perform(go());
    const { write } = recording.runs[0]?.request.context as RunContext<never>;
    let settled = false;
    const writing = write(taps, () => ({ count: 1 })).then(() => { settled = true; });
    await flush();
    expect(settled).toBe(false);
    expect(running.read(taps).value).toEqual({ count: 1 });
    release();
    await writing;
    expect(settled).toBe(true);
  });

  it("saves one at a time, the latest value, skipping the ones in between", async () => {
    const recording = recordingWorld();
    const saved: unknown[] = [];
    const releases: (() => void)[] = [];
    const slow: World = { ...recording.world, keep: (_, data) => { saved.push(data); return new Promise((resolve) => { releases.push(resolve); }); } };
    const { go } = defineActions({ go: action(() => undefined) });
    const running = mountDeck(onePage(), { at: MONDAY, world: slow });
    running.read(taps);
    await flush();
    running.perform(go());
    const { write } = recording.runs[0]?.request.context as RunContext<never>;
    const writes = [write(taps, () => ({ count: 1 })), write(taps, () => ({ count: 2 })), write(taps, () => ({ count: 3 }))];
    await flush();
    expect(saved).toEqual([{ count: 1 }]);
    releases[0]?.();
    await flush();
    expect(saved).toEqual([{ count: 1 }, { count: 3 }]);
    releases[1]?.();
    await Promise.all(writes);
  });

  it("gives a polled source's fetch the deck's read", async () => {
    let read: ((kept: KeptSource<{ readonly count: number }>) => Promise<{ readonly count: number }>) | undefined;
    const recording = recordingWorld();
    recording.stored.set("taps", { count: 4 });
    const polled = defineSource({ name: "polled", shape: { n: "integer" }, fetch: () => Promise.resolve({ n: 1 }) });
    const reaching: World = { ...recording.world, fetch: (_source, deck) => { read = deck.read; return new Promise(() => undefined); } };
    const running = mountDeck(onePage(), { at: MONDAY, world: reaching });
    running.read(polled);
    await flush();
    await expect(read?.(taps)).resolves.toEqual({ count: 4 });
  });
});

describe("staleness and failure (§5)", () => {
  const { start } = defineActions({ start: action(() => undefined, { expect: () => focus.patch(() => ({ endsAt: ENDS, pausedLeftMs: undefined })) }) });

  it("never shows initial for a file it could not read: undefined and stale, logged once", async () => {
    const recording = recordingWorld();
    recording.failing.read = "permission denied";
    const lines: string[] = [];
    const running = mountDeck(reading(focus).deck, { at: MONDAY, world: recording.world, log: (line) => lines.push(line) });
    await flush();
    expect(running.read(focus)).toEqual({ value: undefined, stale: true, expected: false, missingSecret: undefined });
    expect(lines).toEqual(["focus: could not be read: permission denied"]);
  });

  it("refuses a press whose change targets a kept source it still cannot read, after trying again, and logs it", async () => {
    const recording = recordingWorld();
    recording.failing.read = "permission denied";
    const lines: string[] = [];
    const running = mountDeck(reading(focus, start()).deck, { at: MONDAY, world: recording.world, log: (line) => lines.push(line) });
    await flush();
    tap(running, 0, 0);
    await flush();
    expect(recording.keptReads.get("focus")).toBe(2);
    expect(recording.runs).toEqual([]);
    expect(lines).toEqual(["focus: could not be read: permission denied", "start was not performed: focus could not be read: permission denied"]);
    expect(recording.saves).toEqual([]);
  });

  it("heals at the press when the read works again, then writes the change and starts the run", async () => {
    const recording = recordingWorld();
    recording.failing.read = "permission denied";
    const lines: string[] = [];
    const running = mountDeck(reading(focus, start()).deck, { at: MONDAY, world: recording.world, log: (line) => lines.push(line) });
    await flush();
    recording.failing.read = undefined;
    tap(running, 0, 0);
    await flush();
    expect(recording.runs.map((run) => run.request.action)).toEqual(["start"]);
    expect(running.read(focus)).toMatchObject({ value: { endsAt: ENDS }, stale: false, expected: true });
    expect(lines).toEqual(["focus: could not be read: permission denied", "focus: recovered"]);
  });

  it("holds and shows a value whose save failed, marked stale, and saves it again at the next write and at a replug", async () => {
    const recording = recordingWorld();
    recording.failing.save = "disk full";
    const lines: string[] = [];
    const running = mountDeck(reading(focus, start()).deck, { at: MONDAY, world: recording.world, log: (line) => lines.push(line) });
    await flush();
    tap(running, 0, 0);
    await flush();
    expect(running.read(focus)).toMatchObject({ value: { endsAt: ENDS }, stale: true });
    tap(running, 0, 0);
    await flush();
    expect(lines).toEqual(["focus: could not be kept: disk full"]);
    recording.failing.save = undefined;
    running.replugged();
    await flush();
    expect(recording.stored.get("focus")).toEqual({ endsAt: "2026-11-02T11:05:00.000Z" });
    expect(running.read(focus).stale).toBe(false);
    expect(lines).toEqual(["focus: could not be kept: disk full", "focus: recovered"]);
  });

  it("does not fail the action when a save fails", async () => {
    const recording = recordingWorld();
    recording.failing.save = "disk full";
    const running = mountDeck(reading(focus, start()).deck, { at: MONDAY, world: recording.world, log: () => undefined });
    await flush();
    tap(running, 0, 0);
    recording.runs[0]?.work();
    await flush();
    expect(running.read(focus)).toMatchObject({ value: { endsAt: ENDS }, stale: true, expected: false });
  });
});

describe("shape changes between deck versions (§6)", () => {
  it("starts from initial when what was kept no longer fits the shape, and logs the reset and why", async () => {
    const recording = recordingWorld();
    recording.stored.set("focus", { endsAt: "2026-11-02T11:05:00.000Z", running: true });
    const lines: string[] = [];
    const running = mountDeck(reading(focus).deck, { at: MONDAY, world: recording.world, log: (line) => lines.push(line) });
    await flush();
    expect(running.read(focus)).toEqual({ value: { endsAt: undefined, pausedLeftMs: undefined }, stale: false, expected: false, missingSecret: undefined });
    expect(lines).toEqual(["focus: what was kept does not fit its shape ($.running: not in the schema); starting from its initial value"]);
  });

  it("does not take a string that is not a date for a date", async () => {
    const recording = recordingWorld();
    recording.stored.set("focus", { endsAt: "half past ten" });
    const lines: string[] = [];
    const running = mountDeck(reading(focus).deck, { at: MONDAY, world: recording.world, log: (line) => lines.push(line) });
    await flush();
    expect(running.read(focus).value).toEqual({ endsAt: undefined, pausedLeftMs: undefined });
    expect(lines).toEqual(['focus: what was kept does not fit its shape ($.endsAt: expected a date, got "half past ten"); starting from its initial value']);
  });
});
