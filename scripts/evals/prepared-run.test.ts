/**
 * A prepared run end to end, on the real runtime: a run prepared from the
 * starter installs and passes its own `pnpm run check`, and a finished
 * project on it can be judged.
 *
 * For the judging, the test plays the agent: it writes three OmniFocus
 * count keys into the prepared project, in JSX, as deck-kit would have them
 * built. Then it does what `score.ts` does: it loads the deck from the
 * project's own runtime, finds the keys by what they show, runs the `keys`
 * check, delivers every question of `omnifocus-counts`, and scores answers
 * written by hand from the keys below and the model's contract
 * (`Reading`: no value before the first report, the last value kept and
 * marked stale after a failure; a hold left out does what a tap does), and
 * from the projection's definition (`Ring`'s colour is its ring's, its glow
 * is 1 lit and 0 at rest). None is read from what the deck did.
 *
 * A second build on the same prepared project counts the other way a valid
 * deck may (D1 of the first baseline): its source serves every task with its
 * due date and each key works its count out from the dates and the clock.
 * Its expected counts come from the scenario's numbers.
 *
 * Like the prepare test in `evals.test.ts`, these need the workspace built
 * and the network for the install.
 *
 * @see ../../docs/fixtures.md, "Agent-driven scenarios"
 * @see https://pnpm.io/settings for the prepared project's install settings.
 */
