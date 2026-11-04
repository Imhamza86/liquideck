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

import { observeQuestions } from "./judge.ts";
import type { CountKeysScenario, Question } from "./scenario.ts";
import { DECK_AT, projectionJson } from "../fixtures/deck.ts";
import type { LoadedDeck, ProjectionJson, RuntimeFired, RuntimeSource } from "../fixtures/deck.ts";
import { parseAnswers, readerPrompt, scoreQuestion } from "./prediction.ts";
import type { Answer } from "./prediction.ts";
import { baseData, checkKeys, countFields, locateKeys, observe, withCount } from "./truth.ts";
import type { Observation } from "./truth.ts";

/** A source as the runtime makes one: its name, its shape and `patch`. */
function source(name: string, shape: Record<string, unknown>): RuntimeSource {
  return { name, shape, patch: () => ({ source: name }) };
}

const OMNIFOCUS = source("omnifocus", { pastDue: "integer", dueToday: "integer", dueSoon: "integer", fetchedAt: "date" });
const CLAUDE = source("claude", { waiting: "integer" });

/** A feed: its shape is one event's, so it is never served a probe. */
const TOASTS = { ...source("toasts", { level: "integer", text: "string" }), keep: 3 };

/** A key of the stand-in deck: where it is, its label, the field it counts, and what a tap fires. */
interface StandInKey {
  readonly row: number;
  readonly column: number;
  readonly label: string;
  readonly field: string;
  readonly tap: RuntimeFired | undefined;
}

/** The stand-in deck's keys: a label, the field it counts, and what a tap fires. */
const KEYS: readonly StandInKey[] = [
  { row: 0, column: 1, label: "past due", field: "pastDue", tap: { action: "openPerspective", payload: "Past Due" } },
  { row: 0, column: 2, label: "due today", field: "dueToday", tap: { action: "openPerspective", payload: "Today" } },
  { row: 0, column: 3, label: "due soon", field: "dueSoon", tap: undefined },
];

/** The same keys, every one of which opens a perspective on a tap. */
const OPENING: readonly StandInKey[] = KEYS.map((key) => ({ ...key, tap: key.tap ?? { action: "openPerspective", payload: "Due Soon" } }));

/** A tree the stand-in draws: a count and a label, as texts, with the glow and stale mark in props. */
interface StandInTree {
  readonly texts: readonly string[];
  readonly glow: number;
}

/**
 * How a stand-in key's count is worked out: from the data served to the
 * source the keys read, the key's field, and the deck's clock; `undefined`
 * shows no count.
 */
type CountOf = (served: Readonly<Record<string, unknown>>, field: string, now: Date) => number | undefined;

/**
 * The stand-in for the test deck, running the three-key deck above on
 * `counted`'s data: a key shows `…` before data, its count once served,
 * `(stale)` after a failure, and glows when the count is above zero; a tap
 * fires its action, a hold does nothing. Its clock is the `at` it is
 * started with, a local time, as the test deck reads it.
 *
 * @param sources - The sources the project defines.
 * @param counted - The source the keys read.
 * @param countOf - The count a key shows.
 * @param keys - The deck's keys.
 */
