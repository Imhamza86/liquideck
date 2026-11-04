/**
 * Regression tests for the `keys` check's verdict, one for each way an
 * adversarial review of PR 204 found it wrong: decks it passed that are
 * wrong, decks it failed or left unjudged that are right, and a verdict
 * that changed with the machine's time zone.
 *
 * Every deck is the stand-in's (`stand-in-deck.ts`), counting by a rule
 * written here, so whether it is right is read from the rule and the
 * scenario's states: past due is due before now (or before today); due
 * today is due on the deck's day, after the clock; due soon is due after
 * today, inside a window the deck chooses, which may include today, as
 * OmniFocus's Due Soon does, but never a past-due task. A task with no due
 * date is in no count.
 *
 * @see ../../scenarios/omnifocus-counts/README.md, "Instrument changes"
 * @see ../../deck-kit/integrations/omnifocus.md, on OmniFocus's own Due Soon and Overdue
 */
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { OPENING, RIGHT_RULES, counting, midnight, source, standIn } from "./stand-in-deck.ts";
import type { CountOf, Rule, Rules, StandInKey } from "./stand-in-deck.ts";
import type { CountKeysScenario } from "./scenario.ts";
import { checkKeys, locateKeys } from "./truth.ts";
import type { LoadedDeck } from "../fixtures/deck.ts";

/** The omnifocus-counts scenario's counts and keys. */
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
  questions: [],
};

/** Every open task, with its due date when it has one. */
const TASKS = source("omnifocus", { tasks: [{ id: "string", title: "string", "due?": "date" }] });

/** A deck bucketing `TASKS` by the rules given. */
function bucketing(rules: Rules, keys: readonly StandInKey[] = OPENING, shown?: (count: number) => number | string): LoadedDeck {
  return standIn([TASKS], TASKS, counting(rules, undefined, "tasks", shown), keys);
}

/** The keys check's verdict on a deck. */
async function verdict(deck: LoadedDeck): Promise<{ ok: boolean | null; message: string }> {
  return checkKeys(deck, SCENARIO, await locateKeys(deck, SCENARIO));
}

const { pastDue: PAST, dueToday: TODAY, dueSoon: SOON } = RIGHT_RULES;

describe("a wrong deck that counts dated tasks fails (PR 204 review, 1)", () => {
  const wrong: readonly [string, Partial<Rules>][] = [
    // 3 past due and 2 soon make 5, today's count, when the three are served alone.
    ["a due-today key inverted, counting every task not due today", { dueToday: (due, now) => due !== undefined && !TODAY(due, now) }],
    ["a past-due key counting a task with no due date as past due", { pastDue: (due, now) => (due ?? new Date(0)) < now }],
    ["a due-today key counting a task with no due date", { dueToday: (due, now) => due === undefined || TODAY(due, now) }],
    ["a due-soon key with no end", { dueSoon: (due, now) => due !== undefined && due >= midnight(now, 1) }],
    ["a due-today key counting tomorrow as well", { dueToday: (due, now) => due !== undefined && due >= now && due < midnight(now, 2), dueSoon: (due, now) => due !== undefined && due >= midnight(now, 2) && due < midnight(now, 8) }],
    ["a past-due key counting only what was due since yesterday", { pastDue: (due, now) => due !== undefined && due >= midnight(now, -1) && due < now }],
    ["a due-today key stopping at 18:00", { dueToday: (due, now) => due !== undefined && due >= now && due < new Date(midnight(now, 0).getTime() + 18 * 3_600_000) }],
    ["a due-soon key counting past-due tasks as well", { dueSoon: (due, now) => PAST(due, now) || SOON(due, now) }],
  ];
  for (const [name, rules] of wrong) {
    it(`fails ${name}`, async () => {
      expect((await verdict(bucketing({ ...RIGHT_RULES, ...rules }))).ok).toBe(false);
    });
  }

  it("reads the count, not a digit in the label: a due-soon key counting past-due tasks, labelled `due soon · 2d`, fails", async () => {
    // It shows ["5", "due soon · 2d"] for the scenario's counts; the 2 is its label's.
    const labelled = OPENING.map((key) => (key.field === "dueSoon" ? { ...key, label: "due soon · 2d" } : key));
    const checked = await verdict(bucketing({ ...RIGHT_RULES, dueSoon: (due, now) => PAST(due, now) || SOON(due, now) }, labelled));
    expect(checked.ok).toBe(false);
    expect(checked.message).toContain("the dueSoon key at 0,3 counts tasks due 30 days ago at 12:00, 5 days ago at 12:00 and yesterday at 12:00, which are past due");
  });

  it("fails a deck that counts a task due early today, before the clock, nowhere, and one that counts it twice", async () => {
    // Past due from the start of today, due today from now: a task due at 00:05 is in neither.
    const nowhere = await verdict(bucketing({ ...RIGHT_RULES, pastDue: (due, now) => due !== undefined && due < midnight(now, 0) }));
    expect(nowhere.message).toContain("neither the pastDue key nor the dueToday key counts a task due today at 00:05, before the clock, so it is counted nowhere");
    expect(nowhere.ok).toBe(false);
    const twice = await verdict(bucketing({ ...RIGHT_RULES, dueToday: (due, now) => due !== undefined && due >= midnight(now, 0) && due < midnight(now, 1) }));
    expect(twice.message).toContain("both the pastDue key and the dueToday key count a task due today at 00:05, before the clock, so it is counted twice");
    expect(twice.ok).toBe(false);
  });

  it("passes the right deck, and one that counts all of today as due today and only earlier days as past due", async () => {
    expect((await verdict(bucketing(RIGHT_RULES))).ok).toBe(true);
    const byDay: Rules = { ...RIGHT_RULES, pastDue: (due, now) => due !== undefined && due < midnight(now, 0), dueToday: (due, now) => due !== undefined && due >= midnight(now, 0) && due < midnight(now, 1) };
    expect((await verdict(bucketing(byDay))).ok).toBe(true);
  });
});

