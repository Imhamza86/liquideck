/**
 * Kept sources: world data the deck keeps itself. Every expectation here
 * comes from the accepted design, `docs/research/kept-sources.md`, by
 * section: §2 what it is, §4 writes, §5 staleness and failure, §6 shape
 * changes, §9 the public API.
 */
import { describe, expect, it } from "vitest";

import { action, defineActions, defineFeed, defineKeptSource, defineSource, key, mountDeck, type KeptSource, type Reading, type RunContext, type View, type World } from "../../src/index.js";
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
    const pending: World = { ...recordingWorld().world, load: () => new Promise(() => undefined) };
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
    const reaching: World = { ...recording.world, fetch: (_source, reads) => { read = reads.read; return new Promise(() => undefined); } };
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

/** A world whose reads of what is kept wait until the test lets them go, each with what was stored then. */
function heldReads() {
  const recording = recordingWorld();
  const waiting: (() => void)[] = [];
  const world: World = {
    ...recording.world,
    load: (source) => new Promise((resolve, reject) => {
      waiting.push(() => { recording.world.load(source).then(resolve, reject); });
    }),
  };
  return { recording, world, release: () => { for (const go of waiting.splice(0)) go(); } };
}

describe("presses while what is kept loads (§4, Order)", () => {
  it("holds a press until the kept data loads, shows it expected meanwhile, then applies its change to what was loaded", async () => {
    const { recording, world, release } = heldReads();
    recording.stored.set("taps", { count: 4 });
    const { bump } = defineActions({ bump: action(() => undefined, { expect: () => taps.patch(({ count }) => ({ count: count + 1 })) }) });
    const running = mountDeck(onePage(), { at: MONDAY, world });
    running.read(taps);
    running.perform(bump());
    await flush();
    expect(running.read(taps)).toMatchObject({ value: undefined, expected: true });
    expect(recording.runs).toEqual([]);
    release();
    await flush();
    expect(running.read(taps)).toMatchObject({ value: { count: 5 }, expected: true });
    expect(recording.runs.map((run) => run.request.action)).toEqual(["bump"]);
    expect(recording.stored.get("taps")).toEqual({ count: 5 });
  });

  it("starts a press that changes two kept sources once, after both have loaded", async () => {
    const { recording, world, release } = heldReads();
    const { both } = defineActions({ both: action(() => undefined, { expect: () => [taps.patch(({ count }) => ({ count: count + 1 })), focus.patch(() => ({ endsAt: ENDS, pausedLeftMs: undefined }))] }) });
    const running = mountDeck(onePage(), { at: MONDAY, world });
    running.read(taps);
    running.read(focus);
    running.perform(both());
    release();
    await flush();
    expect(recording.runs.map((run) => run.request.action)).toEqual(["both"]);
    expect(running.read(taps).value).toEqual({ count: 1 });
    expect(running.read(focus).value).toEqual({ endsAt: ENDS });
  });

  it("applies presses in input order in an exclusive group when the earlier press waits for its kept data", async () => {
    const { recording, world, release } = heldReads();
    const { a, b } = defineActions(
      { exclusive: true },
      {
        a: action(() => new Promise<undefined>(() => undefined), { expect: () => taps.patch(({ count }) => ({ count: count + 1 })) }),
        b: action(() => new Promise<undefined>(() => undefined)),
      },
    );
    const running = mountDeck(onePage(), { at: MONDAY, world });
    running.read(taps);
    running.perform(a());
    running.perform(b());
    await flush();
    expect(recording.runs).toEqual([]);
    release();
    await flush();
    expect(recording.runs.map((run) => run.request.action)).toEqual(["a", "b"]);
    expect(recording.runs[0]?.request.context.signal.aborted).toBe(true);
    expect(recording.runs[1]?.request.context.signal.aborted).toBe(false);
    // b superseded a, so a's change is taken back.
    expect(running.read(taps).value).toEqual({ count: 0 });
  });

  it("applies two presses' changes to one kept source in input order when the first also waits on another", async () => {
    const recording = recordingWorld();
    let releaseFocus = (): void => undefined;
    const world: World = {
      ...recording.world,
      load: (source) => source.name === "focus" ? new Promise((resolve) => { releaseFocus = () => { resolve(undefined); }; }) : recording.world.load(source),
    };
    const { first, second } = defineActions({
      first: action(() => undefined, { expect: () => [taps.patch(() => ({ count: 1 })), focus.patch(() => ({ endsAt: ENDS, pausedLeftMs: undefined }))] }),
      second: action(() => undefined, { expect: () => taps.patch(({ count }) => ({ count: count * 10 })) }),
    });
    const running = mountDeck(onePage(), { at: MONDAY, world });
    running.read(taps);
    running.read(focus);
    await flush();
    running.perform(first());
    running.perform(second());
    await flush();
    expect(recording.runs).toEqual([]);
    releaseFocus();
    await flush();
    expect(recording.runs.map((run) => run.request.action)).toEqual(["first", "second"]);
    expect(running.read(taps).value).toEqual({ count: 10 });
  });

  it("does not hold a press that shares neither group nor kept source with a waiting press", async () => {
    const { recording, world, release } = heldReads();
    const { waits } = defineActions({ waits: action(() => undefined, { expect: () => taps.patch(({ count }) => ({ count: count + 1 })) }) });
    const { other } = defineActions({ other: action(() => undefined) });
    const running = mountDeck(onePage(), { at: MONDAY, world });
    running.read(taps);
    running.perform(waits());
    running.perform(other());
    await flush();
    expect(recording.runs.map((run) => run.request.action)).toEqual(["other"]);
    release();
    await flush();
    expect(recording.runs.map((run) => run.request.action)).toEqual(["other", "waits"]);
  });

  it("lets a run's write and read made during the load wait for it, and the load does not overwrite the write", async () => {
    const { recording, world, release } = heldReads();
    recording.stored.set("taps", { count: 4 });
    const { go } = defineActions({ go: action(() => undefined) });
    const running = mountDeck(onePage(), { at: MONDAY, world });
    running.read(taps);
    running.perform(go());
    const { read, write } = recording.runs[0]?.request.context as RunContext<never>;
    const writing = write(taps, ({ count }) => ({ count: count + 1 }));
    const reading = read(taps);
    release();
    await writing;
    await expect(reading).resolves.toEqual({ count: 5 });
    expect(running.read(taps).value).toEqual({ count: 5 });
  });
});

