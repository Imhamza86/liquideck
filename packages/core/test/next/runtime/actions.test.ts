/**
 * Actions in a live deck: runs performed with their group's secrets, `after`
 * on the deck clock, exclusive groups, chaining, and expected changes
 * settled by the pass's rule: laid over the data from the press until the
 * first report *fetched after* the run finished, and dropped at once if the
 * run fails or is superseded.
 *
 * @see /Users/mnorth/Development/liquideck/.claude/worktrees/paradigm-inventory/scratch/paradigm-simplification.md, section 2, decisions 4 and 6, and section 3, question 8
 */
import { describe, expect, it } from "vitest";

import { across, action, defineActions, defineDeck, defineSource, key, mountDeck, page, type Do, type MountedDeck } from "../../../src/next/index.js";
import { MONDAY, label, oneKey, storeWith } from "./helpers.js";

/** Something a test resolves by hand: a run or a fetch that waits until the test says. */
interface Gate<T> {
  readonly promise: Promise<T>;
  readonly open: (value: T) => void;
  readonly shut: (reason: Error) => void;
}

function gate<T = void>(): Gate<T> {
  let open: (value: T) => void = () => undefined;
  let shut: (reason: Error) => void = () => undefined;
  const promise = new Promise<T>((resolve, reject) => {
    open = resolve;
    shut = reject;
  });
  return { promise, open, shut };
}

/** A key that fires `effect` on a tap. */
const firing = (effect: Do) => key({ show: () => label("go"), tap: effect });

const live = (effect: Do, secrets: Readonly<Record<string, string>> = {}) =>
  mountDeck(oneKey(firing(effect)), { at: MONDAY, mode: "live", secretStore: storeWith(secrets), log: () => undefined });

const statuses = (running: MountedDeck) => running.runs.map((run) => `${run.action}:${run.status}`);

describe("a run", () => {
  it("is given its group's secrets, read from the store", async () => {
    const seen: string[] = [];
    const { call } = defineActions({ secrets: ["apiKey"] }, { call: action((_: undefined, { secrets }) => { seen.push(secrets.apiKey); }) });
    const running = live(call(), { apiKey: "sentinel-for-the-test" });
    await running.pressKey(0, 0, "tap");
    await running.advance(0);
    expect(seen).toEqual(["sentinel-for-the-test"]);
    expect(statuses(running)).toEqual(["call:worked"]);
  });

  it("fails without running when a secret its group declares is not stored, naming the secret", async () => {
    let ran = false;
    const { call } = defineActions({ secrets: ["apiKey"] }, { call: action(() => { ran = true; }) });
    const running = live(call());
    await running.pressKey(0, 0, "tap");
    await running.advance(0);
    expect(ran).toBe(false);
    expect(running.runs[0]).toMatchObject({ status: "failed", failure: 'call needs the secret "apiKey", which is not stored. Store apiKey first.' });
  });

  it("waits with after on the deck clock, snapped up to the beat, and exactly when asked", async () => {
    const { wait } = defineActions({
      wait: action(async (exactly: boolean, { after }) => {
        await after(1_010, { exact: exactly });
      }),
    });
    const snapped = live(wait(false));
    await snapped.pressKey(0, 0, "tap");
    await snapped.advance(1_124);
    expect(statuses(snapped)).toEqual(["wait:open"]);
    await snapped.advance(1);
    expect(statuses(snapped)).toEqual(["wait:worked"]);

    const exactly = live(wait(true));
    await exactly.pressKey(0, 0, "tap");
    await exactly.advance(1_009);
    expect(statuses(exactly)).toEqual(["wait:open"]);
    await exactly.advance(1);
    expect(statuses(exactly)).toEqual(["wait:worked"]);
  });

  it("performs what it resolves to next, in order", async () => {
    const order: string[] = [];
    const { second } = defineActions({ second: action(() => { order.push("second"); }) });
    const { first } = defineActions({ first: action(() => { order.push("first"); return second(); }) });
    const running = live(first());
    await running.pressKey(0, 0, "tap");
    await running.advance(0);
    expect(order).toEqual(["first", "second"]);
    expect(statuses(running)).toEqual(["first:worked", "second:worked"]);
  });
});