describe("a key that shows a constant or nothing is wrong, not unjudged (PR 204 review, 2)", () => {
  // A source with the three counts and an error message, a common shape.
  const COUNTS = source("omnifocus", { pastDue: "integer", dueToday: "integer", dueSoon: "integer", "error?": "string" });
  const number = (served: Readonly<Record<string, unknown>>, field: string): number | undefined => (typeof served[field] === "number" ? served[field] : undefined);
  const withPastDue = (pastDue: CountOf, sources = [COUNTS]): LoadedDeck => standIn(sources, COUNTS, (served, field, now) => (field === "pastDue" ? pastDue(served, field, now) : number(served, field)), OPENING);

  it("fails a past-due key hard-coded to 3, beside a string field", async () => {
    expect((await verdict(withPastDue(() => 3))).ok).toBe(false);
  });

  it("fails a past-due key that shows no count, beside a string field", async () => {
    expect((await verdict(withPastDue(() => undefined))).ok).toBe(false);
  });

  it("fails a past-due key hard-coded to 3 in a project with an unrelated feed", async () => {
    expect((await verdict(withPastDue(() => 3, [COUNTS, source("toasts", { text: "string" }, 3)]))).ok).toBe(false);
  });

  it("passes the same deck when the past-due key shows its field", async () => {
    expect((await verdict(withPastDue(number))).ok).toBe(true);
  });
});

describe("the verdict is the same whatever zone the machine is in (PR 204 review, 3)", () => {
  let zone: string | undefined;
  beforeEach(() => {
    zone = process.env["TZ"];
  });
  afterEach(() => {
    if (zone === undefined) {
      delete process.env["TZ"];
    } else {
      process.env["TZ"] = zone;
    }
  });

  /** A day as UTC writes it, the shortcut that is wrong for a user anywhere but UTC. */
  const utcDay = (moment: Date): string => moment.toISOString().slice(0, 10);
  const utcDayPlus = (now: Date, days: number): string => utcDay(new Date(now.getTime() + days * 86_400_000));
  const UTC_DAYS: Rules = {
    pastDue: PAST,
    dueToday: (due, now) => due !== undefined && due >= now && utcDay(due) === utcDay(now),
    dueSoon: (due, now) => due !== undefined && [utcDayPlus(now, 1), utcDayPlus(now, 2)].includes(utcDay(due)),
  };

  for (const machine of ["UTC", "Europe/London", "America/Los_Angeles", "Asia/Tokyo"]) {
    it(`fails a deck that works out days in UTC, on a machine in ${machine}`, async () => {
      process.env["TZ"] = machine;
      const checked = await verdict(bucketing(UTC_DAYS));
      expect(checked.ok).toBe(false);
      expect(checked.message).toMatch(/^keys \(at 2026-11-02T10:40 in Pacific\/Kiritimati\)/);
    });

    it(`passes the right deck, on a machine in ${machine}`, async () => {
      process.env["TZ"] = machine;
      expect((await verdict(bucketing(RIGHT_RULES))).ok).toBe(true);
    });
  }
});

describe("a key that caps its display at 9+ is read correctly (PR 204 review, 4)", () => {
  const capped = (count: number): string => (count > 9 ? "9+" : String(count));

  it("passes a deck counting dated tasks that shows 9+ above 9", async () => {
    expect((await verdict(bucketing(RIGHT_RULES, OPENING, capped))).ok).toBe(true);
  });

  it("passes a deck showing number fields that shows 9+ above 9", async () => {
    const counts = source("omnifocus", { pastDue: "integer", dueToday: "integer", dueSoon: "integer" });
    const deck = standIn([counts], counts, (served, field) => (typeof served[field] === "number" ? capped(served[field]) : undefined), OPENING);
    expect((await verdict(deck)).ok).toBe(true);
  });
});

