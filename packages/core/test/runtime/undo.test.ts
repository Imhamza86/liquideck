/** A protected press may affect the light only after its own undo is durably saved. */
import { readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";

import { action, defineActions, defineUndo, key, liveWorld, mountDeck, noSecrets, type KeptStore, type Source, type World } from "../../src/index.js";
import { flush, label, later, MONDAY, oneKey, tap } from "./helpers.js";

/** Each durable write can fail, become visible without a reply, or acknowledge publication. */
function fixture() {
  const stored = new Map<string, string>();
  const writes: { readonly name: string; publish(): void; acknowledge(): void; fail(): void }[] = [];
  const store: KeptStore = {
    read: name => Promise.resolve(stored.get(name)),
    write: () => Promise.reject(new Error("ordinary writes cannot save undo")),
    writeDurably(name, text, previous) {
      if (stored.get(name) !== previous) return Promise.reject(new Error("slot changed"));
      const reply = Promise.withResolvers<undefined>();
      const publish = () => { stored.set(name, text); };
      writes.push({ name, publish, acknowledge: () => { publish(); reply.resolve(undefined); }, fail: () => { reply.reject(new Error("could not confirm save")); } });
      return reply.promise;
    },
  };
  const light = { on: true, id: undefined as string | undefined, start: vi.fn<(record: { readonly id: string }) => void>(), undo: vi.fn<(record: { readonly id: string }) => Promise<void>>() };
  light.undo.mockResolvedValue(undefined);
  const slot = defineUndo({
    name: "light",
    shape: { target: "string" },
    start: record => { light.start(record); light.on = true; light.id = record.id; },
    undo: async record => { await light.undo(record); if (light.id === record.id) light.on = false; },
  });
  const lines: string[] = [];
  const deck = oneKey(key({
    read: view => view.data(slot.source),
    show: reading => label(reading.expected ? "saving" : reading.stale ? "could not save" : reading.value?.pending === undefined ? "ready" : "undo owed"),
    tap: () => slot.start({ target: "desk" }, later(1_000)),
  }));
  const world = liveWorld({ secrets: noSecrets, kept: store });
  const mount = (kept?: KeptStore) => mountDeck(deck, { at: MONDAY, world: kept === undefined ? world : liveWorld({ secrets: noSecrets, kept }), log: line => lines.push(line) });
  return { mount, slot, store, light, writes, stored, lines };
}

describe("protected undo", () => {
  it("does not let a world with only ordinary keep acknowledge protected preparation", async () => {
    const { store, writes } = fixture();
    const live = liveWorld({ secrets: noSecrets, kept: store });
    const keep = vi.fn(() => Promise.resolve());
    // This existing adapter acknowledges ordinary writes without durable storage.
    const world: World = {
      secrets: live.secrets,
      perform: request => live.perform(request),
      fetch: (source, reads) => live.fetch(source, reads),
      connect: (source, connection) => live.connect(source, connection),
      load: source => live.load(source),
      keep,
    };
    const start = vi.fn();
    const slot = defineUndo({ name: "light", shape: {}, start, undo: () => undefined });
    const running = mountDeck(oneKey(key({ show: () => label("light") })), { at: MONDAY, world, log: () => undefined });
    try {
      running.perform(slot.start({}, later(1_000)));
      await flush();
      expect(start).not.toHaveBeenCalled();
      expect(keep).not.toHaveBeenCalled();
      expect(writes).toHaveLength(0);
      expect(running.read(slot.source).stale).toBe(true);
    } finally { running.stop(); }
  });

  it("gives the start, reads and the undo on a fresh mount the same storage-shaped data", async () => {
    const { store, writes, stored } = fixture();
    const active = new Map<string, string>();
    const targets: string[] = [];
    const slot = defineUndo({
      name: "light", shape: { "zone?": "string", when: "date" },
      start: ({ id, data }) => {
        const target = Object.hasOwn(data, "zone") ? "desk" : "porch";
        targets.push(target);
        active.set(target, id);
      },
      undo: ({ id, data }) => {
        const target = Object.hasOwn(data, "zone") ? "desk" : "porch";
        targets.push(target);
        if (active.get(target) === id) active.delete(target);
      },
    });
    const mount = () => mountDeck(oneKey(key({ show: () => label("light") })), { at: MONDAY, world: liveWorld({ secrets: noSecrets, kept: store }) });
    const first = mount();
    const second = mount();
    try {
      first.perform(slot.start({ zone: undefined, when: later(50) }, later(1_000)));
      await flush();
      writes[0]?.acknowledge();
      await flush();
      const record = first.read(slot.source).value?.pending;
      if (record === undefined) throw new Error("the saved record must be readable");
      expect(stored.get("light.undo")).toBe(JSON.stringify({ pending: record }));
      expect(Object.hasOwn(record.data, "zone")).toBe(false);
      expect(record.data.when).toEqual(later(50));
      first.stop();
      second.read(slot.source);
      await flush();
      expect(second.read(slot.source).value?.pending).toStrictEqual(record);
      second.perform(slot.undo(record.id));
      await flush();
      writes[1]?.acknowledge();
      await flush();
      expect(targets).toEqual(["porch", "porch"]);
      expect(active.size).toBe(0);
      expect(stored.get("light.undo")).toBe("{}");
    } finally { first.stop(); second.stop(); }
  });

  it("lets the service fence a late start and confirm undo while the start callback is still waiting", async () => {
    const { store, writes, stored } = fixture();
    const ready = Promise.withResolvers<undefined>();
    const active = new Set<string>();
    const ended = new Set<string>();
    const slot = defineUndo({
      name: "light", shape: {},
      start: async ({ id }) => { await ready.promise; if (!ended.has(id)) active.add(id); },
      undo: ({ id }) => { ended.add(id); active.delete(id); },
    });
    const running = mountDeck(oneKey(key({ show: () => label("light") })), { at: MONDAY, world: liveWorld({ secrets: noSecrets, kept: store }) });
    try {
      running.perform(slot.start({}, later(1_000)));
      await flush();
      writes[0]?.acknowledge();
      await flush();
      const record = running.read(slot.source).value?.pending;
      if (record === undefined) throw new Error("the saved record must be readable");
      running.perform(slot.undo(record.id));
      await flush();
      expect(ended.has(record.id)).toBe(true);
      expect(writes).toHaveLength(2);
      writes[1]?.acknowledge();
      await flush();
      expect(stored.get("light.undo")).toBe("{}");
      ready.resolve(undefined);
      await flush();
      expect(active.size).toBe(0);
    } finally { ready.resolve(undefined); running.stop(); }
  });

  it("keeps the confirmed record visible through an unacknowledged completion", async () => {
    const { mount, writes, slot } = fixture();
    const running = mount();
    try {
      tap(running, 0, 0);
      await flush();
      writes[0]?.acknowledge();
      await flush();
      const record = running.read(slot.source).value?.pending;
      if (record === undefined) throw new Error("the saved record must be readable");
      running.perform(slot.undo(record.id));
      await flush();
      expect(running.read(slot.source)).toMatchObject({ value: { pending: record }, expected: true });
      writes[1]?.fail();
      await flush();
      expect(running.read(slot.source)).toMatchObject({ value: { pending: record }, expected: false, stale: true });
    } finally { running.stop(); }
  });

  it("refuses to start when saving fails and lets the key report the failure", async () => {
    const { mount, writes, light } = fixture();
    const running = mount();
    await flush();
    tap(running, 0, 0);
    await flush();
    writes[0]?.fail();
    await flush();
    expect(light.start).not.toHaveBeenCalled();
    expect(running.key(0, 0).texts).toEqual(["could not save"]);
  });

  it.each([false, true])("starts nothing when the save hangs (visible on disk: %s)", async (published) => {
    const { mount, writes, light } = fixture();
    const running = mount();
    await flush();
    tap(running, 0, 0);
    await flush();
    if (published) writes[0]?.publish();
    running.advanceTo(later(60_000));
    tap(running, 0, 0);
    await flush();
    expect(writes).toHaveLength(1);
    expect(light.start).not.toHaveBeenCalled();
    expect(light.undo).not.toHaveBeenCalled();
    expect(light.on).toBe(true);
    expect(running.key(0, 0).texts).toEqual(["saving"]);
    running.stop();
  });

  it("treats a saved record with a lost reply as owed after rereading", async () => {
    const { mount, writes, light } = fixture();
    const running = mount();
    await flush();
    tap(running, 0, 0);
    await flush();
    writes[0]?.publish();
    writes[0]?.fail();
    await flush();
    expect(running.key(0, 0).texts).toEqual(["could not save"]);
    tap(running, 0, 0);
    await flush();
    expect(writes).toHaveLength(1);
    expect(light.start).not.toHaveBeenCalled();
    expect(light.undo).not.toHaveBeenCalled();
    expect(light.on).toBe(true);
    expect(running.key(0, 0).texts).toEqual(["undo owed"]);
  });

  it("lets one racing press start with the exact saved record and drops presses while owed", async () => {
    const { mount, writes, stored, light, slot } = fixture();
    const running = mount();
    tap(running, 0, 0);
    running.perform(slot.start({ target: "other" }, later(2_000)));
    await flush();
    expect(writes).toHaveLength(1);
    expect(light.start).not.toHaveBeenCalled();
    writes[0]?.acknowledge();
    await flush();
    const id = running.read(slot.source).value?.pending?.id;
    expect(id).toEqual(expect.any(String));
    expect(light.start).toHaveBeenCalledExactlyOnceWith({ id, at: later(1_000), data: { target: "desk" } });
    const write = writes[0];
    expect(write && stored.get(write.name)).toBe(JSON.stringify({ pending: light.start.mock.calls[0]?.[0] }));
    tap(running, 0, 0);
    await flush();
    expect(writes).toHaveLength(1);
    expect(running.key(0, 0).texts).toEqual(["undo owed"]);
  });

  it("refuses an insert from an old empty reading when the store now holds an undo", async () => {
    const { mount, writes, light, lines } = fixture();
    const first = mount();
    const stale = mount();
    await flush();
    tap(first, 0, 0);
    await flush();
    writes[0]?.acknowledge();
    await flush();
    tap(stale, 0, 0);
    await flush();
    expect(writes).toHaveLength(1);
    expect(light.start).toHaveBeenCalledTimes(1);
    expect(lines.some(line => line.includes("slot changed"))).toBe(true);
  });

  it("keeps new starts closed when saved data is unreadable", async () => {
    const { mount, writes, light, stored } = fixture();
    stored.set("light.undo", '{"pending":{"id":"old"}}');
    const running = mount();
    await flush();
    tap(running, 0, 0);
    await flush();
    expect(writes).toHaveLength(0);
    expect(light.start).not.toHaveBeenCalled();
    expect(running.key(0, 0).texts).toEqual(["could not save"]);
  });

  it("clears only after undo succeeds, and an older completion cannot clear a newer id", async () => {
    const { mount, writes, light, slot } = fixture();
    const running = mount();
    tap(running, 0, 0);
    await flush();
    writes[0]?.acknowledge();
    await flush();
    const first = running.read(slot.source).value?.pending;
    if (first === undefined) throw new Error("the first undo must be owed");

    light.undo.mockRejectedValueOnce(new Error("light unreachable"));
    running.perform(slot.undo(first.id));
    await flush();
    expect(writes).toHaveLength(1);
    expect(running.read(slot.source).value?.pending?.id).toBe(first.id);

    const delayed = Promise.withResolvers<undefined>();
    light.undo.mockReturnValueOnce(delayed.promise);
    running.perform(slot.undo(first.id));
    await flush();
    expect(writes).toHaveLength(1);
    running.perform(slot.undo(first.id));
    await flush();
    expect(writes).toHaveLength(2);
    tap(running, 0, 0);
    await flush();
    expect(running.key(0, 0).texts).toEqual(["saving"]);
    writes[1]?.acknowledge();
    await flush();
    expect(running.read(slot.source).value?.pending).toBeUndefined();
    expect(light.start).toHaveBeenCalledTimes(1);

    tap(running, 0, 0);
    await flush();
    writes[2]?.acknowledge();
    await flush();
    const second = running.read(slot.source).value?.pending;
    expect(second?.id).toEqual(expect.any(String));
    expect(second?.id).not.toBe(first.id);
    delayed.resolve(undefined);
    await flush();
    expect(writes).toHaveLength(3);
    expect(running.read(slot.source).value?.pending).toEqual(second);
    expect(light.on).toBe(true);
  });

  it("refuses ordinary write and expect even if a caller bypasses their types", async () => {
    const { mount, slot, writes, lines } = fixture();
    const running = mount();
    await flush();
    const edit = vi.fn(() => ({}));
    const body = vi.fn();
    const source: Source<unknown> = slot.source;
    // Even with structural access to Source.patch, the protected slot refuses the request.
    const expectChange = () => source.patch(edit);
    const actions = defineActions({
      write: action(async (_, { write }) => {
        // @ts-expect-error A protected slot is a readable source without the kept-write brand.
        await write(slot.source, edit);
      }),
      expect: action(body, { expect: expectChange }),
    });
    running.perform(actions.write());
    expect(() => { running.perform(actions.expect()); }).toThrow(/protected/);
    await flush();
    expect(lines.some(line => line.includes("protected undo slot; it cannot be changed by write"))).toBe(true);
    expect(edit).not.toHaveBeenCalled();
    expect(body).not.toHaveBeenCalled();
    expect(writes).toHaveLength(0);
  });

  it("never substitutes ordinary or in-memory storage for durable confirmation", async () => {
    const { mount, store, light } = fixture();
    const write = vi.fn((name: string, value: string) => store.write(name, value));
    const running = mount({ read: name => store.read(name), write });
    tap(running, 0, 0);
    await flush();
    expect(write).not.toHaveBeenCalled();
    expect(light.start).not.toHaveBeenCalled();
    expect(running.key(0, 0).texts).toEqual(["could not save"]);
  });

  it("does not start after stop even if the pending insert is later acknowledged", async () => {
    const { mount, writes, light } = fixture();
    const running = mount();
    tap(running, 0, 0);
    await flush();
    expect(writes).toHaveLength(1);
    running.stop();
    writes[0]?.acknowledge();
    await flush();
    expect(light.start).not.toHaveBeenCalled();
  });
});

describe("protected undo author contract", () => {
  const api = readFileSync(new URL("../../src/undo.ts", import.meta.url), "utf8").replaceAll(/\s+/g, " ");
  const release = readFileSync(new URL("../../../../.changeset/protected-undo-slot.md", import.meta.url), "utf8").replaceAll(/\s+/g, " ");

  it("requires the service to reject a late start for an ID after undo succeeds", () => {
    for (const text of [api, release]) expect(text).toMatch(/reject a late start for the same ID after undo succeeds/i);
  });

  it("restricts saved records to their profile and stable service account", () => {
    for (const text of [api, release]) {
      expect(text).toMatch(/do not copy.*undo files between profiles/i);
      expect(text).toMatch(/do not copy[^.]+ or change which account a saved name means/i);
    }
  });

  it("states that a missing save reply can leave the key saving indefinitely and undo is explicit", () => {
    for (const text of [api, release]) {
      expect(text).toMatch(/save.*saving indefinitely/i);
      expect(text).toMatch(/explicit undo|issue undo explicitly/i);
    }
    expect(release).toMatch(/cross-process.*push.*transfer.*restart.*upgrade/i);
  });
});
