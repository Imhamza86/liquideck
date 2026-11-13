/**
 * A failed press restores only its changed top-level fields that still
 * equal what it wrote. Expected data follows the kept-source contract;
 * nested values are indivisible and non-plain whole data retains source ownership.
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

/** Shape-conforming kept data whose whole value has class identity. */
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
    expect(recording.keptReads.get("work")).toBe(2);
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

  it.each([false, true])("documents the equal-value limit with an intervening reopen %s: an earlier failure undoes a later end that worked", async (reopenBetween) => {
    const recording = recordingWorld();
    const running = mountDeck(onePage(), { at: MONDAY, world: recording.world, log: () => undefined });
    running.read(work);
    await flush();
    expect(running.read(work)).toMatchObject({ value: { ended: false, extra: 0 }, expected: false });
    running.perform(end());
    if (reopenBetween) {
      running.perform(reopen());
      recording.runs[1]?.work();
      await flush();
      expect(running.read(work).value).toEqual({ ended: false, extra: 0 });
    }
    running.perform(end());
    expect(recording.runs.map(({ request }) => request.action)).toEqual(reopenBetween ? ["end", "reopen", "end"] : ["end", "end"]);
    recording.runs.at(-1)?.work();
    await flush();
    expect(running.read(work)).toMatchObject({ value: { ended: true, extra: 0 }, expected: true });
    recording.runs[0]?.fail("ending failed");
    await flush();
    expect(running.read(work)).toMatchObject({ value: { ended: false, extra: 0 }, expected: false });
  });

  it("keeps the second successful end when repeated presses belong to an exclusive group", async () => {
    const { end: exclusiveEnd } = defineActions({ exclusive: true }, {
      end: action(() => undefined, { expect: () => work.patch((data) => ({ ...data, ended: true })) }),
    });
    const recording = recordingWorld();
    const running = mountDeck(onePage(), { at: MONDAY, world: recording.world, log: () => undefined });
    running.read(work);
    await flush();
    expect(running.read(work)).toMatchObject({ value: { ended: false, extra: 0 }, expected: false });
    running.perform(exclusiveEnd());
    running.perform(exclusiveEnd());
    expect(recording.runs.map(({ request }) => request.action)).toEqual(["end", "end"]);
    expect(recording.runs[0]?.request.context.signal.aborted).toBe(true);
    recording.runs[1]?.work();
    await flush();
    expect(running.read(work)).toMatchObject({ value: { ended: true, extra: 0 }, expected: false });
    recording.runs[0]?.fail("ending failed");
    await flush();
    expect(running.read(work)).toMatchObject({ value: { ended: true, extra: 0 }, expected: false });
  });

  it("keeps the take-back across a replug before the failure", async () => {
    const recording = recordingWorld();
    const running = mountDeck(onePage(), { at: MONDAY, world: recording.world, log: () => undefined });
    running.read(work);
    await flush();
    running.perform(end());
    running.perform(annotate(7));
    recording.runs[1]?.work();
    await flush();
    running.replugged();
    await flush();
    expect(running.read(work)).toMatchObject({ value: { ended: true, extra: 7 }, expected: true });
    expect(recording.keptReads.get("work")).toBe(1);
    recording.runs[0]?.fail("ending failed");
    await flush();
    expect(running.read(work)).toMatchObject({ value: { ended: false, extra: 7 }, expected: false });
  });

  it("takes back an earlier failure while a later annotation remains open", async () => {
    const recording = recordingWorld();
    const running = mountDeck(onePage(), { at: MONDAY, world: recording.world, log: () => undefined });
    running.read(work);
    await flush();
    running.perform(end());
    running.perform(annotate(7));
    expect(recording.runs).toHaveLength(2);
    recording.runs[0]?.fail("ending failed");
    await flush();
    expect(running.read(work)).toMatchObject({ value: { ended: false, extra: 7 }, expected: true });
    recording.runs[1]?.work();
    await flush();
    expect(running.read(work)).toMatchObject({ value: { ended: false, extra: 7 }, expected: false });
  });

  it.each([false, true])("takes back two independent failed fields with reverse failure order %s", async (reverse) => {
    const recording = recordingWorld();
    const running = mountDeck(onePage(), { at: MONDAY, world: recording.world, log: () => undefined });
    running.read(work);
    await flush();
    running.perform(end());
    running.perform(annotate(7));
    expect(recording.runs).toHaveLength(2);
    const [first, second] = reverse ? [1, 0] : [0, 1];
    recording.runs[first]?.fail("first failure");
    await flush();
    expect(running.read(work)).toMatchObject({ value: reverse ? { ended: true, extra: 0 } : { ended: false, extra: 7 }, expected: true });
    recording.runs[second]?.fail("second failure");
    await flush();
    expect(running.read(work)).toMatchObject({ value: { ended: false, extra: 0 }, expected: false });
  });

  it.each([false, true])("documents overlapping count failures with reverse failure order %s", async (reverse) => {
    const count = defineKeptSource({ name: "count", shape: { count: "integer" }, initial: { count: 0 } });
    const { add } = defineActions({ add: action(() => undefined, { expect: () => count.patch((data) => ({ count: data.count + 1 })) }) });
    const recording = recordingWorld();
    const running = mountDeck(onePage(), { at: MONDAY, world: recording.world, log: () => undefined });
    running.read(count);
    await flush();
    running.perform(add());
    running.perform(add());
    expect(recording.runs).toHaveLength(2);
    expect(running.read(count).value).toEqual({ count: 2 });
    const [first, second] = reverse ? [1, 0] : [0, 1];
    recording.runs[first]?.fail("first failure");
    await flush();
    expect(running.read(count)).toMatchObject({ value: { count: reverse ? 1 : 2 }, expected: true });
    recording.runs[second]?.fail("second failure");
    await flush();
    expect(running.read(count)).toMatchObject({ value: { count: reverse ? 0 : 1 }, expected: false });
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
    expect(running.read(work).value).toStrictEqual(laterWrite ? new Entry(true, 7) : { ended: false, extra: 0 });
  });

  it("preserves class identity when the current whole value is no longer plain", async () => {
    const later = new Entry(true, 7);
    const { replace } = defineActions({ replace: action(() => undefined, { expect: () => work.patch(() => later) }) });
    const recording = recordingWorld();
    const running = mountDeck(onePage(), { at: MONDAY, world: recording.world, log: () => undefined });
    running.read(work);
    await flush();
    running.perform(end());
    running.perform(replace());
    recording.runs[1]?.work();
    await flush();
    expect(running.read(work).value).toBe(later);
    recording.runs[0]?.fail("ending failed");
    await flush();
    expect(running.read(work)).toMatchObject({ expected: false });
    expect(running.read(work).value).toBe(later);
  });

  it.each([false, true])("uses whole-source ownership when the value before the press is a class and a later write is %s", async (laterWrite) => {
    const initial = new Entry(false, 0);
    const entry = defineKeptSource({ name: "entry", shape: { ended: "boolean", extra: "integer" }, initial });
    const { finish, update } = defineActions({
      finish: action(() => undefined, { expect: () => entry.patch((data) => ({ ...data, ended: true })) }),
      update: action(() => undefined, { expect: () => entry.patch((data) => ({ ...data, extra: 7 })) }),
    });
    const recording = recordingWorld();
    const running = mountDeck(onePage(), { at: MONDAY, world: recording.world, log: () => undefined });
    running.read(entry);
    await flush();
    expect(running.read(entry).value).toBe(initial);
    running.perform(finish());
    if (laterWrite) {
      running.perform(update());
      recording.runs[1]?.work();
    }
    recording.runs[0]?.fail("ending failed");
    await flush();
    if (laterWrite) expect(running.read(entry).value).toStrictEqual({ ended: true, extra: 7 });
    else expect(running.read(entry).value).toBe(initial);
  });

  it.each([false, true])("treats null-prototype whole records as plain when a later write is %s", async (laterWrite) => {
    const initial = { ended: false, extra: 0 };
    Object.setPrototypeOf(initial, null);
    const entry = defineKeptSource({ name: "entry", shape: { ended: "boolean", extra: "integer" }, initial });
    const { finish, update } = defineActions({
      finish: action(() => undefined, { expect: () => entry.patch((data) => {
        const written = { ...data, ended: true };
        Object.setPrototypeOf(written, null);
        return written;
      }) }),
      update: action(() => undefined, { expect: () => entry.patch((data) => {
        const written = { ...data, extra: 7 };
        Object.setPrototypeOf(written, null);
        return written;
      }) }),
    });
    const recording = recordingWorld();
    const running = mountDeck(onePage(), { at: MONDAY, world: recording.world, log: () => undefined });
    running.read(entry);
    await flush();
    running.perform(finish());
    if (laterWrite) {
      running.perform(update());
      recording.runs[1]?.work();
    }
    recording.runs[0]?.fail("ending failed");
    await flush();
    expect(running.read(entry).value).toEqual({ ended: false, extra: laterWrite ? 7 : 0 });
  });

  it("takes back an added empty __proto__ own field instead of reading the prototype", async () => {
    const reserved = defineKeptSource({ name: "reserved", shape: { "__proto__?": { "note?": "string" }, extra: "integer" }, initial: { ["__proto__"]: undefined, extra: 0 } });
    const { add } = defineActions({ add: action(() => undefined, { expect: () => reserved.patch((data) => {
      const written = { ...data };
      Object.defineProperty(written, "__proto__", { value: {}, enumerable: true, configurable: true, writable: true });
      return written;
    }) }) });
    const recording = recordingWorld();
    recording.stored.set("reserved", { extra: 0 });
    const running = mountDeck(onePage(), { at: MONDAY, world: recording.world, log: () => undefined });
    running.read(reserved);
    await flush();
    running.perform(add());
    expect(running.read(reserved).value).toStrictEqual({ ["__proto__"]: {}, extra: 0 });
    recording.runs[0]?.fail("addition failed");
    await flush();
    expect(running.read(reserved).value).toStrictEqual({ extra: 0 });
    expect(recording.stored.get("reserved")).toStrictEqual({ extra: 0 });
  });

  it("keeps a later empty __proto__ field when the failed press removed another value", async () => {
    const reserved = defineKeptSource({ name: "reserved", shape: { "__proto__?": { "note?": "string" }, extra: "integer" }, initial: { ["__proto__"]: { note: "before" }, extra: 0 } });
    const { remove, replace } = defineActions({
      remove: action(() => undefined, { expect: () => reserved.patch((data) => {
        const written = { ...data };
        Reflect.deleteProperty(written, "__proto__");
        return written;
      }) }),
      replace: action(() => undefined, { expect: () => reserved.patch((data) => {
        const written = { ...data };
        Object.defineProperty(written, "__proto__", { value: {}, enumerable: true, configurable: true, writable: true });
        return written;
      }) }),
    });
    const recording = recordingWorld();
    const running = mountDeck(onePage(), { at: MONDAY, world: recording.world, log: () => undefined });
    running.read(reserved);
    await flush();
    running.perform(remove());
    running.perform(replace());
    recording.runs[1]?.work();
    await flush();
    expect(running.read(reserved).value).toStrictEqual({ ["__proto__"]: {}, extra: 0 });
    recording.runs[0]?.fail("removal failed");
    await flush();
    expect(running.read(reserved).value).toStrictEqual({ ["__proto__"]: {}, extra: 0 });
    expect(recording.stored.get("reserved")).toStrictEqual({ ["__proto__"]: {}, extra: 0 });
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
