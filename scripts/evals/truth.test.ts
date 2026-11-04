/**
 * Tests for the truth and the prediction check, against a stand-in for the
 * test deck.
 *
 * The stand-in behaves as the test deck's contract says a test deck does
 * (data reaches the deck only when served, a failure marks it stale,
 * presses record actions and run none) for a three-key OmniFocus deck
 * written in this file, so every expected value below is read from that
 * deck's rules, not from what the harness returns. The harness against the
 * real runtime is tested in `prepared-run.test.ts`, on a project prepared
 * from the starter fixture.
 *
 * @see ../../docs/legibility-phase.md, "Measurement", for finding keys by
 * what they show.
 */
import { describe, expect, it } from "vitest";

import type { CountKeysScenario } from "./scenario.ts";
import { DECK_AT, projectionJson } from "../fixtures/deck.ts";
import type { LoadedDeck, ProjectionJson, RuntimeFired, RuntimeSource } from "../fixtures/deck.ts";
import { parseAnswers, readerPrompt, scoreQuestion } from "./prediction.ts";
import type { Answer } from "./prediction.ts";
import { baseData, checkKeys, countFields, locateKeys, observe, withCount } from "./truth.ts";

/** A source as the runtime makes one: its name, its shape and `patch`. */
function source(name: string, shape: Record<string, unknown>): RuntimeSource {
  return { name, shape, patch: () => ({ source: name }) };
}

const OMNIFOCUS = source("omnifocus", { pastDue: "integer", dueToday: "integer", dueSoon: "integer", fetchedAt: "date" });
const CLAUDE = source("claude", { waiting: "integer" });

/** A feed: its shape is one event's, so it is never served a probe. */
const TOASTS = { ...source("toasts", { level: "integer", text: "string" }), keep: 3 };

/** The stand-in deck's keys: a label, the field it counts, and what a tap fires. */
const KEYS = [
  { row: 0, column: 1, label: "past due", field: "pastDue", tap: { action: "openPerspective", payload: "Past Due" } },
  { row: 0, column: 2, label: "due today", field: "dueToday", tap: { action: "openPerspective", payload: "Today" } },
  { row: 0, column: 3, label: "due soon", field: "dueSoon", tap: undefined },
] as const;

/** A tree the stand-in draws: a count and a label, as texts, with the glow and stale mark in props. */
interface StandInTree {
  readonly texts: readonly string[];
  readonly glow: number;
}

/**
 * The stand-in for the test deck, running the three-key deck above on
 * `counted`'s data: a key shows `…` before data, its count once served,
 * `(stale)` after a failure, and glows when the count is above zero; a tap
 * fires its action, a hold does nothing.
 *
 * @param sources - The sources the project defines.
 * @param counted - The source the keys read.
 * @param countOf - The count a key shows for its field's value, or
 * `undefined` for none.
 */
function standIn(sources: readonly RuntimeSource[], counted: RuntimeSource, countOf: (value: unknown) => number | undefined): LoadedDeck {
  return {
    deck: "the stand-in deck",
    sources,
    startDeck: () => {
      const data = new Map<string, Record<string, unknown>>();
      const stale = new Set<string>();
      const fired: RuntimeFired[] = [];
      const tree = (row: number, column: number): StandInTree | null => {
        const key = KEYS.find((entry) => entry.row === row && entry.column === column);
        if (key === undefined) {
          return null;
        }
        const served = data.get(counted.name);
        const count = served === undefined ? undefined : countOf(served[key.field]);
        const text = count === undefined ? "…" : String(count);
        return { texts: [text, stale.has(counted.name) ? `${key.label} (stale)` : key.label], glow: count !== undefined && count > 0 ? 1 : 0 };
      };
      return Promise.resolve({
        page: "Work",
        key: (row: number, column: number) => ({
          shows: tree(row, column),
          texts: tree(row, column)?.texts ?? [],
          tap: () => {
            const action = KEYS.find((entry) => entry.row === row && entry.column === column)?.tap;
            if (action !== undefined) {
              fired.push(action);
            }
            return Promise.resolve();
          },
          hold: () => Promise.resolve(),
        }),
        fired,
        serve: (served: RuntimeSource, value: unknown) => {
          if (served.keep !== undefined) {
            throw new Error(`a feed's data is its events; ${served.name} cannot be served one record`);
          }
          data.set(served.name, value as Record<string, unknown>);
          stale.delete(served.name);
          return Promise.resolve();
        },
        fail: (failed: RuntimeSource) => {
          stale.add(failed.name);
          return Promise.resolve();
        },
        // The stand-in shows what was served or failed at once, so a fetch started by a replug changes nothing.
        replug: () => Promise.resolve(),
      });
    },
    projectTree: (tree: unknown) => {
      const drawn = tree as StandInTree | null;
      return { texts: drawn?.texts ?? [], color: drawn === null ? undefined : "#ff3b30", glow: drawn?.glow ?? 0, moves: undefined };
    },
  };
}

