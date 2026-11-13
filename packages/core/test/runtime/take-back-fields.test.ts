/**
 * A failed press restores only its changed top-level fields that still
 * equal what it wrote. Expected data follows the kept-source contract;
 * nested values are indivisible and non-plain values retain write ownership.
 */
import { describe, expect, it } from "vitest";

import { action, defineActions, defineKeptSource, mountDeck } from "../../src/index.js";
import { MONDAY, flush, onePage, recordingWorld } from "./helpers.js";

/** Independent fields let annotation succeed while ending remains pending. */
const work = defineKeptSource({ name: "work", shape: { ended: "boolean", extra: "integer" }, initial: { ended: false, extra: 0 } });

/** Each press records a run whose outcome the test controls. */
const { end, annotate, reopen } = defineActions({
  end: action(() => undefined, { expect: () => work.patch((data) => ({ ...data, ended: true })) }),
  annotate: action<number>(() => undefined, { expect: (extra) => work.patch((data) => ({ ...data, extra })) }),
  reopen: action(() => undefined, { expect: () => work.patch((data) => ({ ...data, ended: false })) }),
});

describe("a failed press's top-level take-back", () => {
  it("restores ended while preserving a later annotation, including after restart", async () => {
    const recording = recordingWorld();
    const first = mountDeck(onePage(), { at: MONDAY, world: recording.world, log: () => undefined });
    first.read(work);
    await flush();
    first.perform(end());
    first.perform(annotate(7));
    recording.runs[1]?.work();
    await flush();
    recording.runs[0]?.fail("ending failed");
    await flush();
    const beforeRestart = first.read(work).value;
    // Stop and reload before asserting so persisted take-back is proved independently.
    first.stop();
    const restarted = mountDeck(onePage(), { at: MONDAY, world: recording.world });
    restarted.read(work);
    await flush();
    expect(restarted.read(work)).toMatchObject({ value: { ended: false, extra: 7 }, expected: false, stale: false });
    expect(beforeRestart).toEqual({ ended: false, extra: 7 });
    expect(recording.stored.get("work")).toEqual({ ended: false, extra: 7 });
  });

  it("preserves a later change to the same field while restoring another changed field", async () => {
    const recording = recordingWorld();
    const { finish } = defineActions({ finish: action(() => undefined, { expect: () => work.patch(() => ({ ended: true, extra: 1 })) }) });
    const running = mountDeck(onePage(), { at: MONDAY, world: recording.world, log: () => undefined });
    running.read(work);
    await flush();
    running.perform(finish());
    running.perform(annotate(7));
    recording.runs[1]?.work();
    recording.runs[0]?.fail("ending failed");
    await flush();
    expect(running.read(work)).toMatchObject({ value: { ended: false, extra: 7 }, expected: false });
  });

  it("takes a field back even when a later successful press wrote the same value", async () => {
    const recording = recordingWorld();
    const running = mountDeck(onePage(), { at: MONDAY, world: recording.world, log: () => undefined });
    running.read(work);
    await flush();
    running.perform(end());
    running.perform(reopen());
    recording.runs[1]?.work();
    running.perform(end());
    recording.runs[2]?.work();
    recording.runs[0]?.fail("ending failed");
    await flush();
    expect(running.read(work)).toMatchObject({ value: { ended: false, extra: 0 }, expected: false });
  });

  it.each([false, true])("treats a nested value as one field when changed later is %s", async (changedLater) => {
    const nested = defineKeptSource({ name: "nested", shape: { detail: { ended: "boolean", note: "integer" }, extra: "integer" }, initial: { detail: { ended: false, note: 0 }, extra: 0 } });
    const { finish, update } = defineActions({
      finish: action(() => undefined, { expect: () => nested.patch((data) => ({ ...data, detail: { ended: true, note: 1 } })) }),
      update: action(() => undefined, { expect: () => nested.patch(() => ({ detail: { ended: true, note: changedLater ? 9 : 1 }, extra: 7 })) }),
    });
    const recording = recordingWorld();
    const running = mountDeck(onePage(), { at: MONDAY, world: recording.world, log: () => undefined });
    running.read(nested);
    await flush();
    running.perform(finish());
    running.perform(update());
    recording.runs[1]?.work();
    recording.runs[0]?.fail("ending failed");
    await flush();
    expect(running.read(nested).value).toEqual({ detail: changedLater ? { ended: true, note: 9 } : { ended: false, note: 0 }, extra: 7 });
  });

  it("restores absent optional fields and compares dates and arrays by value", async () => {
    const dated = defineKeptSource({ name: "dated", shape: { "at?": "date", tags: [{ label: "string" }], extra: "integer" }, initial: { at: undefined, tags: [], extra: 0 } });
    const { finish, update } = defineActions({
      finish: action(() => undefined, { expect: () => dated.patch((data) => ({ ...data, at: new Date(MONDAY), tags: [{ label: "ended" }] })) }),
      update: action(() => undefined, { expect: () => dated.patch(() => ({ at: new Date(MONDAY), tags: [{ label: "ended" }], extra: 7 })) }),
    });
    const recording = recordingWorld();
    recording.stored.set("dated", { tags: [], extra: 0 });
    const running = mountDeck(onePage(), { at: MONDAY, world: recording.world, log: () => undefined });
    running.read(dated);
    await flush();
    running.perform(finish());
    running.perform(update());
    recording.runs[1]?.work();
    recording.runs[0]?.fail("ending failed");
    await flush();
    expect(running.read(dated).value).toStrictEqual({ tags: [], extra: 7 });
    expect(recording.stored.get("dated")).toEqual({ tags: [], extra: 7 });
  });

  it.each([false, true])("keeps whole-source ownership for a non-plain value when a later write is %s", async (laterWrite) => {
    /** A class can fit an object shape without being a plain record. */
    class Entry {
      /** Whether ending has been recorded. */
      readonly ended: boolean;
      /** Annotation held independently of ending. */
      readonly extra: number;

      constructor(ended: boolean, extra: number) {
        this.ended = ended;
        this.extra = extra;
      }
    }
    const { finish, update } = defineActions({
      finish: action(() => undefined, { expect: () => work.patch(() => new Entry(true, 0)) }),
      update: action(() => undefined, { expect: () => work.patch(() => new Entry(true, 7)) }),
    });
    const recording = recordingWorld();
    const running = mountDeck(onePage(), { at: MONDAY, world: recording.world, log: () => undefined });
    running.read(work);
    await flush();
    running.perform(finish());
    if (laterWrite) {
      running.perform(update());
      recording.runs[1]?.work();
    }
    recording.runs[0]?.fail("ending failed");
    await flush();
    expect(running.read(work).value).toEqual(laterWrite ? new Entry(true, 7) : { ended: false, extra: 0 });
  });

  it("restores a removed optional __proto__ field as its own data property", async () => {
    const reserved = defineKeptSource({ name: "reserved", shape: { "__proto__?": { ended: "boolean" }, extra: "integer" }, initial: { ["__proto__"]: { ended: false }, extra: 0 } });
    const { remove, update } = defineActions({
      remove: action(() => undefined, { expect: () => reserved.patch((data) => {
        // The shape allows absence as well as undefined for this field.
        const removed = { ...data };
        Reflect.deleteProperty(removed, "__proto__");
        return removed;
      }) }),
      update: action(() => undefined, { expect: () => reserved.patch((data) => ({ ...data, extra: 7 })) }),
    });
    const recording = recordingWorld();
    const running = mountDeck(onePage(), { at: MONDAY, world: recording.world, log: () => undefined });
    running.read(reserved);
    await flush();
    running.perform(remove());
    running.perform(update());
    recording.runs[1]?.work();
    recording.runs[0]?.fail("removal failed");
    await flush();
    expect(running.read(reserved).value).toStrictEqual({ ["__proto__"]: { ended: false }, extra: 7 });
    expect(recording.stored.get("reserved")).toStrictEqual({ ["__proto__"]: { ended: false }, extra: 7 });
  });

  it("plans an exclusive press against the same take-back that supersession applies", async () => {
    const { finish, next } = defineActions({ exclusive: true }, {
      finish: action(() => undefined, { expect: () => work.patch((data) => ({ ...data, ended: true })) }),
      next: action(() => undefined, { expect: () => work.patch((data) => ({ ...data, extra: data.extra + (data.ended ? 100 : 1) })) }),
    });
    const recording = recordingWorld();
    const running = mountDeck(onePage(), { at: MONDAY, world: recording.world });
    running.read(work);
    await flush();
    running.perform(finish());
    running.perform(annotate(7));
    recording.runs[1]?.work();
    await flush();
    running.perform(next());
    await flush();
    expect(running.read(work).value).toEqual({ ended: false, extra: 8 });
    expect(recording.runs[0]?.request.context.signal.aborted).toBe(true);
  });
});
