/**
 * The v2 arms end to end, on the real v2 runtime: a run prepared on each v2
 * arm installs and passes its own `pnpm run check`, and a finished project
 * on it can be judged.
 *
 * For the judging, the test plays the agent: it writes three OmniFocus
 * count keys into the prepared project, in the arm's form, as a v2 deck-kit
 * would have them built. Then it does what `score.ts` does: it loads the
 * deck from the project's own runtime, finds the keys by what they show,
 * runs the `keys` check, delivers every question of `omnifocus-counts`, and
 * scores answers written by hand from the keys below and the v2 contract
 * (`Reading`: no value before the first report, the last value kept and
 * marked stale after a failure; a hold left out does what a tap does), and
 * from the projection's definition (`Ring`'s colour is its ring's, its glow
 * is 1 lit and 0 at rest). None is read from what the deck did.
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

import { observeTreeQuestions, scoreTreeQuestions } from "./judge.ts";
import { accuracy } from "./prediction.ts";
import { pnpm, prepareRun } from "./run-dir.ts";
import type { RunPaths } from "./run-dir.ts";
import { readAgentScenario } from "./scenario.ts";
import type { CountKeysScenario } from "./scenario.ts";
import { scrutinizedLines } from "./scrutinized.ts";
import type { TreeAnswer } from "./tree-prediction.ts";
import { checkTreeKeys, loadTreeDeck, locateTreeKeys } from "./tree-truth.ts";
import type { LoadedTreeDeck, LocatedTrees, ProjectionJson, TreeObservation } from "./tree-truth.ts";

const ROOT = new URL("../../", import.meta.url).pathname;

/** The OmniFocus source and its one action, as the curator would write them for either form. */
const SOURCES = `import { action, defineActions, defineSource } from "@liquideck/core/next";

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

/** The three count keys, in JSX: a ring in the key's colour, its count inside, its label beneath. */
const KEYS_JSX = `import { Ring, key } from "@liquideck/core/next";
import type { Color, Key } from "@liquideck/core/next";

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

/** The same keys in the object form. */
const KEYS_OBJECTS = KEYS_JSX.replace(
  /\(\n\s*<Ring\n([\s\S]*?)\n\s*\/>\n\s*\)/,
  (_, attributes: string) =>
    `Ring({\n${attributes
      .split("\n")
      .map((line) => line.replace(/^(\s*)(\w+)=\{(.*)\}$/, "$1$2: $3,"))
      .join("\n")}\n      })`,
);

/** The deck: the counter where the starter put it, and the three count keys beside it. */
const DECK = `import { across, at, defineDeck, page } from "@liquideck/core/next";

import { counter } from "./keys/counter.js";
import { dueSoon, dueToday, pastDue } from "./keys/omnifocus.js";

export default defineDeck({
  device: "stream-deck-plus-xl",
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
const RIGHT: readonly TreeAnswer[] = [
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

describe.each([
  { arm: "v2-jsx", keysFile: "omnifocus.tsx", keys: KEYS_JSX },
  { arm: "v2-objects", keysFile: "omnifocus.ts", keys: KEYS_OBJECTS },
] as const)("a run on the $arm arm", ({ arm, keysFile, keys }) => {
  let scenario: CountKeysScenario;
  let paths: RunPaths;
  let checked: { ok: boolean; output: string };
  let finished: { ok: boolean; output: string };
  let loaded: LoadedTreeDeck;
  let located: LocatedTrees;
  let observations: Map<string, TreeObservation | string>;

  beforeAll(async () => {
    const read = await readAgentScenario(join(ROOT, "scenarios", "omnifocus-counts"));
    if (read.grading !== "count-keys") {
      throw new Error("omnifocus-counts must be graded by its count keys");
    }
    scenario = read;
    paths = await prepareRun(ROOT, scenario, join(await mkdtemp(join(tmpdir(), "liquideck-run-")), "run"), arm);
    checked = await pnpm(paths.project, ["run", "check"]);
    await mkdir(join(paths.project, "src", "sources"), { recursive: true });
    await writeFile(join(paths.project, "src", "sources", "omnifocus.ts"), SOURCES);
    await writeFile(join(paths.project, "src", "keys", keysFile), keys);
    await writeFile(join(paths.project, "src", "deck.ts"), DECK);
    finished = await pnpm(paths.project, ["run", "check"]);
    loaded = await loadTreeDeck(paths.project, join(paths.dir, "deck.mjs"));
    located = await locateTreeKeys(loaded, scenario);
    observations = await observeTreeQuestions(loaded, scenario, located);
  }, 300_000);

  it("prepares the arm's starter and deck-kit, and the starter's own check passes", () => {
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
    expect(await checkTreeKeys(loaded, scenario, located)).toEqual({
      check: "keys",
      ok: true,
      message: "keys: pastDue at 1,2 shows 3 and fires on a tap and a hold; dueToday at 1,3 shows 5 and fires on a tap and a hold; dueSoon at 1,4 shows 2 and fires on a tap and a hold.",
    });
  });

  it("scores right every answer written from the code and the contract", () => {
    const results = scoreTreeQuestions(scenario, located, observations, new Map(RIGHT.map((answer) => [answer.id, answer])));
    for (const result of results) {
      expect(result.observed?.shows, result.id).toEqual(RIGHT.find((answer) => answer.id === result.id)?.shows);
    }
    expect(accuracy(results)).toEqual({ right: 8, scored: 8, asked: 8, accuracy: 1 });
  });

  it("scores wrong a key read as lit at zero, and a stale mark missed", () => {
    const wrong = new Map(RIGHT.map((answer) => [answer.id, answer]));
    wrong.set("past-due-cleared", { ...RIGHT[7], id: "past-due-cleared", shows: ring(PAST_DUE, "0", "past due", true), fired: [], where: "" });
    wrong.set("due-today-failure", { id: "due-today-failure", shows: ring(DUE_TODAY, "5", "due today", true), fired: [], where: "" });
    expect(accuracy(scoreTreeQuestions(scenario, located, observations, wrong))).toEqual({ right: 6, scored: 8, asked: 8, accuracy: 6 / 8 });
  });

  it("scrutinizes the agent's lines and sets aside the form's openings and closings", async () => {
    const lines = await scrutinizedLines(paths.baseline, paths.project);
    const keyLines = lines.filter((line) => line.location.startsWith(`src/keys/${keysFile}:`)).map((line) => line.line.trim());
    expect(keyLines).toEqual([
      'type Field = "pastDue" | "dueToday" | "dueSoon";',
      "read: (view) => view.data(omnifocus),",
      ...(arm === "v2-jsx" ? ["color={color}", 'text={value === undefined ? "…" : String(value[field])}', "label={stale ? `${label} (stale)` : label}", "glow={(value?.[field] ?? 0) > 0 ? 1 : 0}"] : ["color: color,", 'text: value === undefined ? "…" : String(value[field]),', "label: stale ? `${label} (stale)` : label,", "glow: (value?.[field] ?? 0) > 0 ? 1 : 0,"]),
      "tap: openPerspective(perspective),",
      'export const pastDue = countKey("pastDue", "past due", "#ff3b30", "Past Due");',
      'export const dueToday = countKey("dueToday", "due today", "#ff9500", "Due Today");',
      'export const dueSoon = countKey("dueSoon", "due soon", "#ffcc00", "Due Soon");',
    ]);
  });
});