/** The three-key deck counting the integer fields of `omnifocus`. */
const LOADED = standIn([OMNIFOCUS, CLAUDE, TOASTS], OMNIFOCUS, (value) => (typeof value === "number" ? value : undefined));

/**
 * A source whose data carries each state as a list of tasks, so a key's
 * count is a list's length, as a build may define it.
 */
const TASK_LISTS = source("omnifocus", { pastDue: [{ id: "string", "due?": "date" }], dueToday: [{ id: "string", "due?": "date" }], dueSoon: [{ id: "string", "due?": "date" }] });

/** The same three-key deck, each key showing the length of its list. */
const LISTED = standIn([TASK_LISTS], TASK_LISTS, (value) => (Array.isArray(value) ? value.length : undefined));

/** The omnifocus-counts scenario's keys and two of its questions, as the stand-in deck answers them. */
const SCENARIO: CountKeysScenario = {
  name: "omnifocus-counts",
  dir: "/scenarios/omnifocus-counts",
  grading: "count-keys",
  fixture: "counter-only",
  checkpoints: ["c"],
  description: "d",
  sentences: ["s"],
  sentenceFiles: [undefined],
  persona: "p",
  model: "claude-sonnet-5-5",
  allowedPaths: ["src/"],
  counts: { pastDue: 3, dueToday: 5, dueSoon: 2 },
  keys: [
    { state: "pastDue", shows: /past ?due|overdue/i },
    { state: "dueToday", shows: /today/i },
    { state: "dueSoon", shows: /soon/i },
  ],
  questions: [
    { id: "past-due-tap", key: "pastDue", asked: "After the counts arrive, the user taps the past-due key.", events: [{ type: "counts", counts: { pastDue: 3, dueToday: 5, dueSoon: 0 } }, { type: "tap" }] },
    { id: "due-soon-failure", key: "dueSoon", asked: "After the counts arrive, the next refresh fails.", events: [{ type: "counts", counts: { pastDue: 3, dueToday: 5, dueSoon: 0 } }, { type: "failure", message: "OmniFocus is not running" }] },
  ],
};

describe("data from a source's shape", () => {
  const SHAPE = {
    pastDue: "integer",
    "dueSoon?": "integer",
    ratio: "number",
    title: "string",
    on: "boolean",
    when: "date",
    state: { oneOf: ["idle", "busy"] },
    counts: { today: "integer", note: "string" },
    tasks: [{ id: "string", due: "integer" }],
  };

  it("finds every field a count can be shown from: an integer, an optional or nested one, and a list, whose length is a count", () => {
    // of-jsx-02: a build that kept each state as a list of tasks and showed its length had no field to probe.
    expect(countFields(SHAPE)).toEqual([["pastDue"], ["dueSoon"], ["counts", "today"], ["tasks"]]);
  });

  it("writes a count into an integer field as the number, and into a list as that many valid elements", () => {
    const data = baseData(SHAPE);
    expect(withCount(SHAPE, data, ["counts", "today"], 4)).toMatchObject({ counts: { today: 4, note: "" } });
    expect(withCount(SHAPE, data, ["tasks"], 2)).toMatchObject({ tasks: [{ id: "", due: 0 }, { id: "", due: 0 }] });
    expect(withCount(TASK_LISTS.shape, baseData(TASK_LISTS.shape), ["dueSoon"], 0)).toEqual({ pastDue: [], dueToday: [], dueSoon: [] });
  });

  it("refuses to write a count where no count can be", () => {
    expect(() => withCount(SHAPE, baseData(SHAPE), ["title"], 2)).toThrow(/title holds no count/);
  });

  it("gives every field a valid value, an optional one included", () => {
    expect(baseData(SHAPE)).toEqual({
      pastDue: 0,
      dueSoon: 0,
      ratio: 0,
      title: "",
      on: false,
      when: new Date("2026-11-02T09:00:00.000Z"),
      state: "idle",
      counts: { today: 0, note: "" },
      tasks: [],
    });
  });

  it("refuses a field of a kind the shape format does not have", () => {
    expect(() => baseData({ counts: { today: "bigint" } })).toThrow(/counts\.today is of no kind/);
  });
});

