/** A host can recover from a source's refusal or change its answer before the deck sees it. */
import { inspect } from "node:util";

import { expect, it, vi } from "vitest";

import { defineSource, key, liveWorld, mountDeck, noSecrets, type Source, type World } from "../../src/index.js";
import { MONDAY, flush, later, oneKey, storeWith } from "./helpers.js";

/** Observe a counter through the same public reading and log a host uses. */
function mountCounter(source: Source<{ n: number }>, world: World) {
  const lines: string[] = [];
  const deck = mountDeck(oneKey(key({ read: view => view.data(source), show: () => null })), {
    at: MONDAY, world, log: line => lines.push(line),
  });
  return { deck, lines };
}

it("lets the host recover from a scrubbed schema error before the deck sees a report", async () => {
  const token = 'fixture-only-token"\\value';
  const escaped = JSON.stringify(token).slice(1, -1);
  const source = defineSource({
    name: "counter", shape: { n: "integer" }, secrets: ["pollBoundaryToken"], cadenceMs: 1_000,
    fetch: ({ secrets }) => Promise.resolve({ n: `${"p".repeat(70)}${secrets.pollBoundaryToken}` as unknown as number }),
  });
  const live = liveWorld({ secrets: storeWith({ pollBoundaryToken: token }) });
  const errors: unknown[] = [];
  const world: World = {
    ...live,
    async fetch(each, { read }) {
      try {
        return await live.fetch(each, { read });
      } catch (error) {
        errors.push(error);
        if (errors.length === 1) return { n: 7 };
        throw error;
      }
    },
  };
  const { deck, lines } = mountCounter(source, world);
  try {
    await flush();
    expect(errors).toHaveLength(1);
    const error = errors[0];
    if (!(error instanceof Error)) throw new Error("the host did not receive the schema error");
    const message = `counter returned data outside its schema: $.n: expected an integer, got "${"p".repeat(70)}[secret pollBoundaryToken]"`;
    expect(Object.getPrototypeOf(error)).toBe(Error.prototype);
    expect(error.name).toBe("Error");
    expect(error.message).toBe(message);
    expect(Reflect.ownKeys(error)).toEqual(Reflect.ownKeys(new Error(message)));
    expect(Object.getOwnPropertyDescriptor(error, "message")).toEqual({ value: message, writable: true, enumerable: false, configurable: true });
    expect(Object.getOwnPropertyDescriptor(error, "stack")).toMatchObject({ enumerable: false, configurable: true });
    expect(JSON.stringify(error)).toBe("{}");
    const detail = `${String(error)}\n${inspect(error, { showHidden: true })}`;
    expect(detail).not.toContain(token);
    expect(detail).not.toContain(escaped);
    expect(deck.read(source)).toMatchObject({ value: { n: 7 }, stale: false });
    expect(lines).toEqual([]);

    deck.advanceTo(later(1_000));
    await flush();
    expect(errors).toHaveLength(2);
    expect(deck.read(source)).toMatchObject({ value: { n: 7 }, stale: true });
    expect(lines).toHaveLength(1);
    expect(lines[0]).toContain("[secret pollBoundaryToken]");
    expect(lines[0]).toContain(`(${String(70 + token.length)} characters)`);
    expect(lines[0]).not.toContain(token);
    expect(lines[0]).not.toContain(escaped);
    expect(lines[0]).not.toContain("fixture-only");
  } finally {
    deck.stop();
  }
});

