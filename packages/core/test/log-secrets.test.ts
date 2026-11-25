/** A world may rebuild a connection while forwarding it to the live world. */
import { describe, expect, it } from "vitest";
import { action, defineActions, defineFeed, key, liveWorld, mountDeck } from "../src/index.js";
import { flush, MONDAY, oneKey, storeWith } from "./runtime/helpers.js";

it("core protects a never-read secret through a rebuilt feed context", async () => {
  const token = 'fixture-core-"token';
  const secrets = { read: (name: string) => Promise.resolve(name === "coreToken" ? token : undefined), howToStore: () => "Store it." };
  const inner = liveWorld({ secrets });
  const world = { ...inner, connect: (source: Parameters<typeof inner.connect>[0], connection: Parameters<typeof inner.connect>[1]) => inner.connect(source, { emit: connection.emit, signal: connection.signal }) };
  const { use } = defineActions({ secrets: ["coreToken"] }, { use: action(() => undefined) });
  const feed = defineFeed({ name: "push", keep: 1, shape: { n: "integer" }, connect: ({ emit }) => { emit({ n: token as unknown as number }); return new Promise<void>(() => undefined); } });
  const lines: string[] = [];
  const options = { at: MONDAY, world, secrets, log: (line: string) => { lines.push(line); } };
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
    const world = { ...inner, connect: (source: Parameters<typeof inner.connect>[0], connection: Parameters<typeof inner.connect>[1]) => inner.connect(source, mode === "copied" ? { ...connection } : mode === "rebuilt" ? { emit: connection.emit, signal: connection.signal } : connection) };
    defineActions({ secrets: ["token"] }, { use: action(() => undefined) });
    const feed = defineFeed({ name: "push", keep: 1, shape: { n: "integer" }, connect: ({ emit }) => { emit({ n: token as unknown as number }); return new Promise<void>(() => undefined); } });
    const options = { at: MONDAY, world, secrets, log: (line: string) => { lines.push(line); } };
    const deck = mountDeck(oneKey(key({ read: view => view.data(feed), show: () => null })), options);
    await flush();
    expect(lines.join("\n")).toContain("event outside its shape was dropped");
    expect(lines.join("\n")).toContain("[secret token]");
    expect(lines.join("\n")).not.toContain(JSON.stringify(token).slice(1, -1));
    deck.stop();
  });
});