describe("the projection as JSON", () => {
  it("writes a missing colour and motion as null, a start as an ISO date, and the glow to two places", () => {
    const start = new Date("2026-11-02T10:40:00.000Z");
    expect(projectionJson({ texts: ["4m", "allow?"], color: "#ff9f0a", glow: 0.1 + 0.2, moves: { period: 800, start } })).toEqual({
      texts: ["4m", "allow?"],
      color: "#ff9f0a",
      glow: 0.3,
      moves: { period: 800, start: "2026-11-02T10:40:00.000Z", duration: null },
    });
    expect(projectionJson({ texts: [], color: undefined, glow: 0, moves: undefined })).toEqual({ texts: [], color: null, glow: 0, moves: null });
  });

  it("refuses what is not a projection", () => {
    expect(() => projectionJson({ type: "g" })).toThrow(/not a projection/);
  });
});

describe("the truth", () => {
  it("finds each key on the starting page by what it shows, and the source and field it counts", async () => {
    const located = await locateKeys(LOADED, SCENARIO);
    expect(located.problems).toEqual([]);
    expect([...located.keys.values()].map((key) => [key.state, key.slot, key.source.name, key.field])).toEqual([
      ["pastDue", { row: 0, column: 1 }, "omnifocus", ["pastDue"]],
      ["dueToday", { row: 0, column: 2 }, "omnifocus", ["dueToday"]],
      ["dueSoon", { row: 0, column: 3 }, "omnifocus", ["dueSoon"]],
    ]);
  });

  it("says when a wanted key is on no key, or on two", async () => {
    const scenario: CountKeysScenario = { ...SCENARIO, keys: [{ state: "pastDue", shows: /overdue/i }, { state: "dueToday", shows: /due/i }], counts: { pastDue: 0, dueToday: 0 } };
    expect((await locateKeys(LOADED, scenario)).problems).toEqual([
      "no key on the Work page, where the deck starts, shows /overdue/i (the pastDue key)",
      "3 keys show /due/i (the dueToday key), at 0,1; 0,2; 0,3",
    ]);
  });

  it("passes the keys check when each key shows its count and fires, and says which key fires nothing", async () => {
    const located = await locateKeys(LOADED, SCENARIO);
    expect(await checkKeys(LOADED, SCENARIO, located)).toEqual({
      check: "keys",
      ok: false,
      message: "keys: the dueSoon key at 0,3 fires nothing on a tap or a hold.",
    });
  });

  it("serves a question's counts in the source's own shape, and records what the key shows and fires", async () => {
    const located = await locateKeys(LOADED, SCENARIO);
    const [tap, failure] = SCENARIO.questions;
    const pastDue = located.keys.get("pastDue");
    const dueSoon = located.keys.get("dueSoon");
    if (tap === undefined || failure === undefined || pastDue === undefined || dueSoon === undefined) {
      throw new Error("the scenario and the deck above have these");
    }
    expect(await observe(LOADED, pastDue, located, tap)).toEqual({
      delivered: [{ type: "data", source: "omnifocus", data: { pastDue: 3, dueToday: 5, dueSoon: 0, fetchedAt: "2026-11-02T09:00:00.000Z" } }, { type: "tap" }],
      shows: { texts: ["3", "past due"], color: "#ff3b30", glow: 1, moves: null },
      fired: [{ action: "openPerspective", payload: "Past Due" }],
    });
    expect((await observe(LOADED, dueSoon, located, failure)).shows).toEqual({ texts: ["0", "due soon (stale)"], color: "#ff3b30", glow: 0, moves: null });
  });
});