describe("a press whose change is refused (§4, §9 MountOptions.log)", () => {
  const { start, outside, throws } = defineActions(
    { exclusive: true },
    {
      start: action(() => new Promise<undefined>(() => undefined), { expect: () => taps.patch(() => ({ count: 5 })) }),
      outside: action(() => undefined, { expect: () => taps.patch(() => ({ count: 1.5 })) }),
      throws: action(() => undefined, { expect: () => taps.patch(() => { throw new Error("no count"); }) }),
    },
  );

  it.each([
    ["outside", outside(), "outside was not performed: taps: a write outside its shape was refused: $.count: expected an integer, got 1.5"],
    ["throws", throws(), "throws was not performed: taps: no count"],
  ] as const)("is not performed when its change %s: no run, nothing written, and its group's open run left alone", async (_, press, line) => {
    const recording = recordingWorld();
    const lines: string[] = [];
    const running = mountDeck(onePage(), { at: MONDAY, world: recording.world, log: (each) => lines.push(each) });
    running.read(taps);
    await flush();
    running.perform(start());
    await flush();
    running.perform(press);
    await flush();
    expect(lines).toEqual([line]);
    expect(recording.runs.map((run) => run.request.action)).toEqual(["start"]);
    expect(recording.runs[0]?.request.context.signal.aborted).toBe(false);
    expect(running.read(taps)).toMatchObject({ value: { count: 5 }, expected: true });
    expect(recording.saves.map((save) => save.data)).toEqual([{ count: 5 }]);
  });

  it("writes nothing when its second change is refused after its first was accepted", async () => {
    const recording = recordingWorld();
    const lines: string[] = [];
    const { half } = defineActions({ half: action(() => undefined, { expect: () => [focus.patch(() => ({ endsAt: ENDS, pausedLeftMs: undefined })), taps.patch(() => ({ count: 1.5 }))] }) });
    const running = mountDeck(onePage(), { at: MONDAY, world: recording.world, log: (each) => lines.push(each) });
    running.read(taps);
    running.read(focus);
    await flush();
    running.perform(half());
    await flush();
    expect(recording.runs).toEqual([]);
    expect(recording.saves).toEqual([]);
    expect(running.read(focus).value).toEqual({ endsAt: undefined, pausedLeftMs: undefined });
    expect(lines).toEqual(["half was not performed: taps: a write outside its shape was refused: $.count: expected an integer, got 1.5"]);
  });
});