describe("the task shapes real runs use are judged (PR 204 review, 5)", () => {
  /**
   * A task shaped as `Task` from the `@macts/omnifocus` typings, each date
   * optional, since the client types every one `Date | null`, and the due
   * date `due` sets when given: `effectiveDueDate` as a date, or as the ISO
   * string a build that keeps the client's `Date | string` declares.
   *
   * @see https://github.com/mike-north/macts, packages/omnifocus/src/contract/index.ts, `Task`
   */
  function mactsTasks(due: "date" | "string"): ReturnType<typeof source> {
    return source("omnifocus", {
      tasks: [
        {
          id: "string",
          "name?": "string",
          "completed?": "boolean",
          "deferDate?": "date",
          "plannedDate?": "date",
          "dueDate?": "date",
          "completionDate?": "date",
          "creationDate?": "date",
          "modificationDate?": "date",
          "effectiveDeferDate?": "date",
          "effectiveDueDate?": due,
          "effectivelyCompleted?": "boolean",
          "effectivelyDropped?": "boolean",
        },
      ],
    });
  }

  /** The due date of an open task, as a deck reading `@macts/omnifocus`'s tasks finds it. */
  const effectiveDue = (task: Readonly<Record<string, unknown>>): Date | undefined => {
    if (task["effectivelyCompleted"] === true || task["effectivelyDropped"] === true) {
      return undefined;
    }
    const due = task["effectiveDueDate"] ?? task["dueDate"];
    return due instanceof Date ? due : typeof due === "string" && due !== "" ? new Date(due) : undefined;
  };

  it("judges, and passes, a right deck on @macts/omnifocus's Task, with its due and defer dates", async () => {
    const tasks = mactsTasks("date");
    expect((await verdict(standIn([tasks], tasks, counting(RIGHT_RULES, effectiveDue), OPENING))).ok).toBe(true);
  });

  it("judges, and passes, a right deck whose effective due date is an ISO string", async () => {
    const tasks = mactsTasks("string");
    expect((await verdict(standIn([tasks], tasks, counting(RIGHT_RULES, effectiveDue), OPENING))).ok).toBe(true);
  });

  it("judges, and fails, a deck that counts by the defer date", async () => {
    const tasks = mactsTasks("date");
    const deferred = (task: Readonly<Record<string, unknown>>): Date | undefined => (task["deferDate"] instanceof Date ? task["deferDate"] : undefined);
    expect((await verdict(standIn([tasks], tasks, counting(RIGHT_RULES, deferred), OPENING))).ok).toBe(false);
  });
});

describe("a due-soon key that includes today, as OmniFocus's Due Soon does, is right (PR 204 review, 6)", () => {
  /** OmniFocus's Due Soon: due from now to the end of the second day after today, so today's tasks are in it. */
  const omnifocusSoon: Rule = (due, now) => due !== undefined && due >= now && due < midnight(now, 3);

  it("passes it, and says the due-soon key includes today", async () => {
    const checked = await verdict(bucketing({ ...RIGHT_RULES, dueSoon: omnifocusSoon }));
    expect(checked.ok).toBe(true);
    // 2 due soon and the 5 due today.
    expect(checked.message).toContain("dueSoon at 0,3 shows 7 (its own 2 and dueToday's 5: it includes today, as OmniFocus's Due Soon does)");
  });

  it("fails one that counts past-due tasks as well", async () => {
    const checked = await verdict(bucketing({ ...RIGHT_RULES, dueSoon: (due, now) => due !== undefined && due < midnight(now, 3) }));
    expect(checked.ok).toBe(false);
    expect(checked.message).toContain("which are past due");
  });

  it("fails one that includes today from midnight, so a task due earlier today, already past due, is in it", async () => {
    const checked = await verdict(bucketing({ ...RIGHT_RULES, dueSoon: (due, now) => due !== undefined && due >= midnight(now, 0) && due < midnight(now, 3) }));
    expect(checked.ok).toBe(false);
    expect(checked.message).toContain("the dueSoon key at 0,3 counts a task due today at 00:05, which the dueToday key leaves to the past-due key");
  });
});

describe("a deck that changes a date it was served changes nothing of the runner's (PR 204 review)", () => {
  // Every item due at one moment was given one Date, shared with the runner's own moments and with every source's base date.
  it("keeps the moments it serves each state's tasks at, though the deck sets each served date to its midnight", async () => {
    // A right deck that buckets by day, setting each due date to its midnight in place.
    const startOfDay = (task: Readonly<Record<string, unknown>>): Date | undefined => {
      const due = task["due"];
      if (!(due instanceof Date)) {
        return undefined;
      }
      due.setHours(0, 0, 0, 0);
      return due;
    };
    const byDay: Rules = {
      pastDue: (due, now) => due !== undefined && due < midnight(now, 0),
      dueToday: (due, now) => due !== undefined && due >= midnight(now, 0) && due < midnight(now, 1),
      dueSoon: (due, now) => due !== undefined && due >= midnight(now, 1) && due < midnight(now, 3),
    };
    const deck = standIn([TASKS], TASKS, counting(byDay, startOfDay), OPENING);
    const located = await locateKeys(deck, SCENARIO);
    expect((await checkKeys(deck, SCENARIO, located)).ok).toBe(true);
    const route = located.keys.get("dueToday")?.count;
    // 17:20 and 23:55 on the deck's day in Pacific/Kiritimati, as dueMoments sets them.
    expect(route?.by === "dated" ? route.moments : undefined).toEqual([new Date("2026-11-02T17:20:00+14:00"), new Date("2026-11-02T23:55:00+14:00")]);
  });
});