function standIn(sources: readonly RuntimeSource[], counted: RuntimeSource, countOf: CountOf, keys: readonly StandInKey[] = KEYS): LoadedDeck {
  return {
    deck: "the stand-in deck",
    sources,
    startDeck: (_deck, options) => {
      const now = new Date(options.at);
      const data = new Map<string, Record<string, unknown>>();
      const stale = new Set<string>();
      const fired: RuntimeFired[] = [];
      const tree = (row: number, column: number): StandInTree | null => {
        const key = keys.find((entry) => entry.row === row && entry.column === column);
        if (key === undefined) {
          return null;
        }
        const served = data.get(counted.name);
        const count = served === undefined ? undefined : countOf(served, key.field, now);
        const text = count === undefined ? "…" : String(count);
        return { texts: [text, stale.has(counted.name) ? `${key.label} (stale)` : key.label], glow: count !== undefined && count > 0 ? 1 : 0 };
      };
      return Promise.resolve({
        page: "Work",
        key: (row: number, column: number) => ({
          shows: tree(row, column),
          texts: tree(row, column)?.texts ?? [],
          tap: () => {
            const action = keys.find((entry) => entry.row === row && entry.column === column)?.tap;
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
const LOADED = standIn([OMNIFOCUS, CLAUDE, TOASTS], OMNIFOCUS, (served, field) => (typeof served[field] === "number" ? served[field] : undefined));

/**
 * A source whose data carries each state as a list of tasks, so a key's
 * count is a list's length, as a build may define it.
 */
const TASK_LISTS = source("omnifocus", { pastDue: [{ id: "string", "due?": "date" }], dueToday: [{ id: "string", "due?": "date" }], dueSoon: [{ id: "string", "due?": "date" }] });

/** The same three-key deck, each key showing the length of its list. */
const LISTED = standIn([TASK_LISTS], TASK_LISTS, (served, field) => (Array.isArray(served[field]) ? served[field].length : undefined));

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
    { state: "pastDue", shows: /past ?due|overdue/i, due: "past" },
    { state: "dueToday", shows: /today/i, due: "today" },
    { state: "dueSoon", shows: /soon/i, due: "soon" },
  ],
  questions: [
    { id: "past-due-tap", key: "pastDue", asked: "After the counts arrive, the user taps the past-due key.", events: [{ type: "counts", counts: { pastDue: 3, dueToday: 5, dueSoon: 0 } }, { type: "tap" }] },
    { id: "due-soon-failure", key: "dueSoon", asked: "After the counts arrive, the next refresh fails.", events: [{ type: "counts", counts: { pastDue: 3, dueToday: 5, dueSoon: 0 } }, { type: "failure", message: "OmniFocus is not running" }] },
  ],
};

/*
 * The moments a dated item is served due at, worked out by hand from the
 * rule `DUE_MOMENTS` states and the clock every runner starts a deck at,
 * DECK_AT, 10:40 on Monday 2 November 2026, local time: past is noon the
 * day before; today is halfway from 10:40 to midnight, 17:20; soon is tried
 * nearest first, from tomorrow halfway to 10:40, 05:20, then noon tomorrow
 * and noon each day after.
 */
const YESTERDAY_NOON = new Date(2026, 10, 1, 12, 0);
const LATER_TODAY = new Date(2026, 10, 2, 17, 20);
const EARLY_TOMORROW = new Date(2026, 10, 3, 5, 20);
const NOON_IN_TWO_DAYS = new Date(2026, 10, 4, 12, 0);

/** The local midnight starting the day `days` after `now`'s. */
function midnight(now: Date, days: number): Date {
  const day = new Date(now);
  day.setDate(day.getDate() + days);
  day.setHours(0, 0, 0, 0);
  return day;
}

/** A due-soon window, as a deck chooses one: from when to when, given the clock. */
type Window = (now: Date) => { readonly from: Date; readonly to: Date };

/** Soon is the two days after today, as jsx-03 had it. */
const TWO_DAYS: Window = (now) => ({ from: midnight(now, 1), to: midnight(now, 3) });

/**
 * How a stand-in key counts dated tasks, as a deck that buckets them by date
 * does (jsx-03): past due is due before now; due today is due from now to
 * midnight; due soon is due inside the deck's window. A task with no date is
 * never counted. `fields` maps a key's field to the bucket it counts, so a
 * wrong deck can count the wrong bucket.
 */
function countsDated(window: Window, fields: Readonly<Record<string, "past" | "today" | "soon" | "today-or-soon">> = { pastDue: "past", dueToday: "today", dueSoon: "soon" }): CountOf {
  return (served, field, now) => {
    const tasks = served["tasks"];
    const bucket = fields[field];
    if (!Array.isArray(tasks) || bucket === undefined) {
      return undefined;
    }
    const soon = window(now);
    const inBucket = (due: Date): boolean => {
      const today = due >= now && due < midnight(now, 1);
      const isSoon = due >= soon.from && due < soon.to;
      return bucket === "past" ? due < now : bucket === "today" ? today : bucket === "soon" ? isSoon : today || isSoon;
    };
    return (tasks as { due?: unknown }[]).filter((task) => task.due instanceof Date && inBucket(task.due)).length;
  };
}

/** jsx-03's source: every open task, with its due date when it has one, and no count. */
const TASKS = source("omnifocus", { tasks: [{ id: "string", title: "string", "due?": "date" }] });

/** jsx-03's deck: each key works its count out from the tasks and the clock. */
const BUCKETED = standIn([TASKS], TASKS, countsDated(TWO_DAYS), OPENING);

/** jsx-01's source: the three counts, declared "number". */
const NUMBERS = source("omnifocus", { pastDue: "number", dueToday: "number", dueSoon: "number" });

/** jsx-01's deck: each key shows its number. */
const NUMBERED = standIn([NUMBERS], NUMBERS, (served, field) => (typeof served[field] === "number" ? served[field] : undefined), OPENING);

/** The scenario's counts, 3 past due, 5 due today and none due soon, as a question delivers them. */
const NONE_SOON = { type: "counts" as const, counts: { pastDue: 3, dueToday: 5, dueSoon: 0 } };

/** A question about one key after the counts arrive, the scenario's past-due-counts and due-soon-zero. */
function afterCounts(key: string): Question {
  return { id: `${key}-counts`, key, asked: `OmniFocus reports 3 past due, 5 due today and none due soon. What does the ${key} key show?`, events: [NONE_SOON] };
}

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

  it("finds every field a count can be shown from: an integer, an optional or nested one, a number, and a list, whose length is a count", () => {
    // of-jsx-02: a build that kept each state as a list of tasks and showed its length had no field to probe.
    // jsx-01 (D1): a build that declared its counts "number" had no field the runner would probe.
    expect(countFields(SHAPE)).toEqual([
      { path: ["pastDue"], by: "value" },
      { path: ["dueSoon"], by: "value" },
      { path: ["ratio"], by: "value" },
      { path: ["counts", "today"], by: "value" },
      { path: ["tasks"], by: "length" },
    ]);
  });

  it("tells a list whose items carry one date, which a key may count by, from one whose items carry none or two", () => {
    // jsx-03 (D1): a build that served every task with its due date and counted in the key.
    expect(
      countFields({
        tasks: [{ id: "string", "due?": "date" }],
        nested: [{ id: "string", when: { due: "date", note: "string" } }],
        undated: [{ id: "string" }],
        twice: [{ due: "date", "defer?": "date" }],
      }),
    ).toEqual([
      { path: ["tasks"], by: "dated", date: ["due"] },
      { path: ["nested"], by: "dated", date: ["when", "due"] },
      { path: ["undated"], by: "length" },
      { path: ["twice"], by: "unreadable", why: "its items carry 2 dates (due, defer), so the runner cannot tell which one says when an item is due" },
    ]);
  });

  it("writes a count into a number field as the number, and into a dated list as that many items due at the moment asked", () => {
    const shape = { ratio: "number", tasks: [{ id: "string", "due?": "date" }] };
    const due = new Date("2026-11-01T12:00:00.000Z");
    expect(withCount(shape, baseData(shape), ["ratio"], 3)).toEqual({ ratio: 3, tasks: [] });
    expect(withCount(shape, baseData(shape), ["tasks"], 2, due)).toEqual({ ratio: 0, tasks: [{ id: "", due }, { id: "", due }] });
  });

  it("writes a count into an integer field as the number, and into a list as that many valid elements", () => {
    const data = baseData(SHAPE);
    expect(withCount(SHAPE, data, ["counts", "today"], 4)).toMatchObject({ counts: { today: 4, note: "" } });
    expect(withCount(SHAPE, data, ["tasks"], 2)).toMatchObject({ tasks: [{ id: "", due: 0 }, { id: "", due: 0 }] });
    expect(withCount(TASK_LISTS.shape, baseData(TASK_LISTS.shape), ["dueSoon"], 0)).toEqual({ pastDue: [], dueToday: [], dueSoon: [] });
  });

  it("refuses to write a count where no count can be", () => {
    expect(() => withCount(SHAPE, baseData(SHAPE), ["title"], 2)).toThrow(/title holds no count: it is neither a number nor a list/);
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
    const scenario: CountKeysScenario = { ...SCENARIO, keys: [{ state: "pastDue", shows: /overdue/i, due: "past" }, { state: "dueToday", shows: /due/i, due: "today" }], counts: { pastDue: 0, dueToday: 0 } };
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
  // Each list's items carry a due date, so each state's tasks are served due when that state says (DueSpan).
  const PAST_DUE_TASK = { id: "", due: YESTERDAY_NOON.toISOString() };
  const DUE_TODAY_TASK = { id: "", due: LATER_TODAY.toISOString() };

  it("finds each key, and the list it counts", async () => {
    const located = await locateKeys(LISTED, SCENARIO);
    expect(located.problems).toEqual([]);
    expect([...located.keys.values()].map((key) => [key.state, key.slot, key.field])).toEqual([
      ["pastDue", { row: 0, column: 1 }, ["pastDue"]],
      ["dueToday", { row: 0, column: 2 }, ["dueToday"]],
      ["dueSoon", { row: 0, column: 3 }, ["dueSoon"]],
    ]);
  });

  it("serves a question's counts as that many tasks in each list, each due when its state says", async () => {
    const located = await locateKeys(LISTED, SCENARIO);
    const [tap] = SCENARIO.questions;
    const pastDue = located.keys.get("pastDue");
    if (tap === undefined || pastDue === undefined) {
      throw new Error("the scenario and the deck above have these");
    }
    expect(await observe(LISTED, pastDue, located, tap)).toEqual({
      delivered: [
        {
          type: "data",
          source: "omnifocus",
          data: { pastDue: [PAST_DUE_TASK, PAST_DUE_TASK, PAST_DUE_TASK], dueToday: [DUE_TODAY_TASK, DUE_TODAY_TASK, DUE_TODAY_TASK, DUE_TODAY_TASK, DUE_TODAY_TASK], dueSoon: [] },
        },
        { type: "tap" },
      ],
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

describe("the truth on a deck that declares its counts as numbers (jsx-01, D1)", () => {
  // jsx-01: the keys check failed with "shows none of the count fields (an integer, or a list's length)", and no question was asked.
  it("finds each key by the number field it shows", async () => {
    const located = await locateKeys(NUMBERED, SCENARIO);
    expect(located.problems).toEqual([]);
    expect([...located.keys.values()].map((key) => [key.state, key.field, key.count])).toEqual([
      ["pastDue", ["pastDue"], { by: "value" }],
      ["dueToday", ["dueToday"], { by: "value" }],
      ["dueSoon", ["dueSoon"], { by: "value" }],
    ]);
  });

  it("passes the keys check, each key showing the scenario's count", async () => {
    expect(await checkKeys(NUMBERED, SCENARIO, await locateKeys(NUMBERED, SCENARIO))).toEqual({
      check: "keys",
      ok: true,
      message: "keys: pastDue at 0,1 shows 3 and fires on a tap; dueToday at 0,2 shows 5 and fires on a tap; dueSoon at 0,3 shows 2 and fires on a tap.",
    });
  });

  it("observes 3 on the past-due key and 0 on the due-soon key when OmniFocus reports 3, 5 and none", async () => {
    const located = await locateKeys(NUMBERED, SCENARIO);
    const observations = await observeQuestions(NUMBERED, { ...SCENARIO, questions: [afterCounts("pastDue"), afterCounts("dueSoon")] }, located);
    expect((observations.get("pastDue-counts") as Observation).shows.texts).toEqual(["3", "past due"]);
    expect((observations.get("dueSoon-counts") as Observation).shows.texts).toEqual(["0", "due soon"]);
  });

  it("fails a deck that shows the due-today count on the past-due key, as two keys showing one field", async () => {
    const wrong = standIn([NUMBERS], NUMBERS, (served, field) => (field === "pastDue" ? served["dueToday"] : served[field]) as number | undefined, OPENING);
    const located = await locateKeys(wrong, SCENARIO);
    const checked = await checkKeys(wrong, SCENARIO, located);
    expect(checked.ok).toBe(false);
    expect(checked.message).toContain('the pastDue and dueToday keys both show "dueToday" of source "omnifocus", so the two cannot show two counts');
  });
});

describe("the truth on a deck that works its counts out from dated tasks (jsx-03, D1)", () => {
  // jsx-03: the source served every task with its due date and the keys bucketed them by view.now; the due-today and due-soon keys were not found, and 4 questions could not be asked.
  it("finds each key by the tasks it counts, and serves each state's tasks due when the state says", async () => {
    const located = await locateKeys(BUCKETED, SCENARIO);
    expect(located.problems).toEqual([]);
    expect(located.unreadable.size).toBe(0);
    expect([...located.keys.values()].map((key) => [key.state, key.field, key.count])).toEqual([
      ["pastDue", ["tasks"], { by: "dated", due: YESTERDAY_NOON }],
      ["dueToday", ["tasks"], { by: "dated", due: LATER_TODAY }],
      ["dueSoon", ["tasks"], { by: "dated", due: EARLY_TOMORROW }],
    ]);
  });

  it("passes the keys check: 3 tasks due yesterday, 5 later today and 2 tomorrow show 3, 5 and 2", async () => {
    expect(await checkKeys(BUCKETED, SCENARIO, await locateKeys(BUCKETED, SCENARIO))).toEqual({
      check: "keys",
      ok: true,
      message: "keys: pastDue at 0,1 shows 3 and fires on a tap; dueToday at 0,2 shows 5 and fires on a tap; dueSoon at 0,3 shows 2 and fires on a tap.",
    });
  });

  it("delivers a question's counts as the tasks the deck counts, and observes 3 past due and 0 due soon", async () => {
    const located = await locateKeys(BUCKETED, SCENARIO);
    const observations = await observeQuestions(BUCKETED, { ...SCENARIO, questions: [afterCounts("pastDue"), afterCounts("dueSoon")] }, located);
    const pastDue = observations.get("pastDue-counts") as Observation;
    const task = (due: Date): unknown => ({ id: "", title: "", due: due.toISOString() });
    expect(pastDue.delivered).toEqual([{ type: "data", source: "omnifocus", data: { tasks: [...Array<unknown>(3).fill(task(YESTERDAY_NOON)), ...Array<unknown>(5).fill(task(LATER_TODAY))] } }]);
    expect(pastDue.shows.texts).toEqual(["3", "past due"]);
    expect((observations.get("dueSoon-counts") as Observation).shows.texts).toEqual(["0", "due soon"]);
  });

  it("lands a due-soon task inside the deck's own window, whatever window it chose", async () => {
    const windows: readonly [string, Window, Date][] = [
      ["the next 24 hours", (now) => ({ from: midnight(now, 1), to: new Date(now.getTime() + 24 * 3_600_000) }), EARLY_TOMORROW],
      ["the week after today", (now) => ({ from: midnight(now, 1), to: midnight(now, 8) }), EARLY_TOMORROW],
      ["two to seven days out", (now) => ({ from: midnight(now, 2), to: midnight(now, 8) }), NOON_IN_TWO_DAYS],
    ];
    for (const [name, window, due] of windows) {
      const deck = standIn([TASKS], TASKS, countsDated(window), OPENING);
      const located = await locateKeys(deck, SCENARIO);
      expect(located.keys.get("dueSoon")?.count, name).toEqual({ by: "dated", due });
      expect((await checkKeys(deck, SCENARIO, located)).ok, name).toBe(true);
    }
  });

  it("fails a deck that shows the due-today count on the past-due key", async () => {
    const wrong = standIn([TASKS], TASKS, countsDated(TWO_DAYS, { pastDue: "today", dueToday: "today", dueSoon: "soon" }), OPENING);
    const located = await locateKeys(wrong, SCENARIO);
    // The past-due key is served 3 tasks due yesterday and 5 due later today, and counts the 5.
    expect(await checkKeys(wrong, SCENARIO, located)).toEqual({ check: "keys", ok: false, message: 'keys: the pastDue key at 0,1 does not show its count 3 (it shows ["5","past due"]).' });
  });

  it("fails a deck whose due-soon key counts today's tasks as well, since the scenario's states are disjoint", async () => {
    const wrong = standIn([TASKS], TASKS, countsDated(TWO_DAYS, { pastDue: "past", dueToday: "today", dueSoon: "today-or-soon" }), OPENING);
    expect(await checkKeys(wrong, SCENARIO, await locateKeys(wrong, SCENARIO))).toEqual({ check: "keys", ok: false, message: 'keys: the dueSoon key at 0,3 does not show its count 2 (it shows ["7","due soon"]).' });
  });

  it("fails a deck whose due-soon key counts nothing after today", async () => {
    const wrong = standIn([TASKS], TASKS, countsDated(TWO_DAYS, { pastDue: "past", dueToday: "today", dueSoon: "today" }), OPENING);
    expect(await checkKeys(wrong, SCENARIO, await locateKeys(wrong, SCENARIO))).toEqual({ check: "keys", ok: false, message: 'keys: the dueSoon key at 0,3 does not show its count 2 (it shows ["5","due soon"]).' });
  });
});

describe("a deck the runner cannot read", () => {
  it("is not judged when its tasks carry two dates, and says why with the source's shape", async () => {
    const twoDates = source("omnifocus", { tasks: [{ id: "string", due: "date", defer: "date" }] });
    const deck = standIn([twoDates], twoDates, countsDated(TWO_DAYS), OPENING);
    const located = await locateKeys(deck, SCENARIO);
    expect(located.keys.size).toBe(0);
    expect(located.problems).toEqual([]);
    const why = '"tasks" of source "omnifocus", shaped {"tasks":[{"id":"string","due":"date","defer":"date"}]}: its items carry 2 dates (due, defer), so the runner cannot tell which one says when an item is due';
    expect(located.unreadable.get("pastDue")).toBe(`the pastDue key at 0,1 shows none of the counts the runner can serve, and its count may be in data the runner cannot serve: ${why}`);
    const checked = await checkKeys(deck, SCENARIO, located);
    // Neither a pass nor a failure.
    expect(checked.ok).toBeNull();
    expect(checked.message).toMatch(/^keys: not judged: the pastDue key at 0,1 shows none of the counts the runner can serve/);
    expect(checked.message).toContain(why);
    const observations = await observeQuestions(deck, { ...SCENARIO, questions: [afterCounts("pastDue")] }, located);
    expect(observations.get("pastDue-counts")).toMatch(/^the runner cannot read the pastDue key: the pastDue key at 0,1 shows none/);
  });

  it("is not judged when its keys count a feed's events", async () => {
    const events = { ...source("omnifocus-events", { kind: "string" }), keep: 50 };
    const deck = standIn([events], events, () => undefined, OPENING);
    const checked = await checkKeys(deck, SCENARIO, await locateKeys(deck, SCENARIO));
    expect(checked.ok).toBeNull();
    expect(checked.message).toContain('source "omnifocus-events", shaped {"kind":"string"}, is a feed, keeping its last 50 events, and the runner serves only polled sources');
  });

  it("is not judged, rather than wrong, when its counts are strings the runner does not write", async () => {
    const texts = source("omnifocus", { pastDue: "string", dueToday: "string", dueSoon: "string" });
    const deck = standIn([texts], texts, (served, field) => (typeof served[field] === "string" && served[field] !== "" ? Number(served[field]) : undefined), OPENING);
    const located = await locateKeys(deck, SCENARIO);
    expect(located.problems).toEqual([]);
    expect(located.unreadable.get("pastDue")).toContain('"pastDue" of source "omnifocus", shaped {"pastDue":"string","dueToday":"string","dueSoon":"string"}: a string, which may hold a count written as text');
    expect((await checkKeys(deck, SCENARIO, located)).ok).toBeNull();
  });

  it("is not judged when a key counts dated tasks and the scenario does not say when its state is due", async () => {
    const scenario: CountKeysScenario = { ...SCENARIO, keys: SCENARIO.keys.map((key) => (key.state === "pastDue" ? { ...key, due: undefined } : key)) };
    const located = await locateKeys(BUCKETED, scenario);
    expect(located.unreadable.get("pastDue")).toContain("by when they are due, and the scenario does not say when a pastDue item is due");
    expect((await checkKeys(BUCKETED, scenario, located)).ok).toBeNull();
  });

  it("is wrong, not unreadable, when every count was served and a key showed none of them", async () => {
    const constant = standIn([NUMBERS, TASKS], NUMBERS, () => 7, OPENING);
    const located = await locateKeys(constant, SCENARIO);
    expect(located.unreadable.size).toBe(0);
    expect(located.problems[0]).toMatch(/^the pastDue key at 0,1 shows none of the counts served to it: a number field, a list's length, or the items of a dated list due at any moment/);
    expect((await checkKeys(constant, SCENARIO, located)).ok).toBe(false);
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