it.each(["host mutation", "changing getter"] as const)("checks the host's answer after a %s", async kind => {
  let reads = 0;
  const mutable = { n: 1 };
  const report = kind === "host mutation" ? mutable : { get n() { return ++reads === 1 ? 1 : 1.5; } };
  const fetch = vi.fn(() => Promise.resolve(report)).mockResolvedValueOnce({ n: 7 });
  const source = defineSource({ name: "counter", shape: { n: "integer" }, cadenceMs: 1_000, fetch });
  const live = liveWorld({ secrets: noSecrets });
  const received: unknown[] = [];
  const world: World = {
    ...live,
    async fetch(each, { read }) {
      const data = await live.fetch(each, { read });
      received.push(data);
      if (kind === "host mutation" && data === mutable) mutable.n = 1.5;
      return data;
    },
  };
  const { deck, lines } = mountCounter(source, world);
  try {
    await flush();
    deck.advanceTo(later(1_000));
    await flush();
    expect(fetch).toHaveBeenCalledTimes(2);
    expect(received[1]).toBe(report);
    expect(deck.read(source)).toMatchObject({ value: { n: 7 }, stale: true });
    expect(lines).toEqual(["counter: fetched data outside its shape: $.n: expected an integer, got 1.5"]);
    if (kind === "changing getter") expect(reads).toBe(2);
  } finally {
    deck.stop();
  }
});

it("starts the fetch on the last secret's read continuation", async () => {
  const order: string[] = [];
  const read = vi.fn((name: string) => {
    order.push(`read ${name}`);
    queueMicrotask(() => { queueMicrotask(() => { order.push(`after ${name}`); }); });
    return Promise.resolve(`fixture-${name}`);
  });
  const source = defineSource({
    name: "counter", shape: { n: "integer" }, secrets: ["first", "second"],
    fetch: ({ secrets }) => {
      order.push("fetch");
      expect(secrets).toEqual({ first: "fixture-first", second: "fixture-second" });
      return Promise.resolve({ n: 1 });
    },
  });
  const world = liveWorld({ secrets: { read, howToStore: () => "fixture store" } });
  await expect(world.fetch(source, { read: () => Promise.reject(new Error("no kept data")) })).resolves.toEqual({ n: 1 });
  expect(order).toEqual(["read first", "read second", "after first", "fetch", "after second"]);
  expect(read).toHaveBeenCalledTimes(2);
});

it("waits until the public world result to assimilate a changing thenable", async () => {
  let thenReads = 0;
  const report = { n: 1 };
  Object.defineProperty(report, "then", {
    get() {
      thenReads += 1;
      if (thenReads === 1) return undefined;
      return (resolve: (next: { n: number }) => void) => { resolve({ n: thenReads }); };
    },
  });
  const source = defineSource({ name: "counter", shape: { n: "integer" }, fetch: () => report as unknown as Promise<typeof report> });
  const live = liveWorld({ secrets: noSecrets });
  const { deck, lines } = mountCounter(source, live);
  try {
    await flush();
    expect(thenReads).toBe(2);
    expect(deck.read(source)).toMatchObject({ value: { n: 2 }, stale: false });
    expect(lines).toEqual([]);
  } finally {
    deck.stop();
  }
});

it("settles a failed poll whose rejection cannot be converted to text", async () => {
  const unreadable = { toString(): never { throw new Error("cannot describe rejection"); } };
  const hostile = new Error();
  Object.defineProperty(hostile, "message", {
    get(): never {
      // Exercise a rejection that also throws when core attempts to describe it.
      // eslint-disable-next-line @typescript-eslint/only-throw-error
      throw unreadable;
    },
  });
  const fetch = vi.fn(() => Promise.resolve({ n: 8 }))
    .mockResolvedValueOnce({ n: 7 })
    .mockRejectedValueOnce(hostile);
  const source = defineSource({ name: "counter", shape: { n: "integer" }, cadenceMs: 1_000, fetch });
  const { deck, lines } = mountCounter(source, liveWorld({ secrets: noSecrets }));
  try {
    await flush();
    deck.advanceTo(later(1_000));
    await flush();
    expect(deck.read(source)).toMatchObject({ value: { n: 7 }, stale: true });
    expect(deck.nextFetch(source)).toEqual(later(2_000));
    deck.advanceTo(later(2_000));
    await flush();
    expect(deck.read(source)).toMatchObject({ value: { n: 8 }, stale: false });
    expect(lines).toEqual(["counter: <unprintable value>", "counter: recovered"]);
  } finally {
    deck.stop();
  }
});
