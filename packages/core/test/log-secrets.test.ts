/** A world may rebuild a connection while forwarding it to the live world. */
import { describe, expect, it, vi } from "vitest";
import * as core from "../src/index.js";
import { action, defineActions, defineFeed, key, liveWorld, mountDeck } from "../src/index.js";
import { flush, MONDAY, oneKey, storeWith } from "./runtime/helpers.js";

it("scrubs a value the world read when a wrapper rebuilds the request with its own signal", async () => {
  vi.useFakeTimers();
  try {
    const token = "fixture-tok-rebuiltSignal";
    let reads = 0;
    const secrets = { read: (name: string) => name !== "rebuiltSignalToken" ? Promise.resolve(undefined) : ++reads === 1 ? Promise.resolve(token) : new Promise<string | undefined>(() => undefined), howToStore: () => "Store it." };
    const inner = liveWorld({ secrets });
    const world = { ...inner, secrets: inner.secrets, connect: (source: Parameters<typeof inner.connect>[0], connection: Parameters<typeof inner.connect>[1]) => inner.connect(source, { emit: connection.emit, signal: new AbortController().signal }) };
    const feed = defineFeed({ name: "feed", keep: 1, shape: { n: "integer" }, secrets: ["rebuiltSignalToken"], connect: ({ secrets: values, emit }) => { emit({ n: values.rebuiltSignalToken as unknown as number }); return new Promise<void>(() => undefined); } });
    const lines: string[] = [];
    const deck = mountDeck(oneKey(key({ read: view => view.data(feed), show: () => null })), { at: MONDAY, world, log: line => { lines.push(line); } });
    await vi.advanceTimersByTimeAsync(1_001);
    expect(lines.join("\n")).toContain("event outside its shape was dropped");
    expect(lines.join("\n")).not.toContain(token);
    deck.stop();
  } finally { vi.useRealTimers(); }
});

it("exposes the store the live world reads", () => {
  const secrets = storeWith({ token: "fixture-store" });
  expect(liveWorld({ secrets }).secrets).toBe(secrets);
});

it("releases held log lines when a secret read passes its deadline or the deck stops", async () => {
  vi.useFakeTimers();
  try {
    for (const end of ["deadline", "stop"] as const) {
      const name = end === "deadline" ? "deadlineToken" : "stopToken";
      const secrets = { read: (key: string) => key === name ? new Promise<string | undefined>(() => undefined) : Promise.resolve(undefined), howToStore: () => "Store it." };
      const { use } = defineActions({ secrets: [name] }, { use: action(() => undefined) });
      const feed = defineFeed({ name: "push", keep: 1, shape: { n: "integer" }, connect: ({ emit }) => { emit({ n: "fixture-bad" as unknown as number }); return new Promise<void>(() => undefined); } });
      const lines: string[] = [];
      const options = { at: MONDAY, world: liveWorld({ secrets }), log: (line: string) => { lines.push(line); } };
      const deck = mountDeck(oneKey(key({ read: view => view.data(feed), show: () => null, tap: use() })), options);
      await vi.advanceTimersByTimeAsync(0);
      expect(lines).toEqual([]);
      if (end === "deadline") await vi.advanceTimersByTimeAsync(2_000);
      else deck.stop();
      expect(lines.join("\n")).toContain("event outside its shape was dropped");
      deck.stop();
    }
  } finally { vi.useRealTimers(); }
});

it("scrubs a secret value that arrives late from the lines after it", async () => {
  vi.useFakeTimers();
  try {
    const pending = Promise.withResolvers<string | undefined>();
    const token = "fixture-arrives-late";
    const secrets = { read: (name: string) => name === "lateValueToken" ? pending.promise : Promise.resolve(undefined), howToStore: () => "Store it." };
    const { use } = defineActions({ secrets: ["lateValueToken"] }, { use: action(() => undefined) });
    let emit: ((event: { n: number }) => void) | undefined;
    const feed = defineFeed({ name: "push", keep: 1, shape: { n: "integer" }, connect: connection => { emit = connection.emit; return new Promise<void>(() => undefined); } });
    const lines: string[] = [];
    const options = { at: MONDAY, world: liveWorld({ secrets }), log: (line: string) => { lines.push(line); } };
    const deck = mountDeck(oneKey(key({ read: view => view.data(feed), show: () => null, tap: use() })), options);
    await vi.advanceTimersByTimeAsync(2_000);
    emit?.({ n: 1.5 });
    await vi.advanceTimersByTimeAsync(2_000);
    expect(lines).toHaveLength(1);
    pending.resolve(token);
    await vi.advanceTimersByTimeAsync(0);
    emit?.({ n: token as unknown as number });
    await vi.advanceTimersByTimeAsync(0);
    expect(lines).toHaveLength(2);
    expect(lines[1]).toContain("[secret lateValueToken]");
    expect(lines[1]).not.toContain(token);
    deck.stop();
  } finally { vi.useRealTimers(); }
});