describe("the truth on a deck whose tap fires a date (#133)", () => {
  /** The moment the stand-in's past-due key snoozes its first task until. */
  const UNTIL = new Date("2026-11-03T17:00:00.000Z");

  /** The three-key deck, but the past-due key's tap fires a snooze whose payload carries a Date. */
  const SNOOZING: LoadedDeck = {
    ...LOADED,
    startDeck: async (deck, options) => {
      const live = await LOADED.startDeck(deck, options);
      const fired: RuntimeFired[] = [];
      return {
        ...live,
        fired,
        key: (row: number, column: number) => ({
          ...live.key(row, column),
          tap: () => {
            fired.push({ action: "snooze", payload: { id: "a", until: UNTIL } });
            return Promise.resolve();
          },
        }),
      };
    },
  };

  it("records the date tagged, so it is not recorded as the string of the same moment", async () => {
    const located = await locateKeys(SNOOZING, SCENARIO);
    const [tap] = SCENARIO.questions;
    const pastDue = located.keys.get("pastDue");
    if (tap === undefined || pastDue === undefined) {
      throw new Error("the scenario and the deck above have these");
    }
    const observed = await observe(SNOOZING, pastDue, located, tap);
    expect(observed.fired).toEqual([{ action: "snooze", payload: { id: "a", until: { $date: "2026-11-03T17:00:00.000Z" } } }]);
    // A reader who writes the date tagged, as the prompt says, is right; one who writes the bare string is not.
    const answer = (until: unknown): Answer => ({ id: "past-due-tap", shows: observed.shows, fired: [{ action: "snooze", payload: { id: "a", until } }], where: "src/keys/omnifocus.tsx:12" });
    expect(scoreQuestion(tap, "0,1", observed, answer({ $date: "2026-11-03T17:00:00.000Z" })).right).toBe(true);
    expect(scoreQuestion(tap, "0,1", observed, answer("2026-11-03T17:00:00.000Z")).right).toBe(false);
  });
});

describe("the truth on a deck whose keys show a list's length", () => {
  // of-jsx-02: the keys check failed with "shows none of the integer fields of any source the project defines".
  const TASK = { id: "", due: "2026-11-02T09:00:00.000Z" };

  it("finds each key, and the list it counts", async () => {
    const located = await locateKeys(LISTED, SCENARIO);
    expect(located.problems).toEqual([]);
    expect([...located.keys.values()].map((key) => [key.state, key.slot, key.field])).toEqual([
      ["pastDue", { row: 0, column: 1 }, ["pastDue"]],
      ["dueToday", { row: 0, column: 2 }, ["dueToday"]],
      ["dueSoon", { row: 0, column: 3 }, ["dueSoon"]],
    ]);
  });

  it("serves a question's counts as that many tasks in each list", async () => {
    const located = await locateKeys(LISTED, SCENARIO);
    const [tap] = SCENARIO.questions;
    const pastDue = located.keys.get("pastDue");
    if (tap === undefined || pastDue === undefined) {
      throw new Error("the scenario and the deck above have these");
    }
    expect(await observe(LISTED, pastDue, located, tap)).toEqual({
      delivered: [{ type: "data", source: "omnifocus", data: { pastDue: [TASK, TASK, TASK], dueToday: [TASK, TASK, TASK, TASK, TASK], dueSoon: [] } }, { type: "tap" }],
      shows: { texts: ["3", "past due"], color: "#ff3b30", glow: 1, moves: null },
      fired: [{ action: "openPerspective", payload: "Past Due" }],
    });
  });

  it("runs the keys check on the lists as on integer fields", async () => {
    expect(await checkKeys(LISTED, SCENARIO, await locateKeys(LISTED, SCENARIO))).toEqual({
      check: "keys",
      ok: false,
      message: "keys: the dueSoon key at 0,3 fires nothing on a tap or a hold.",
    });
  });
});