describe("an exclusive group", () => {
  it("aborts the group's open run when another of its actions runs, so the first never chains", async () => {
    const chimed: string[] = [];
    const { chime } = defineActions({ chime: action(() => { chimed.push("chime"); }) });
    const { start, pause } = defineActions(
      { exclusive: true },
      {
        start: action(async (_: undefined, { after }) => {
          await after(60_000);
          return chime();
        }),
        pause: action(() => undefined),
      },
    );
    const startKey = firing(start());
    const pauseKey = firing(pause());
    const running = mountDeck(defineDeck({ device: "stream-deck-plus-xl", pages: [page("p", [across(0, 0, [startKey, pauseKey])])] }), {
      at: MONDAY,
      mode: "live",
      log: () => undefined,
    });
    await running.pressKey(0, 0, "tap");
    await running.advance(1_000);
    await running.pressKey(0, 1, "tap");
    await running.advance(120_000);
    expect(chimed).toEqual([]);
    expect(statuses(running)).toEqual(["start:superseded", "pause:worked"]);
  });

  it("leaves runs of another group alone", async () => {
    const { slow } = defineActions({ exclusive: true }, { slow: action(async (_: undefined, { after }) => { await after(5_000); }) });
    const { other } = defineActions({ exclusive: true }, { other: action(() => undefined) });
    const running = mountDeck(defineDeck({ device: "stream-deck-plus-xl", pages: [page("p", [across(0, 0, [firing(slow()), firing(other())])])] }), {
      at: MONDAY,
      mode: "live",
      log: () => undefined,
    });
    await running.pressKey(0, 0, "tap");
    await running.pressKey(0, 1, "tap");
    await running.advance(5_000);
    expect(statuses(running)).toEqual(["slow:worked", "other:worked"]);
  });
});

describe("an expected change", () => {
  /** A light that reports `on`, fetched through a gate the test opens; and a toggle that expects the change. */
  const setup = () => {
    const fetches: Gate<{ on: boolean }>[] = [];
    const light = defineSource({
      name: "light",
      cadenceMs: 10_000,
      shape: { on: "boolean" },
      fetch: () => {
        const next = gate<{ on: boolean }>();
        fetches.push(next);
        return next.promise;
      },
    });
    const runs: Gate<void>[] = [];
    const { setOn } = defineActions({
      setOn: action<boolean>(
        () => {
          const next = gate();
          runs.push(next);
          return next.promise;
        },
        { expect: (on) => light.patch(() => ({ on })) },
      ),
    });
    const toggle = key({ read: (view) => view.data(light), show: ({ value, expected }) => label(`${String(value?.on)}${expected ? " expected" : ""}`), tap: setOn(true) });
    const running = mountDeck(oneKey(toggle), { at: MONDAY, mode: "live", log: () => undefined });
    return { running, fetches, runs };
  };

  it("shows at once, holds through a report fetched before the run finished, and drops at the first fetched after", async () => {
    const { running, fetches, runs } = setup();
    fetches[0]?.open({ on: false });
    await running.advance(0);
    expect(running.key(0, 0).texts).toEqual(["false"]);

    await running.pressKey(0, 0, "tap");
    expect(running.key(0, 0).texts).toEqual(["true expected"]);

    // A poll starts while the write is in flight, and the world has not caught up when it answers.
    await running.advance(10_000);
    runs[0]?.open();
    await running.advance(0);
    fetches[1]?.open({ on: false });
    await running.advance(0);
    expect(running.key(0, 0).texts).toEqual(["true expected"]);

    // The next poll starts after the run finished: its report replaces the expected change.
    await running.advance(10_000);
    fetches[2]?.open({ on: true });
    await running.advance(0);
    expect(running.key(0, 0).texts).toEqual(["true"]);
  });

  it("drops at once when the run fails", async () => {
    const { running, fetches, runs } = setup();
    fetches[0]?.open({ on: false });
    await running.pressKey(0, 0, "tap");
    runs[0]?.shut(new Error("device busy"));
    await running.advance(0);
    expect(running.key(0, 0).texts).toEqual(["false"]);
    expect(running.runs[0]).toMatchObject({ status: "failed", failure: "device busy" });
  });

  it("lays several changes on one source in the order they were pressed", () => {
    const counter = defineSource({ name: "counter", shape: { n: "integer" }, fetch: () => Promise.resolve({ n: 0 }) });
    const { add, double } = defineActions({
      add: action<undefined>(() => undefined, { expect: () => counter.patch(({ n }) => ({ n: n + 1 })) }),
      double: action<undefined>(() => undefined, { expect: () => counter.patch(({ n }) => ({ n: n * 2 })) }),
    });
    const shows = key({ read: (view) => view.data(counter).value?.n, show: (n) => label(String(n)), tap: [add(), double(), add()] });
    const running = mountDeck(oneKey(shows), { at: MONDAY, mode: "record" });
    return running.report(counter, { n: 3 }).then(async () => {
      await running.pressKey(0, 0, "tap");
      // ((3 + 1) × 2) + 1
      expect(running.key(0, 0).texts).toEqual(["9"]);
    });
  });
});