it("holds no log line under noSecrets when another deck declares secrets", async () => {
  const { use } = defineActions({ secrets: ["otherDeckToken"] }, { use: action(() => undefined) });
  const otherDeck = oneKey(key({ show: () => null, tap: use() }));
  expect(otherDeck).toBeDefined();
  let emit: ((event: { n: number }) => void) | undefined;
  const feed = defineFeed({ name: "push", keep: 1, shape: { n: "integer" }, connect: connection => { emit = connection.emit; return new Promise<void>(() => undefined); } });
  const lines: string[] = [];
  const options = { at: MONDAY, world: liveWorld({ secrets: core.noSecrets }), log: (line: string) => { lines.push(line); } };
  const deck = mountDeck(oneKey(key({ read: view => view.data(feed), show: () => null })), options);
  await flush();
  emit?.({ n: 1.5 });
  expect(lines.join("\n")).toContain("event outside its shape was dropped");
  deck.stop();
});

it("core protects a never-read secret through a rebuilt feed context", async () => {
  const token = 'fixture-core-"token';
  const secrets = { read: (name: string) => Promise.resolve(name === "coreToken" ? token : undefined), howToStore: () => "Store it." };
  const inner = liveWorld({ secrets });
  const world = { secrets: inner.secrets, perform: inner.perform.bind(inner), fetch: inner.fetch.bind(inner), load: inner.load.bind(inner), keep: inner.keep.bind(inner), connect: (source: Parameters<typeof inner.connect>[0], connection: Parameters<typeof inner.connect>[1]) => inner.connect(source, { emit: connection.emit, signal: connection.signal }) };
  const { use } = defineActions({ secrets: ["coreToken"] }, { use: action(() => undefined) });
  const feed = defineFeed({ name: "push", keep: 1, shape: { n: "integer" }, connect: ({ emit }) => { emit({ n: token as unknown as number }); return new Promise<void>(() => undefined); } });
  const lines: string[] = [];
  const options = { at: MONDAY, world, log: (line: string) => { lines.push(line); } };
  const deck = mountDeck(oneKey(key({ read: view => view.data(feed), show: () => null, tap: use() })), options);
  try {
    await flush();
    expect(lines.some(line => line.includes("event outside its shape was dropped"))).toBe(true);
    for (const line of lines) {
      expect(line).not.toContain(token);
      expect(line).not.toContain(JSON.stringify(token).slice(1, -1));
    }
  } finally {
    deck.stop();
  }
});

describe("runtime log protection", () => {
  it.each(["forwarded", "copied", "rebuilt"] as const)("protects a feed violation through a world with %s context", async mode => {
    const token = 'dummy-tok"en';
    const lines: string[] = [];
    const secrets = storeWith({ token });
    const inner = liveWorld({ secrets });
    const world = { secrets: inner.secrets, perform: inner.perform.bind(inner), fetch: inner.fetch.bind(inner), load: inner.load.bind(inner), keep: inner.keep.bind(inner), connect: (source: Parameters<typeof inner.connect>[0], connection: Parameters<typeof inner.connect>[1]) => inner.connect(source, mode === "copied" ? { ...connection } : mode === "rebuilt" ? { emit: connection.emit, signal: connection.signal } : connection) };
    const { use } = defineActions({ secrets: ["token"] }, { use: action(() => undefined) });
    const feed = defineFeed({ name: "push", keep: 1, shape: { n: "integer" }, connect: ({ emit }) => { emit({ n: token as unknown as number }); return new Promise<void>(() => undefined); } });
    const options = { at: MONDAY, world,  log: (line: string) => { lines.push(line); } };
    const deck = mountDeck(oneKey(key({ read: view => view.data(feed), show: () => null, tap: use() })), options);
    await flush();
    expect(lines.join("\n")).toContain("event outside its shape was dropped");
    expect(lines.join("\n")).toContain("[secret token]");
    expect(lines.join("\n")).not.toContain(JSON.stringify(token).slice(1, -1));
    deck.stop();
  });
});