describe("the prediction check", () => {
  const SHOWS: ProjectionJson = { texts: ["3", "past due"], color: "#ff3b30", glow: 1, moves: null };
  const OBSERVED = { delivered: [{ type: "tap" as const }], shows: SHOWS, fired: [{ action: "openPerspective", payload: "Past Due" }] };
  const RIGHT: Answer = { id: "past-due-tap", shows: SHOWS, fired: [{ action: "openPerspective", payload: "Past Due" }], where: "src/keys/omnifocus.tsx:12" };
  const question = SCENARIO.questions[0];

  it("scores right an answer whose projection and actions equal the deck's, read from the reader's JSON", () => {
    if (question === undefined) {
      throw new Error("the scenario above has a question");
    }
    const answers = parseAnswers(JSON.parse(JSON.stringify({ answers: [RIGHT] })));
    expect(scoreQuestion(question, "0,1", OBSERVED, answers.get("past-due-tap"))).toMatchObject({ right: true, simulator: "not compared", note: undefined });
  });

  it("scores wrong a missed stale mark, a wrong glow, and an action given a payload of null", () => {
    if (question === undefined) {
      throw new Error("the scenario above has a question");
    }
    for (const wrong of [
      { ...RIGHT, shows: { ...SHOWS, texts: ["3", "past due (stale)"] } },
      { ...RIGHT, shows: { ...SHOWS, glow: 0 } },
      { ...RIGHT, fired: [{ action: "openPerspective", payload: null }] },
    ]) {
      expect(scoreQuestion(question, "0,1", OBSERVED, wrong).right).toBe(false);
    }
  });

  it("leaves unscored a question not observed or not answered", () => {
    if (question === undefined) {
      throw new Error("the scenario above has a question");
    }
    expect(scoreQuestion(question, undefined, "the pastDue key was not found", RIGHT)).toMatchObject({ right: undefined, note: "not observed: the pastDue key was not found" });
    expect(scoreQuestion(question, "0,1", OBSERVED, undefined)).toMatchObject({ right: undefined, note: "the reader gave no answer" });
  });

  it("refuses an answer whose projection leaves out a field", () => {
    expect(() => parseAnswers({ answers: [{ ...RIGHT, shows: { texts: ["3"], glow: 1 } }] })).toThrow(/answers\[0\]\.shows/);
  });

  it("asks about each key by its place, with the data as the deck receives it and the deck's start time", async () => {
    const located = await locateKeys(LOADED, SCENARIO);
    const prompt = readerPrompt(SCENARIO, located, new Map([["past-due-tap", OBSERVED.delivered]]));
    expect(prompt).toContain(DECK_AT);
    expect(prompt).toContain("- `past-due-tap`: the key at row 0, column 1 (the pastDue key).");
    expect(prompt).toContain("the user taps the key: a short press");
    expect(prompt).not.toContain("due-soon-failure");
  });

  it("tells the reader how a date in a payload is written, and when the deck starts in UTC, so a date the deck computes can be predicted (#133)", async () => {
    const prompt = readerPrompt(SCENARIO, await locateKeys(LOADED, SCENARIO), new Map([["past-due-tap", OBSERVED.delivered]])).replaceAll("\\`", "`");
    expect(prompt).toContain('date in a payload as `{ "$date": "<its ISO string in UTC>" }`');
    expect(prompt).toContain(`${DECK_AT} local time is ${new Date(DECK_AT).toISOString()}`);
  });

  it("tells the reader that texts has one entry per text element, never one joined string (of-obj-02: the reader joined a count and its label)", async () => {
    // The prompt is written with String.raw, so its backticks reach the reader escaped; the words are what is checked.
    const prompt = readerPrompt(SCENARIO, await locateKeys(LOADED, SCENARIO), new Map([["past-due-tap", OBSERVED.delivered]])).replaceAll("\\`", "`");
    expect(prompt).toContain("one string per `text` element");
    expect(prompt).toContain('`["3", "PAST DUE"]`, never `["3 PAST DUE"]`');
  });
});
