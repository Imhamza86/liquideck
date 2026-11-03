/**
 * Sources in a live deck. A polled source is fetched when a control first
 * reads it, then on its cadence, through today's source base (so data
 * outside the shape, a value outside a `oneOf` included, is a failed
 * refresh, and the deck reads the source as stale with its last data). An
 * event source follows the pass's answer to open question 5: `undefined`
 * before it first connects, `[]` once connected, the last `keep` events
 * stamped with `at` (on the beat) and `seq`, stale while not connected,
 * and connected again after 1 s, doubling to 60 s while it fails.
 *
 * @see /Users/mnorth/Development/liquideck/.claude/worktrees/paradigm-inventory/scratch/paradigm-simplification.md, section 3, question 5
 */
import { describe, expect, it } from "vitest";

import { defineEventSource, defineSource, key, mountDeck, oneOf, type Reading, type View } from "../../../src/next/index.js";
import { MONDAY, label, oneKey, storeWith } from "./helpers.js";

/** A key that shows a reading: its value as JSON and whether it is stale. */
const reading = (read: (view: View) => Reading<unknown>) =>
  key({ read, show: ({ value, stale }) => label(`${value === undefined ? "undefined" : JSON.stringify(value)}${stale ? " stale" : ""}`) });

const liveDeck = (control: Parameters<typeof oneKey>[0], secrets: Readonly<Record<string, string>> = {}) =>
  mountDeck(oneKey(control), { at: MONDAY, mode: "live", secretStore: storeWith(secrets), log: () => undefined });

describe("a polled source", () => {
  it("is fetched when first read, then on its cadence, with its secrets", async () => {
    const asked: string[] = [];
    let count = 0;
    const counter = defineSource({
      name: "counter",
      cadenceMs: 5_000,
      secrets: ["token"],
      shape: { n: "integer" },
      fetch: ({ secrets }) => {
        asked.push(secrets.token);
        count += 1;
        return Promise.resolve({ n: count });
      },
    });
    const running = liveDeck(reading((view) => view.data(counter)), { token: "sentinel-for-the-test" });
    await running.advance(0);
    expect(running.key(0, 0).texts).toEqual(['{"n":1}']);
    await running.advance(4_999);
    expect(running.key(0, 0).texts).toEqual(['{"n":1}']);
    await running.advance(1);
    expect(running.key(0, 0).texts).toEqual(['{"n":2}']);
    expect(asked).toEqual(["sentinel-for-the-test", "sentinel-for-the-test"]);
  });

  it("is stale with its last data when a refresh delivers a value outside a oneOf", async () => {
    let state = "on";
    const lamp = defineSource({ name: "lamp", cadenceMs: 1_000, shape: { state: oneOf("on", "off") }, fetch: () => Promise.resolve({ state } as { state: "on" | "off" }) });
    const running = liveDeck(reading((view) => view.data(lamp)));
    await running.advance(0);
    state = "dimmed";
    await running.advance(1_000);
    expect(running.key(0, 0).texts).toEqual(['{"state":"on"} stale']);
  });
});

describe("an event source", () => {
  /** An event source whose connections the test drives: each connect is recorded with its emit and how to end it. */
  const pushed = () => {
    const connections: { emit: (event: { text: string }) => void; end: (error?: Error) => void; at: number }[] = [];
    let clock: () => number = () => 0;
    const source = defineEventSource({
      name: "pushed",
      keep: 2,
      shape: { text: "string" },
      connect: ({ emit }) =>
        new Promise<void>((resolve, reject) => {
          connections.push({ emit, end: (error) => {
            if (error === undefined) resolve();
            else reject(error);
          }, at: clock() });
        }),
    });
    const control = reading((view) => view.data(source));
    const running = liveDeck(control);
    clock = () => running.clock.getTime() - MONDAY.getTime();
    return { running, connections };
  };

  it("is [] once connected, keeps the last events stamped with at and seq, and is stale while not connected", async () => {
    const { running, connections } = pushed();
    await running.advance(0);
    expect(running.key(0, 0).texts).toEqual(["[]"]);

    await running.advance(50);
    for (const text of ["a", "b", "c"]) connections[0]?.emit({ text });
    const at = new Date("2026-11-02T10:40:00.125").toISOString();
    expect(running.key(0, 0).texts).toEqual([JSON.stringify([{ text: "b", at, seq: 2 }, { text: "c", at, seq: 3 }])]);

    connections[0]?.end(new Error("watch failed"));
    await running.advance(0);
    expect(running.key(0, 0).texts[0]?.endsWith(" stale")).toBe(true);
    expect(running.key(0, 0).texts[0]).toContain('"seq":3');
  });

  it("connects again after 1 s, doubling while it fails, and back to 1 s after a connection that worked", async () => {
    const { running, connections } = pushed();
    await running.advance(0);
    for (let failed = 0; failed < 3; failed += 1) {
      connections.at(-1)?.end(new Error("refused"));
      await running.advance(60_000);
    }
    connections.at(-1)?.emit({ text: "hello" });
    connections.at(-1)?.end();
    await running.advance(60_000);
    // Connected at 0; failed at 0 → 1 s; failed at 60 s → 2 s later; failed at 120 s → 4 s later; worked and ended at 180 s → 1 s later.
    expect(connections.map((each) => each.at)).toEqual([0, 1_000, 62_000, 124_000, 181_000]);
  });
});
