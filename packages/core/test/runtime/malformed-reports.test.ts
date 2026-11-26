/** Malformed reports fail a refresh without discarding the last reading. */
import { describe, expect, it } from "vitest";

import { defineFeed, defineSource, key, liveWorld, mountDeck, noSecrets, type View, type World } from "../../src/index.js";
import { schemaFor, schemaViolations } from "../../src/schema.js";
import { MONDAY, flush, label, later, oneKey, recordingWorld } from "./helpers.js";

describe("malformed values", () => {
  it.each(["\n", "\\", '"', "\u0001"])("does not split the JSON escape for %s", (character) => {
    const schema = schemaFor({ n: "integer" });
    const input = `${"a".repeat(79)}${character}${"b".repeat(20)}`;
    expect(schemaViolations(schema, { n: input })).toEqual([
      `$.n: expected an integer, got "${"a".repeat(79)}…" (100 characters)`,
    ]);
  });

  it("does not split a JSON escape in a formatted object", () => {
    const schema = schemaFor({ n: "integer" });
    expect(schemaViolations(schema, { n: { x: `${"a".repeat(73)}\nmore` } })).toEqual([
      `$.n: expected an integer, got {"x":"${"a".repeat(73)}… (87 characters)`,
    ]);
  });

  it("keeps a complete escape that fits at the boundary", () => {
    const schema = schemaFor({ n: "integer" });
    const input = `${"a".repeat(78)}\\${"b".repeat(20)}`;
    expect(schemaViolations(schema, { n: input })).toEqual([
      `$.n: expected an integer, got "${"a".repeat(78)}\\\\…" (99 characters)`,
    ]);
  });

  it("stores the checked feed snapshot, including nested fields, and drops symbol keys", () => {
    const source = defineFeed({ name: "events", keep: 1, shape: { n: "integer", nested: { n: "integer" }, rows: [{ n: "integer" }], due: "date" }, connect: () => Promise.resolve() });
    let emit: (event: unknown) => void = () => { throw new Error("not connected"); };
    const world: World = { ...recordingWorld().world, connect: (_source, connection) => {
      emit = connection.emit;
      return new Promise<void>(() => undefined);
    } };
    const running = mountDeck(oneKey(key({ read: (view: View) => view.data(source),
      show: ({ value }) => {
        const last = value?.at(-1);
        return label(last === undefined ? "empty" : `${String(last.n)},${String(last.nested.n)},${String(last.rows[0]?.n)},${String(last.due.getTime())},${String(Object.getOwnPropertySymbols(last).length)}`);
      },
    })), { at: MONDAY, world, log: () => undefined });
    let rootReads = 0;
    let nestedReads = 0;
    let itemReads = 0;
    const due = new Date(123);
    try {
      emit({ get n(): unknown { rootReads += 1; return rootReads === 1 ? 5 : "bad"; },
        nested: { get n(): unknown { nestedReads += 1; return nestedReads === 1 ? 6 : "bad"; } },
        rows: [{ get n(): unknown { itemReads += 1; return itemReads === 1 ? 7 : "bad"; } }], due,
        [Symbol("extra")]: "not part of the shape" });
      due.setTime(999);
      expect(running.key(0, 0).texts).toEqual(["5,6,7,123,0"]);
      expect([rootReads, nestedReads, itemReads]).toEqual([1, 1, 1]);
    } finally { running.stop(); }
  });
  it.each([[1n, "1n"], [Symbol("count"), "Symbol(count)"]])("names %s without changing its meaning", (value, expected) => {
    const schema = schemaFor({ n: "integer" });
    expect(schemaViolations(schema, { n: value })).toEqual([`$.n: expected an integer, got ${expected}`]);
  });

  it.each([
    ["string", "a".repeat(5_000_000), `"${"a".repeat(80)}…" (5000000 characters)`],
    ["array", Array<number>(1_000_000).fill(0), `[${"0,".repeat(39)}0… (2000001 characters)`],
    ["object", { text: "a".repeat(1000) }, `{"text":"${"a".repeat(71)}… (1011 characters)`],
  ])("bounds a long formatted %s", (_name, value, expected) => {
    const schema = schemaFor({ n: "integer" });
    expect(schemaViolations(schema, { n: value })[0] === `$.n: expected an integer, got ${expected}`).toBe(true);
  });

  it("does not propagate a feed event getter failure to the emitter", () => {
    const source = defineFeed({ name: "events", keep: 1, shape: { n: "integer" }, connect: () => Promise.resolve() });
    let emit: (event: unknown) => void = () => { throw new Error("not connected"); };
    const world: World = { ...recordingWorld().world, connect: (_source, connection) => {
      emit = connection.emit;
      return new Promise<void>(() => undefined);
    } };
    const logged: string[] = [];
    const running = mountDeck(oneKey(key({ read: (view: View) => view.data(source), show: () => label("x") })),
      { at: MONDAY, world, log: (line) => logged.push(line) });
    try {
      expect(() => { emit({ get n(): number { throw new Error("bad field"); } }); }).not.toThrow();
      expect(logged).toEqual(["events: an event outside its shape was dropped: $.n: unreadable (getter threw: bad field)"]);
    } finally { running.stop(); }
  });

  it("reads a feed field only once when recording an event", () => {
    const source = defineFeed({ name: "events", keep: 1, shape: { n: "integer" }, connect: () => Promise.resolve() });
    let emit: (event: unknown) => void = () => { throw new Error("not connected"); };
    const world: World = { ...recordingWorld().world, connect: (_source, connection) => {
      emit = connection.emit;
      return new Promise<void>(() => undefined);
    } };
    const logged: string[] = [];
    const running = mountDeck(oneKey(key({ read: (view: View) => view.data(source), show: () => label("x") })),
      { at: MONDAY, world, log: (line) => logged.push(line) });
    let reads = 0;
    try {
      emit({ get n(): number { reads += 1; if (reads > 1) throw new Error("changed"); return 1; } });
      expect(logged).toEqual([]);
      expect(reads).toBe(1);
    } finally { running.stop(); }
  });

  it("contains a validation exception whose reason cannot be converted to text", () => {
    const source = defineFeed({ name: "events", keep: 1, shape: { n: "integer" }, connect: () => Promise.resolve() });
    let emit: (event: unknown) => void = () => { throw new Error("not connected"); };
    const world: World = { ...recordingWorld().world, connect: (_source, connection) => {
      emit = connection.emit;
      return new Promise<void>(() => undefined);
    } };
    const logged: string[] = [];
    const running = mountDeck(oneKey(key({ read: (view: View) => view.data(source), show: () => label("x") })),
      { at: MONDAY, world, log: (line) => logged.push(line) });
    const reason = { toString: () => { throw new Error("unprintable"); } };
    const event = new Proxy({}, { ownKeys: () => {
      // A source may throw any JavaScript value, including one that cannot be rendered.
      // eslint-disable-next-line @typescript-eslint/only-throw-error
      throw reason;
    } });
    try {
      expect(() => { emit(event); }).not.toThrow();
      expect(logged).toEqual(["events: <unprintable value>"]);
    } finally { running.stop(); }
  });

  it("names the field whose getter cannot be read", () => {
    const schema = schemaFor({ nested: { n: "integer" } });
    expect(schemaViolations(schema, { nested: { get n(): number { throw new Error("bad field"); } } })).toEqual([
      "$.nested.n: unreadable (getter threw: bad field)",
    ]);
  });

  it("fails invalid feed events once and recovers only after a valid event", () => {
    const source = defineFeed({ name: "events", keep: 2, shape: { n: "integer" }, connect: () => Promise.resolve() });
    let emit: (event: unknown) => void = () => { throw new Error("not connected"); };
    const world: World = { ...recordingWorld().world, connect: (_source, connection) => {
      emit = connection.emit;
      return new Promise<void>(() => undefined);
    } };
    const logged: string[] = [];
    const running = mountDeck(oneKey(key({ read: (view: View) => view.data(source),
      show: ({ value, stale }) => label(`${String(value?.at(-1)?.n ?? "…")}${stale ? " (stale)" : ""}`),
    })), { at: MONDAY, world, log: (line) => logged.push(line) });
    try {
      emit({ n: 7 });
      expect(running.key(0, 0).texts).toEqual(["7"]);
      emit({ n: 1n });
      emit({ n: 1n });
      expect(running.key(0, 0).texts).toEqual(["7 (stale)"]);
      expect(logged).toEqual(["events: an event outside its shape was dropped: $.n: expected an integer, got 1n"]);
      const unreadable = { get n(): number { throw new Error("bad field"); } };
      expect(() => { emit(unreadable); }).not.toThrow();
      expect(running.key(0, 0).texts).toEqual(["7 (stale)"]);
      expect(logged).toEqual([
        "events: an event outside its shape was dropped: $.n: expected an integer, got 1n",
        "events: an event outside its shape was dropped: $.n: unreadable (getter threw: bad field)",
      ]);
      emit({ n: 8 });
      expect(running.key(0, 0).texts).toEqual(["8"]);
      expect(logged.at(-1)).toBe("events: recovered");
    } finally { running.stop(); }
  });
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
    ["live", { get n(): number { throw new Error("unreadable field"); } }, /\$\.n: unreadable \(getter threw: unreadable field\)/],
    ["test", { get n(): number { throw new Error("unreadable field"); } }, /\$\.n: unreadable \(getter threw: unreadable field\)/],
  ])("keeps the last reading stale in the %s world", async (kind, malformed, reason) => {
    let answer: unknown = { n: 7 };
    const counter = defineSource({
      name: "counter", cadenceMs: 1_000, shape: { n: "integer" },
      fetch: () => Promise.resolve(answer as { n: number }),
    });
    const world: World = kind === "live" ? liveWorld({ secrets: noSecrets }) : {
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
