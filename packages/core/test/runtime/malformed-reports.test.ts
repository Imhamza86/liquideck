/** Malformed reports fail a refresh without discarding the last reading. */
import { describe, expect, it } from "vitest";

import { defineSource, key, liveWorld, mountDeck, type View, type World } from "../../src/index.js";
import { schemaFor, schemaViolations } from "../../src/schema.js";
import { MONDAY, flush, label, later, oneKey, recordingWorld } from "./helpers.js";

describe("malformed values", () => {
  it("formats values that JSON cannot serialize", () => {
    const circular: unknown[] = [];
    circular.push(circular);
    const hostile = { toJSON: () => { throw new Error("cannot serialize"); } };
    for (const value of [1n, circular, hostile, Symbol("value"), () => undefined]) {
      const violations = schemaViolations(schemaFor({ n: "integer" }), { n: value });
      expect(violations[0]).toMatch(/^\$\.n: expected an integer, got .+/);
    }
  });

  it.each([
    ["live", { n: 1n }, /\$\.n: expected an integer/],
    ["test", { n: 1n }, /\$\.n: expected an integer/],
    ["live", { get n(): number { throw new Error("unreadable field"); } }, /unreadable field/],
    ["test", { get n(): number { throw new Error("unreadable field"); } }, /unreadable field/],
  ])("keeps the last reading stale in the %s world", async (kind, malformed, reason) => {
    let answer: unknown = { n: 7 };
    const counter = defineSource({
      name: "counter", cadenceMs: 1_000, shape: { n: "integer" },
      fetch: () => Promise.resolve(answer as { n: number }),
    });
    const world: World = kind === "live" ? liveWorld() : {
      ...recordingWorld().world,
      fetch: () => Promise.resolve(answer),
    };
    const logged: string[] = [];
    const running = mountDeck(oneKey(key({
      read: (view: View) => view.data(counter),
      show: ({ value, stale }) => label(`${String(value?.n ?? "…")}${stale ? " (stale)" : ""}`),
    })), { at: MONDAY, world, log: (line) => logged.push(line) });
    try {
      await flush();
      expect(running.key(0, 0).texts).toEqual(["7"]);
      answer = malformed;
      running.advanceTo(later(1_000));
      await flush();
      expect(running.key(0, 0).texts).toEqual(["7 (stale)"]);
      expect(logged.join(" ")).toMatch(reason);
      answer = { n: 8 };
      running.advanceTo(later(2_000));
      await flush();
      expect(running.key(0, 0).texts).toEqual(["8"]);
    } finally {
      running.stop();
    }
  });
});