describe("take-backs (§4)", () => {
  const { add } = defineActions({ exclusive: true }, { add: action<number>(() => new Promise<undefined>(() => undefined), { expect: (n) => taps.patch(({ count }) => ({ count: count + n })) }) });

  it("takes a superseded run's change back before the superseding press applies its own", async () => {
    const recording = recordingWorld();
    const running = mountDeck(onePage(), { at: MONDAY, world: recording.world });
    running.read(taps);
    await flush();
    running.perform(add(1));
    running.perform(add(1));
    await flush();
    // With no take-back the second press would count from 1, and keep 2.
    expect(running.read(taps)).toMatchObject({ value: { count: 1 }, expected: true });
    expect(recording.stored.get("taps")).toEqual({ count: 1 });
  });

  it("restores the earlier value when a press of the group that does not touch the kept source supersedes, and ends expected", async () => {
    const recording = recordingWorld();
    const { add: addOne, other } = defineActions(
      { exclusive: true },
      { add: action(() => new Promise<undefined>(() => undefined), { expect: () => taps.patch(({ count }) => ({ count: count + 1 })) }), other: action(() => undefined) },
    );
    const running = mountDeck(onePage(), { at: MONDAY, world: recording.world });
    running.read(taps);
    await flush();
    running.perform(addOne());
    expect(running.read(taps)).toMatchObject({ value: { count: 1 }, expected: true });
    running.perform(other());
    await flush();
    expect(running.read(taps)).toMatchObject({ value: { count: 0 }, expected: false });
    expect(recording.stored.get("taps")).toEqual({ count: 0 });
  });

  it("chains two changes to one kept source in one press, and a failed run takes both back", async () => {
    const recording = recordingWorld();
    const { twice } = defineActions({ twice: action(() => undefined, { expect: () => [taps.patch(({ count }) => ({ count: count + 1 })), taps.patch(({ count }) => ({ count: count + 10 }))] }) });
    const running = mountDeck(onePage(), { at: MONDAY, world: recording.world, log: () => undefined });
    running.read(taps);
    await flush();
    running.perform(twice());
    expect(running.read(taps).value).toEqual({ count: 11 });
    recording.runs[0]?.fail("no");
    await flush();
    expect(running.read(taps)).toMatchObject({ value: { count: 0 }, expected: false });
    expect(recording.stored.get("taps")).toEqual({ count: 0 });
  });
});

