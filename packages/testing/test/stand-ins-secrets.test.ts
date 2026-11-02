/**
 * A test hands a source its secret and never reads the user's store unless
 * it names a store in `real`. The layout here has one source that declares a
 * secret, written for these tests and never a real app: its fetch records
 * the value it was handed and serves a count. On the headless deck and on
 * the simulator, a real source is handed the value the test supplies, or a
 * stand-in value when the test supplies none, and the store the test writes
 * here is read only when the test names it. With the secret missing, the
 * key never shows a count it did not receive, a key that had data is marked
 * stale, and the logged failure names the secret. The sentinel value appears
 * in no log line, error or render description.
 */
import { inspect } from "node:util";
import { STREAM_DECK_PLUS_XL, createSource, defineDataButton, defineLayout, defineSource } from "@liquideck/core";
import type { SecretStore, SourceLogEntry } from "@liquideck/core";
import { createSimulator } from "@liquideck/simulator";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { createHeadlessDeck, createStandIns } from "../src/index.js";

/** The value a test stores; no real secret looks like it. */
const SENTINEL = "sentinel-91ad-not-a-real-key";

/** The values the layout's source was handed, oldest first. */
const handed: string[] = [];

/** A client that needs the macts key; its fetch records what it was handed. */
const tasks = defineSource({
  name: "tasks",
  shape: { pastDue: "integer" },
  secrets: ["mactsApiKey"],
  fetch: ({ secrets }) => {
    handed.push(secrets.mactsApiKey);
    return Promise.resolve({ pastDue: 3 });
  },
});

/** The past-due count, `…` before any, and `3?` once it is stale. */
const pastDue = defineDataButton({
  accepts: { pastDue: "integer" },
  render: (data, { stale }) => ({ type: "text", text: data === undefined ? "…" : `${String(data.pastDue)}${stale ? "?" : ""}` }),
});

const PAST_DUE = { row: 0, column: 0 };

const layout = defineLayout({ device: STREAM_DECK_PLUS_XL, keys: [{ slot: PAST_DUE, button: pastDue, source: tasks }] });

/** A store written for the test, holding the values given, which records every name it is asked for. */
function recordingStore(values: Record<string, string>): SecretStore & { readonly reads: string[] } {
  const reads: string[] = [];
  return {
    reads,
    read: (name) => {
      reads.push(name);
      return Promise.resolve(values[name]);
    },
    howToStore: (name) => `Run: liquideck-secrets set ${name}`,
  };
}

/** The layout on the simulator with the given sources, once its first refresh has delivered and been drawn. */
async function simulated(supplied: Pick<Parameters<typeof createSimulator>[0], "sources" | "actions">) {
  const clock = { now: 0 };
  const simulator = createSimulator({ layout, now: () => clock.now, ...supplied });
  simulator.tick();
  await simulator.settled();
  clock.now = 10;
  simulator.tick();
  return simulator;
}

/** A log sink that keeps every entry. */
function recordingLog(): { readonly entries: SourceLogEntry[]; readonly log: (entry: SourceLogEntry) => void } {
  const entries: SourceLogEntry[] = [];
  return { entries, log: (entry) => entries.push(entry) };
}