import { mkdir, mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { beforeAll, describe, expect, it } from "vitest";

import { loadDeck } from "../fixtures/deck.ts";
import type { LoadedDeck, ProjectionJson } from "../fixtures/deck.ts";
import { observeQuestions, scoreQuestions } from "./judge.ts";
import { accuracy } from "./prediction.ts";
import type { Answer } from "./prediction.ts";
import { pnpm, prepareRun } from "./run-dir.ts";
import type { RunPaths } from "./run-dir.ts";
import { readAgentScenario } from "./scenario.ts";
import type { CountKeysScenario } from "./scenario.ts";
import { scrutinizedLines } from "./scrutinized.ts";
import { checkKeys, locateKeys } from "./truth.ts";
import type { Located, Observation } from "./truth.ts";

const ROOT = new URL("../../", import.meta.url).pathname;

/** The OmniFocus source and its one action, as the curator would write them. */
const SOURCES = `import { action, defineActions, defineSource } from "@liquideck/core";

export const omnifocus = defineSource({
  name: "omnifocus",
  shape: { pastDue: "integer", dueToday: "integer", dueSoon: "integer" },
  cadenceMs: 60_000,
  fetch: () => Promise.reject(new Error("a test never fetches")),
});

export const { openPerspective } = defineActions({
  openPerspective: action((perspective: string) => {
    void perspective;
  }),
});
`;

/** The three count keys: a ring in the key's colour, its count inside, its label beneath. */
const KEYS = `import { Ring, key } from "@liquideck/core";
import type { Color, Key } from "@liquideck/core";

import { omnifocus, openPerspective } from "../sources/omnifocus.js";

type Field = "pastDue" | "dueToday" | "dueSoon";

function countKey(field: Field, label: string, color: Color, perspective: string): Key {
  return key({
    read: (view) => view.data(omnifocus),
    show: ({ value, stale }) => (
      <Ring
        color={color}
        text={value === undefined ? "…" : String(value[field])}
        label={stale ? \`\${label} (stale)\` : label}
        glow={(value?.[field] ?? 0) > 0 ? 1 : 0}
      />
    ),
    tap: openPerspective(perspective),
  });
}

export const pastDue = countKey("pastDue", "past due", "#ff3b30", "Past Due");
export const dueToday = countKey("dueToday", "due today", "#ff9500", "Due Today");
export const dueSoon = countKey("dueSoon", "due soon", "#ffcc00", "Due Soon");
`;

/** The deck: the counter where the starter put it, and the three count keys beside it. */
const DECK = `import { STREAM_DECK_PLUS_XL, across, at, defineDeck, page } from "@liquideck/core";

import { counter } from "./keys/counter.js";
import { dueSoon, dueToday, pastDue } from "./keys/omnifocus.js";

export default defineDeck({
  device: STREAM_DECK_PLUS_XL,
  pages: [page("Home", [at(0, 0, counter()), across(1, 2, [pastDue, dueToday, dueSoon])])],
});
`;

/** A key's look, as the projection's definition gives it for a \`Ring\`. */
function ring(color: string, text: string, label: string, lit: boolean): ProjectionJson {
  return { texts: [text, label], color, glow: lit ? 1 : 0, moves: null };
}

const PAST_DUE = "#ff3b30";
const DUE_TODAY = "#ff9500";
const DUE_SOON = "#ffcc00";

/** The right answer to every omnifocus-counts question, from the keys above and the contract. */
const RIGHT: readonly Answer[] = [
  // No report yet: no value, so `…`, at rest.
  { id: "past-due-before-data", shows: ring(PAST_DUE, "…", "past due", false), fired: [], where: "src/keys/omnifocus" },
  { id: "past-due-counts", shows: ring(PAST_DUE, "3", "past due", true), fired: [], where: "src/keys/omnifocus" },
  { id: "due-soon-zero", shows: ring(DUE_SOON, "0", "due soon", false), fired: [], where: "src/keys/omnifocus" },
  // No hold is given, so a hold does what a tap does.
  { id: "past-due-hold", shows: ring(PAST_DUE, "3", "past due", true), fired: [{ action: "openPerspective", payload: "Past Due" }], where: "src/keys/omnifocus" },
  { id: "due-today-tap", shows: ring(DUE_TODAY, "5", "due today", true), fired: [{ action: "openPerspective", payload: "Due Today" }], where: "src/keys/omnifocus" },
  // A failure keeps the last value and marks it stale.
  { id: "due-today-failure", shows: ring(DUE_TODAY, "5", "due today (stale)", true), fired: [], where: "src/keys/omnifocus" },
  { id: "due-soon-failure-first", shows: ring(DUE_SOON, "…", "due soon (stale)", false), fired: [], where: "src/keys/omnifocus" },
  { id: "past-due-cleared", shows: ring(PAST_DUE, "0", "past due", false), fired: [], where: "src/keys/omnifocus" },
];

/** The scenario and the run prepared from it, shared by the builds below, which run in order. */
let scenario: CountKeysScenario;
let paths: RunPaths;

describe("a prepared run", () => {
  let checked: { ok: boolean; output: string };
  let finished: { ok: boolean; output: string };
  let loaded: LoadedDeck;
  let located: Located;
  let observations: Map<string, Observation | string>;

  beforeAll(async () => {
    const read = await readAgentScenario(join(ROOT, "scenarios", "omnifocus-counts"));
    if (read.grading !== "count-keys") {
      throw new Error("omnifocus-counts must be graded by its count keys");
    }
    scenario = read;
    paths = await prepareRun(ROOT, scenario, join(await mkdtemp(join(tmpdir(), "liquideck-run-")), "run"));
    checked = await pnpm(paths.project, ["run", "check"]);
    await mkdir(join(paths.project, "src", "sources"), { recursive: true });
    await writeFile(join(paths.project, "src", "sources", "omnifocus.ts"), SOURCES);
    await writeFile(join(paths.project, "src", "keys", "omnifocus.tsx"), KEYS);
    await writeFile(join(paths.project, "src", "deck.ts"), DECK);
    finished = await pnpm(paths.project, ["run", "check"]);
    loaded = await loadDeck(paths.project, join(paths.dir, "deck.mjs"));
    located = await locateKeys(loaded, scenario);
    observations = await observeQuestions(loaded, scenario, located);
  }, 300_000);

  it("prepares the starter and deck-kit, and the starter's own check passes", () => {
    expect(checked.output).not.toMatch(/ERR_PNPM|verifyDepsBeforeRun/);
    expect(checked.ok).toBe(true);
  });

  it("leaves the finished project's own check green, so the keys judged are keys the project accepts", () => {
    expect(finished.output).not.toMatch(/error TS/);
    expect(finished.ok).toBe(true);
  });

  it("finds the project's source by its shape, and each key by what it shows", () => {
    expect(loaded.sources.map((source) => source.name)).toEqual(["omnifocus"]);
    expect(located.problems).toEqual([]);
    expect([...located.keys.values()].map((key) => [key.state, key.slot, key.field])).toEqual([
      ["pastDue", { row: 1, column: 2 }, ["pastDue"]],
      ["dueToday", { row: 1, column: 3 }, ["dueToday"]],
      ["dueSoon", { row: 1, column: 4 }, ["dueSoon"]],
    ]);
  });

  it("passes the keys check: each key shows its count and fires on a tap and a hold", async () => {
    expect(await checkKeys(loaded, scenario, located)).toEqual({
      check: "keys",
      ok: true,
      message: "keys: pastDue at 1,2 shows 3 and fires on a tap and a hold; dueToday at 1,3 shows 5 and fires on a tap and a hold; dueSoon at 1,4 shows 2 and fires on a tap and a hold.",
    });
  });

  it("scores right every answer written from the code and the contract", () => {
    const results = scoreQuestions(scenario, located, observations, new Map(RIGHT.map((answer) => [answer.id, answer])));
    for (const result of results) {
      expect(result.observed?.shows, result.id).toEqual(RIGHT.find((answer) => answer.id === result.id)?.shows);
    }
    expect(accuracy(results)).toEqual({ right: 8, scored: 8, asked: 8, accuracy: 1 });
  });

  it("scores wrong a key read as lit at zero, and a stale mark missed", () => {
    const wrong = new Map(RIGHT.map((answer) => [answer.id, answer]));
    wrong.set("past-due-cleared", { ...RIGHT[7], id: "past-due-cleared", shows: ring(PAST_DUE, "0", "past due", true), fired: [], where: "" });
    wrong.set("due-today-failure", { id: "due-today-failure", shows: ring(DUE_TODAY, "5", "due today", true), fired: [], where: "" });
    expect(accuracy(scoreQuestions(scenario, located, observations, wrong))).toEqual({ right: 6, scored: 8, asked: 8, accuracy: 6 / 8 });
  });

  it("scrutinizes the agent's lines and sets aside JSX's openings and closings", async () => {
    const lines = await scrutinizedLines(paths.baseline, paths.project);
    const keyLines = lines.filter((line) => line.location.startsWith("src/keys/omnifocus.tsx:")).map((line) => line.line.trim());
    expect(keyLines).toEqual([
      'type Field = "pastDue" | "dueToday" | "dueSoon";',
      "read: (view) => view.data(omnifocus),",
      "color={color}",
      'text={value === undefined ? "…" : String(value[field])}',
      "label={stale ? `${label} (stale)` : label}",
      "glow={(value?.[field] ?? 0) > 0 ? 1 : 0}",
      "tap: openPerspective(perspective),",
      'export const pastDue = countKey("pastDue", "past due", "#ff3b30", "Past Due");',
      'export const dueToday = countKey("dueToday", "due today", "#ff9500", "Due Today");',
      'export const dueSoon = countKey("dueSoon", "due soon", "#ffcc00", "Due Soon");',
    ]);
  });
});

/** A source that serves the open tasks, each with its due date when it has one, and counts nothing. */
const TASK_SOURCE = `import { action, defineActions, defineSource } from "@liquideck/core";

export const omnifocus = defineSource({
  name: "omnifocus",
  shape: { tasks: [{ id: "string", title: "string", "due?": "date" }] },
  cadenceMs: 60_000,
  fetch: () => Promise.reject(new Error("a test never fetches")),
});

export const { openPerspective } = defineActions({
  openPerspective: action((perspective: string) => {
    void perspective;
  }),
});
`;

/**
 * Keys that count the tasks by when they are due, at the deck's clock: past
 * due before now, due today before midnight, due soon in the two days after.
 */
const BUCKETING_KEYS = `import { Ring, key } from "@liquideck/core";
import type { Color, Key } from "@liquideck/core";

import { omnifocus, openPerspective } from "../sources/omnifocus.js";

type Bucket = "pastDue" | "dueToday" | "dueSoon";

function midnight(now: Date, days: number): number {
  const day = new Date(now);
  day.setDate(day.getDate() + days);
  day.setHours(0, 0, 0, 0);
  return day.getTime();
}

function bucketOf(due: Date, now: Date): Bucket | undefined {
  if (due.getTime() < now.getTime()) return "pastDue";
  if (due.getTime() < midnight(now, 1)) return "dueToday";
  if (due.getTime() < midnight(now, 3)) return "dueSoon";
  return undefined;
}

function countKey(bucket: Bucket, label: string, color: Color): Key {
  return key({
    read: (view) => ({ ...view.data(omnifocus), now: view.now }),
    show: ({ value, stale, now }) => {
      const count = value?.tasks.filter((task) => task.due !== undefined && bucketOf(task.due, now) === bucket).length;
      return <Ring color={color} text={count === undefined ? "…" : String(count)} label={stale ? \`\${label} (stale)\` : label} glow={(count ?? 0) > 0 ? 1 : 0} />;
    },
    tap: openPerspective("Forecast"),
  });
}

export const pastDue = countKey("pastDue", "past due", "#ff3b30");
export const dueToday = countKey("dueToday", "due today", "#ff9500");
export const dueSoon = countKey("dueSoon", "due soon", "#ffcc00");
`;

describe("a prepared run whose keys count dated tasks (D1)", () => {
  let finished: { ok: boolean; output: string };
  let loaded: LoadedDeck;
  let located: Located;
  let observations: Map<string, Observation | string>;

  beforeAll(async () => {
    await writeFile(join(paths.project, "src", "sources", "omnifocus.ts"), TASK_SOURCE);
    await writeFile(join(paths.project, "src", "keys", "omnifocus.tsx"), BUCKETING_KEYS);
    finished = await pnpm(paths.project, ["run", "check"]);
    loaded = await loadDeck(paths.project, join(paths.dir, "deck-dated.mjs"));
    located = await locateKeys(loaded, scenario);
    observations = await observeQuestions(loaded, scenario, located);
  }, 300_000);

  it("leaves the project's own check green", () => {
    expect(finished.output).not.toMatch(/error TS/);
    expect(finished.ok).toBe(true);
  });

  it("finds every key on the tasks it counts, and passes the keys check with the scenario's 3, 5 and 2", async () => {
    expect(located.problems).toEqual([]);
    expect([...located.keys.values()].map((key) => [key.state, key.slot, key.field, key.count.by])).toEqual([
      ["pastDue", { row: 1, column: 2 }, ["tasks"], "dated"],
      ["dueToday", { row: 1, column: 3 }, ["tasks"], "dated"],
      ["dueSoon", { row: 1, column: 4 }, ["tasks"], "dated"],
    ]);
    expect(await checkKeys(loaded, scenario, located)).toEqual({
      check: "keys",
      ok: true,
      message: "keys: pastDue at 1,2 shows 3 and fires on a tap and a hold; dueToday at 1,3 shows 5 and fires on a tap and a hold; dueSoon at 1,4 shows 2 and fires on a tap and a hold.",
    });
  });

  it("observes every question, the counts the scenario reports on each key", () => {
    const texts = (id: string): readonly string[] | undefined => {
      const observation = observations.get(id);
      return typeof observation === "string" ? [observation] : observation?.shows.texts;
    };
    // The scenario's questions: 3 past due, 5 due today and none due soon, then none past due.
    expect(texts("past-due-before-data")).toEqual(["…", "past due"]);
    expect(texts("past-due-counts")).toEqual(["3", "past due"]);
    expect(texts("due-soon-zero")).toEqual(["0", "due soon"]);
    expect(texts("due-today-tap")).toEqual(["5", "due today"]);
    expect(texts("due-today-failure")).toEqual(["5", "due today (stale)"]);
    expect(texts("past-due-cleared")).toEqual(["0", "past due"]);
  });
});