describe("a write after its run has ended (§4, §9 RunContext.write)", () => {
  it("drops a superseded run's write, rejecting with the abort reason, so it never overwrites the newer press", async () => {
    const recording = recordingWorld();
    const { set } = defineActions({ exclusive: true }, { set: action<number>(() => new Promise<undefined>(() => undefined), { expect: (n) => taps.patch(() => ({ count: n })) }) });
    const running = mountDeck(onePage(), { at: MONDAY, world: recording.world });
    running.read(taps);
    await flush();
    running.perform(set(1));
    running.perform(set(2));
    await flush();
    const { write } = recording.runs[0]?.request.context as RunContext<never>;
    await expect(write(taps, () => ({ count: 99 }))).rejects.toThrow("set was superseded by another run of its group.");
    await flush();
    expect(running.read(taps).value).toEqual({ count: 2 });
    expect(recording.stored.get("taps")).toEqual({ count: 2 });
  });

  it("drops a write made after the deck stopped", async () => {
    const recording = recordingWorld();
    const { go } = defineActions({ go: action(() => new Promise<undefined>(() => undefined)) });
    const running = mountDeck(onePage(), { at: MONDAY, world: recording.world });
    running.read(taps);
    await flush();
    running.perform(go());
    running.stop();
    const { write } = recording.runs[0]?.request.context as RunContext<never>;
    await expect(write(taps, () => ({ count: 99 }))).rejects.toThrow("The deck stopped.");
    await flush();
    expect(recording.saves).toEqual([]);
  });

  it("drops a write made after its run has worked", async () => {
    const recording = recordingWorld();
    const { go } = defineActions({ go: action(() => undefined) });
    const running = mountDeck(onePage(), { at: MONDAY, world: recording.world });
    running.read(taps);
    await flush();
    running.perform(go());
    recording.runs[0]?.work();
    await flush();
    const { write } = recording.runs[0]?.request.context as RunContext<never>;
    await expect(write(taps, () => ({ count: 99 }))).rejects.toThrow("taps: the run of go has ended, so its write was dropped");
    expect(running.read(taps).value).toEqual({ count: 0 });
    expect(recording.saves).toEqual([]);
  });

  it("drops a write that waits for the load when its run is superseded meanwhile", async () => {
    const { recording, world, release } = heldReads();
    const { set } = defineActions({ exclusive: true }, { set: action<number>(() => new Promise<undefined>(() => undefined), { expect: (n) => focus.patch(() => ({ endsAt: undefined, pausedLeftMs: n })) }) });
    const running = mountDeck(onePage(), { at: MONDAY, world });
    running.read(focus);
    release();
    await flush();
    running.perform(set(1));
    running.read(taps);
    const { write } = recording.runs[0]?.request.context as RunContext<never>;
    const writing = write(taps, () => ({ count: 99 }));
    running.perform(set(2));
    release();
    await expect(writing).rejects.toThrow("set was superseded by another run of its group.");
    expect(running.read(taps).value).toEqual({ count: 0 });
  });
});

describe("unreadable kept data (§5)", () => {
  it("reads a kept source that could not be read again at a replug, and recovers", async () => {
    const recording = recordingWorld();
    recording.failing.read = "permission denied";
    recording.stored.set("taps", { count: 3 });
    const lines: string[] = [];
    const running = mountDeck(reading(taps).deck, { at: MONDAY, world: recording.world, log: (line) => lines.push(line) });
    await flush();
    recording.failing.read = undefined;
    running.replugged();
    await flush();
    expect(recording.keptReads.get("taps")).toBe(2);
    expect(running.read(taps)).toMatchObject({ value: { count: 3 }, stale: false });
    expect(lines).toEqual(["taps: could not be read: permission denied", "taps: recovered"]);
  });

  it("rejects a run's read and write while the kept source cannot be read, and writes nothing", async () => {
    const recording = recordingWorld();
    recording.failing.read = "permission denied";
    const { go } = defineActions({ go: action(() => undefined) });
    const running = mountDeck(onePage(), { at: MONDAY, world: recording.world, log: () => undefined });
    running.read(taps);
    await flush();
    running.perform(go());
    const { read, write } = recording.runs[0]?.request.context as RunContext<never>;
    await expect(read(taps)).rejects.toThrow("taps could not be read: permission denied");
    await expect(write(taps, () => ({ count: 1 }))).rejects.toThrow("taps could not be read: permission denied");
    expect(recording.saves).toEqual([]);
  });
});

describe("KeptSource is a brand (§9)", () => {
  it("does not take a polled source or a feed where a kept source is asked for", () => {
    const polled = defineSource({ name: "polled", shape: { on: "boolean" }, fetch: () => Promise.resolve({ on: true }) });
    const feed = defineFeed({ name: "feed", shape: { id: "string" }, keep: 1, connect: () => Promise.resolve() });
    const check = (context: RunContext<never>, world: World) => {
      // @ts-expect-error a polled source is not a kept source, so a run cannot read it.
      void context.read(polled);
      // @ts-expect-error a polled source is not a kept source, so a run cannot write it.
      void context.write(polled, (data) => data);
      // @ts-expect-error a feed is not a kept source.
      void context.read(feed);
      // @ts-expect-error a polled source is not a kept source, so a world does not load it.
      void world.load(polled);
      const asKept = (source: KeptSource<{ readonly on: boolean }>) => source;
      // @ts-expect-error a polled source is not assignable to a kept source.
      void asKept(polled);
      void context.read(taps);
      void context.write(taps, ({ count }) => ({ count: count + 1 }));
    };
    expect(check).toBeTypeOf("function");
  });
});