beforeEach(() => {
  // A real source logs each delivery to the console; these tests read the log they hand in instead.
  vi.spyOn(console, "debug").mockImplementation(() => undefined);
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe("a real source that declares a secret, on the headless deck", () => {
  it("is handed the value the test supplies, and the key shows the fetched data", async () => {
    handed.length = 0;
    const deck = createHeadlessDeck(layout, { real: [tasks], secrets: { mactsApiKey: SENTINEL } });
    await deck.advance(tasks.cadenceMs);

    expect(handed).toEqual([SENTINEL]);
    expect(deck.key(pastDue).renders.at(-1)).toEqual({ type: "text", text: "3" });
    expect(JSON.stringify(deck.key(pastDue).renders)).not.toContain(SENTINEL);
  });

  it("is handed a stand-in value when the test supplies none, and never reads a store it was not given", async () => {
    handed.length = 0;
    const store = recordingStore({ mactsApiKey: SENTINEL });
    const deck = createHeadlessDeck(layout, { real: [tasks] });
    await deck.advance(tasks.cadenceMs);

    expect(handed).toEqual(["stand-in mactsApiKey"]);
    expect(store.reads).toEqual([]);
    expect(deck.key(pastDue).renders.at(-1)).toEqual({ type: "text", text: "3" });
  });

  it("reads the store the test names in `real`, for the secrets it does not supply", async () => {
    handed.length = 0;
    const store = recordingStore({ mactsApiKey: SENTINEL });
    const deck = createHeadlessDeck(layout, { real: [tasks, store] });
    await deck.advance(tasks.cadenceMs);

    expect(store.reads).toEqual(["mactsApiKey"]);
    expect(handed).toEqual([SENTINEL]);
  });

  it("prefers a supplied value to the named store", async () => {
    handed.length = 0;
    const store = recordingStore({ mactsApiKey: SENTINEL });
    const deck = createHeadlessDeck(layout, { real: [tasks, store], secrets: { mactsApiKey: "supplied" } });
    await deck.advance(tasks.cadenceMs);

    expect(store.reads).toEqual([]);
    expect(handed).toEqual(["supplied"]);
  });

  it("mounts a mock that reads no secret when the source is not real", async () => {
    handed.length = 0;
    const store = recordingStore({ mactsApiKey: SENTINEL });
    const deck = createHeadlessDeck(layout, { secrets: { mactsApiKey: SENTINEL } });
    await deck.advance(tasks.cadenceMs);

    expect(handed).toEqual([]);
    expect(store.reads).toEqual([]);
    expect(deck.key(pastDue).renders.at(-1)).not.toEqual({ type: "text", text: "…" });
  });

  it("refuses a secret no source declares, and two stores", () => {
    expect(() => createHeadlessDeck(layout, { secrets: { weatherKey: "x" } })).toThrow(
      new RangeError('A secret named "weatherKey" was supplied, but no source the layout names declares it.'),
    );
    expect(() => createHeadlessDeck(layout, { real: [recordingStore({}), recordingStore({})] })).toThrow(/2 secret stores were asked for as real/);
  });
});

describe("a real source that declares a secret, on the simulator", () => {
  it("is handed the value the test supplies, and the key shows the fetched data", async () => {
    handed.length = 0;
    const simulator = await simulated(createStandIns(layout, { real: [tasks], secrets: { mactsApiKey: SENTINEL } }));

    expect(handed).toEqual([SENTINEL]);
    expect(simulator.displayed(PAST_DUE)).toEqual({ type: "text", text: "3" });
  });

  it("never reads the store the test wrote unless the test names it", async () => {
    handed.length = 0;
    const store = recordingStore({ mactsApiKey: SENTINEL });
    for (const real of [[tasks], [tasks, store]] as const) {
      await simulated(createStandIns(layout, { real }));
    }

    expect(store.reads).toEqual(["mactsApiKey"]);
    expect(handed).toEqual(["stand-in mactsApiKey", SENTINEL]);
  });
});

describe("a source whose secret is missing", () => {
  it("leaves the key without a count, logs a failure naming the secret, and marks data it had stale", async () => {
    handed.length = 0;
    const values: Record<string, string> = {};
    const { entries, log } = recordingLog();
    const source = createSource(tasks, { secrets: recordingStore(values), log });
    const deck = createHeadlessDeck(layout, { sources: [source] });

    await deck.advance(tasks.cadenceMs);
    expect(handed).toEqual([]);
    expect(deck.key(pastDue).renders.at(-1)).toEqual({ type: "text", text: "…" });
    expect(entries.at(-1)?.event).toEqual({
      type: "failure",
      message: 'tasks needs the secret "mactsApiKey", which is not stored. Run: liquideck-secrets set mactsApiKey',
    });

    values["mactsApiKey"] = SENTINEL;
    await deck.advance(tasks.cadenceMs);
    expect(deck.key(pastDue).renders.at(-1)).toEqual({ type: "text", text: "3" });

    delete values["mactsApiKey"];
    await deck.advance(tasks.cadenceMs);
    expect(deck.key(pastDue).renders.at(-1)).toEqual({ type: "text", text: "3?" });
  });

  it("shows the same on the simulator", async () => {
    const { entries, log } = recordingLog();
    const source = createSource(tasks, { secrets: recordingStore({}), log });
    const simulator = await simulated({ sources: [source] });

    expect(simulator.displayed(PAST_DUE)).toEqual({ type: "text", text: "…" });
    expect(entries.at(-1)?.event.type).toBe("failure");
  });
});

describe("the sentinel", () => {
  /** A client handed the sentinel whose fetch throws it back in every way it could. */
  const leaky = defineSource({
    name: "tasks",
    shape: { pastDue: "integer" },
    secrets: ["mactsApiKey"],
    fetch: ({ secrets }) => {
      const error = new Error(`rejected key ${secrets.mactsApiKey}`, { cause: { key: secrets.mactsApiKey } });
      Object.assign(error, { headers: { authorization: `Bearer ${secrets.mactsApiKey}` } });
      return Promise.reject(error);
    },
  });

  it("appears in no log line, failure or render description, on any path", async () => {
    const { entries, log } = recordingLog();
    const said: unknown[] = [];
    const paths = [
      createSource(leaky, { secrets: recordingStore({ mactsApiKey: SENTINEL }), log }),
      createSource(tasks, { secrets: recordingStore({ mactsApiKey: SENTINEL }), log }),
      createSource(tasks, { secrets: recordingStore({}), log }),
    ];
    for (const source of paths) {
      const deck = createHeadlessDeck(layout, { sources: [source] });
      await deck.advance(tasks.cadenceMs);
      said.push(deck.key(pastDue).renders);
    }

    const everything = [...entries.map((entry) => inspect(entry, { depth: null, showHidden: true })), JSON.stringify(said)].join("\n");
    expect(entries.map((entry) => entry.event.type)).toEqual(["failure", "data", "failure"]);
    expect(everything).not.toContain(SENTINEL);
  });
});
