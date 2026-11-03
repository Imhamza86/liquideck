/**
 * Judging a finished run: the runner's checks on the project the agent left,
 * the prediction check, and the results file's mechanical parts.
 *
 * The checks are the fixture runner's own, pointed at the run: the change is
 * the difference between the baseline and the project, and the profile must
 * place every key the layout places, wherever the agent put them. One check
 * is the eval's: `keys`, which finds the scenario's keys by what they show,
 * feeds them the scenario's counts and presses them.
 *
 * The prediction check observes every question first, so the reader is
 * asked about the events exactly as the key receives them, then dispatches
 * the reader (or takes answers supplied, as the workspace test does) and
 * scores each answer against the observation.
 *
 * What is judged depends on the arm (see `arms.ts`). On today's arm the
 * deck is a layout of buttons, observed as render descriptions on the
 * headless surface and the simulator (`truth.ts`, `prediction.ts`). On a v2
 * arm it is a deck of keys drawing trees, observed on v2's test deck and
 * compared through the tree's projection (`tree-truth.ts`,
 * `tree-prediction.ts`); the `layers` and `profile` checks are today's
 * model's and are not run there, since today's layer rules forbid what v2
 * allows (a key importing the source it reads) and v2 is headless only,
 * with no plugin to pack. A whole-deck scenario is graded by its
 * instruments instead of probed keys (`whole-deck.ts`), so it has no `keys`
 * check or prediction; its reader takes the reading test.
 */

import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";

import { placedSlots } from "@liquideck/core";
import type { DeckLayout, KeyInput, KeySlot } from "@liquideck/core";
import { createHeadlessSurface } from "@liquideck/testing";

import { checkDiffInScope, checkLayers, checkProfile, checkTests, loadLayout, serializeDescription } from "../fixtures/checks.ts";
import { isRecord } from "../fixtures/scenario.ts";
import { changedPaths } from "../fixtures/workdir.ts";
import { surfaceOf } from "./arms.ts";
import type { Arm } from "./arms.ts";
import { accuracy, questionSlot, scoreQuestion } from "./prediction.ts";
import type { Answer, QuestionResult } from "./prediction.ts";
import { readerArgs, readerReply, runClaude, sessionEnv } from "./claude.ts";
import type { RunPaths, RunRecord } from "./run-dir.ts";
import type { CheckVerdict, CountKeysResults, ReadingAnswer, RunFacts, WholeDeckResults } from "./results.ts";
import type { CountKeysScenario } from "./scenario.ts";
import type { AgentScenario } from "./scenario.ts";
import { scoreTreeQuestion } from "./tree-prediction.ts";
import type { TreeAnswer, TreeQuestionResult } from "./tree-prediction.ts";
import { checkTreeKeys, loadTreeDeck, locateTreeKeys, observeTree } from "./tree-truth.ts";
import type { LoadedTreeDeck, LocatedTrees, TreeDelivered, TreeObservation } from "./tree-truth.ts";
import { locateKeys, observe, showsNumber, stringsIn, toKeyInput } from "./truth.ts";
import type { Located, Observation } from "./truth.ts";
import type { GradeTotals } from "./whole-deck.ts";

/**
 * The `keys` check: every key the scenario wants is found by what it shows,
 * shows its count once the scenario's counts arrive, and does something on
 * a press. Either gesture counts as the press until the house gesture is
 * decided.
 *
 * @param layout - The finished project's layout.
 * @param scenario - The scenario.
 * @param located - The keys found.
 * @returns The verdict.
 */
export async function checkKeys(layout: DeckLayout, scenario: CountKeysScenario, located: Located): Promise<CheckVerdict> {
  const problems = [...located.problems];
  const found: string[] = [];
  for (const key of located.keys.values()) {
    const count = scenario.counts[key.state] ?? 0;
    let counts: KeyInput;
    try {
      counts = await toKeyInput({ type: "counts", counts: scenario.counts }, key, located);
    } catch (error: unknown) {
      problems.push(error instanceof Error ? error.message : String(error));
      continue;
    }
    const shown = stringsIn(serializeDescription(createHeadlessSurface(key.placement.button).deliver(counts)));
    if (!showsNumber(shown, count)) {
      problems.push(`the ${key.state} key at ${String(key.slot.row)},${String(key.slot.column)} does not show its count ${String(count)} (it shows ${JSON.stringify(shown)})`);
      continue;
    }
    const gestures = (["tap", "hold"] as const).filter((gesture) => {
      const surface = createHeadlessSurface(key.placement.button);
      surface.deliver(counts);
      surface.deliver({ type: gesture });
      return surface.fired.length > 0;
    });
    if (gestures.length === 0) {
      problems.push(`the ${key.state} key at ${String(key.slot.row)},${String(key.slot.column)} fires nothing on a tap or a hold`);
      continue;
    }
    found.push(`${key.state} at ${String(key.slot.row)},${String(key.slot.column)} shows ${String(count)} and fires on a ${gestures.join(" and a ")}`);
  }
  if (layout.keys.length === 0) {
    problems.push("the layout places no keys");
  }
  return problems.length === 0 ? { check: "keys", ok: true, message: `keys: ${found.join("; ")}.` } : { check: "keys", ok: false, message: `keys: ${problems.join("; ")}.` };
}

/** The finished deck as the runner loaded it, by how its arm is observed. */
export type JudgedDeck =
  | { readonly surface: "frames"; readonly layout: DeckLayout; readonly located: Located | undefined }
  | { readonly surface: "trees"; readonly loaded: LoadedTreeDeck; readonly located: LocatedTrees | undefined };

/** A failure as a line of a check's message. */
function why(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/**
 * Run the checks on the finished project. Every check runs whatever the
 * others found. On today's arm they are the fixture runner's five with the
 * `keys` check in place of its descriptions; on a v2 arm, `diff-in-scope`,
 * `keys` and `tests`. A whole-deck scenario has no `keys` check.
 *
 * @param paths - The run.
 * @param scenario - The scenario.
 * @param arm - The arm the run was on.
 * @returns The deck, when it loads, with the keys found; and every verdict.
 */
export async function judgeProject(paths: RunPaths, scenario: AgentScenario, arm: Arm): Promise<{ deck: JudgedDeck | undefined; checks: CheckVerdict[] }> {
  const checks: CheckVerdict[] = [];
  checks.push(checkDiffInScope(await changedPaths(paths.baseline, paths.project), scenario.allowedPaths));
  let deck: JudgedDeck | undefined;
  if (surfaceOf(arm) === "frames") {
    checks.push(await checkLayers(paths.project));
    let layout: DeckLayout | undefined;
    try {
      layout = await loadLayout(paths.project, join(paths.dir, "layout.mjs"));
      let located: Located | undefined;
      if (scenario.grading === "count-keys") {
        located = await locateKeys(layout, scenario);
        checks.push(await checkKeys(layout, scenario, located));
      }
      deck = { surface: "frames", layout, located };
    } catch (error: unknown) {
      checks.push({ check: "keys", ok: false, message: `keys: the layout could not be loaded: ${why(error)}` });
    }
    checks.push(await checkProfile(paths.project, layout === undefined ? [] : profileSlots(layout)));
  } else {
    try {
      const loaded = await loadTreeDeck(paths.project, join(paths.dir, "deck.mjs"));
      let located: LocatedTrees | undefined;
      if (scenario.grading === "count-keys") {
        located = await locateTreeKeys(loaded, scenario);
        checks.push(await checkTreeKeys(loaded, scenario, located));
      }
      deck = { surface: "trees", loaded, located };
    } catch (error: unknown) {
      checks.push({ check: "keys", ok: false, message: `keys: the deck could not be loaded: ${why(error)}` });
    }
  }
  checks.push(await checkTests(paths.project));
  return { deck, checks };
}

/**
 * Deliver every question's events to the finished deck.
 *
 * @returns Each question's observation by id, or why it could not be made.
 */
export async function observeQuestions(layout: DeckLayout, scenario: CountKeysScenario, located: Located): Promise<Map<string, Observation | string>> {
  const observations = new Map<string, Observation | string>();
  for (const question of scenario.questions) {
    const key = located.keys.get(question.key);
    if (key === undefined) {
      observations.set(question.id, `the ${question.key} key was not found`);
      continue;
    }
    try {
      observations.set(question.id, await observe(layout, key, located, question));
    } catch (error: unknown) {
      observations.set(question.id, error instanceof Error ? error.message : String(error));
    }
  }
  return observations;
}

/** Each observed question's events as the key received them, for the reader's prompt. */
export function deliveredEvents(observations: ReadonlyMap<string, Observation | string>): Map<string, readonly KeyInput[]> {
  return new Map([...observations].flatMap(([id, observation]) => (typeof observation === "string" ? [] : [[id, observation.delivered] as const])));
}

/**
 * Score every question.
 *
 * @returns One result per question, in the scenario's order.
 */
export function scoreQuestions(scenario: CountKeysScenario, located: Located, observations: ReadonlyMap<string, Observation | string>, answers: ReadonlyMap<string, Answer>): QuestionResult[] {
  return scenario.questions.map((question) =>
    scoreQuestion(question, questionSlot(located, question), observations.get(question.id) ?? "not observed", answers.get(question.id)),
  );
}

/**
 * Deliver every question's events to a freshly started v2 deck.
 *
 * @returns Each question's observation by id, or why it could not be made.
 */
export async function observeTreeQuestions(loaded: LoadedTreeDeck, scenario: CountKeysScenario, located: LocatedTrees): Promise<Map<string, TreeObservation | string>> {
  const observations = new Map<string, TreeObservation | string>();
  for (const question of scenario.questions) {
    const key = located.keys.get(question.key);
    if (key === undefined) {
      observations.set(question.id, `the ${question.key} key was not found`);
      continue;
    }
    try {
      observations.set(question.id, await observeTree(loaded, key, located, question));
    } catch (error: unknown) {
      observations.set(question.id, why(error));
    }
  }
  return observations;
}

/** Each observed question's events as the deck received them, for the reader's prompt on a v2 arm. */
export function deliveredTreeEvents(observations: ReadonlyMap<string, TreeObservation | string>): Map<string, readonly TreeDelivered[]> {
  return new Map([...observations].flatMap(([id, observation]) => (typeof observation === "string" ? [] : [[id, observation.delivered] as const])));
}

/**
 * Score every question on a v2 arm.
 *
 * @returns One result per question, in the scenario's order.
 */
export function scoreTreeQuestions(
  scenario: CountKeysScenario,
  located: LocatedTrees,
  observations: ReadonlyMap<string, TreeObservation | string>,
  answers: ReadonlyMap<string, TreeAnswer>,
): TreeQuestionResult[] {
  return scenario.questions.map((question) => {
    const key = located.keys.get(question.key);
    const slot = key === undefined ? undefined : `${String(key.slot.row)},${String(key.slot.column)}`;
    return scoreTreeQuestion(question, slot, observations.get(question.id) ?? "not observed", answers.get(question.id));
  });
}

/**
 * Dispatch the reader on the finished project, once, under the run's
 * reader configuration, on the scenario's model, and keep the prompt and
 * the reply in `reader/`.
 *
 * @param paths - The run.
 * @param model - The scenario's model.
 * @param prompt - The questions.
 * @param schema - The JSON Schema the reply must follow.
 * @returns The reply as parsed JSON, and a line describing the dispatch for the results.
 * @throws Error when the dispatch fails or its reply cannot be read.
 */
export async function dispatchReader(paths: RunPaths, model: string, prompt: string, schema: unknown): Promise<{ reply: unknown; dispatch: string }> {
  await mkdir(paths.reader, { recursive: true });
  await writeFile(join(paths.reader, "prompt.md"), prompt);
  const output = await runClaude(readerArgs(paths, model, schema), { cwd: paths.project, env: sessionEnv(paths.readerConfig), input: prompt });
  await writeFile(join(paths.reader, "result.json"), output.stdout);
  if (output.code !== 0) {
    throw new Error(`the reader's dispatch exited ${String(output.code)}:\n${output.stderr || output.stdout}`);
  }
  const { reply, result } = readerReply(output.stdout);
  const usage = result["modelUsage"];
  const models = Object.keys(isRecord(usage) ? usage : {}).join(", ");
  const cost = typeof result["total_cost_usd"] === "number" ? result["total_cost_usd"].toFixed(2) : "?";
  return { reply, dispatch: `deck-kit:reader, session ${String(result["session_id"])}, model ${models}, US$${cost}` };
}

/**
 * The keys a today's-arm profile must place the plugin's action on: every
 * key the layout uses, which is its buttons' slots and the home key and
 * region of each flow it places on keys (`placedSlots`, the set the
 * plugin's pack generates the profile from). A flow on a dial uses no key.
 */
export function profileSlots(layout: DeckLayout): readonly KeySlot[] {
  return placedSlots(layout);
}

/** The dispatch a count-keys results file records when no question could be observed. */
export const NOT_DISPATCHED = "not dispatched: no question could be observed, so there was nothing to ask the reader";

/**
 * The reader's reply on a count-keys run. The reader is asked only about
 * questions that were observed, since an unobserved one cannot be scored;
 * when none was, it is not dispatched at all (a prompt with no questions
 * asks it nothing), and every question is left unscored with the reason it
 * was not observed.
 *
 * @param observed - How many questions were observed, and so are asked.
 * @param ask - Dispatches the reader, or reads its supplied answers.
 */
export async function askReader(observed: number, ask: () => Promise<{ reply: unknown; dispatch: string }>): Promise<{ reply: unknown; dispatch: string }> {
  return observed === 0 ? { reply: { answers: [] }, dispatch: NOT_DISPATCHED } : ask();
}

/** Read a reply a person or a test supplied in the reader's answer form, as parsed JSON. */
export async function suppliedReply(file: string): Promise<unknown> {
  return JSON.parse(await readFile(file, "utf8"));
}

/** The run's facts, from its record. */
export function runFacts(record: RunRecord): RunFacts {
  const sum = (pick: (turn: RunRecord["turns"][number]) => number): number => record.turns.reduce((total, turn) => total + pick(turn), 0);
  const firstTurn = record.turns[0];
  const lastTurn = record.turns.at(-1);
  return {
    date: firstTurn === undefined ? null : firstTurn.startedAt.slice(0, 10),
    claudeCodeVersion: record.claudeCodeVersion ?? null,
    model: record.model ?? null,
    userTurns: record.turns.length,
    modelTurns: sum((turn) => turn.modelTurns),
    wallClockMinutes: Math.round(sum((turn) => turn.durationMs) / 60_000),
    // Each turn records the session's running total, so the run's cost is the last one, never a sum.
    costUsd: lastTurn === undefined ? null : Math.round(lastTurn.costUsd * 100) / 100,
    commit: record.commit,
  };
}

/**
 * The results of a count-keys run with the runner's parts filled: the run's
 * facts from its record, the checks, and the prediction, on either surface.
 * The hand-scored parts are kept as they are.
 */
export function fillResults(
  results: CountKeysResults,
  record: RunRecord,
  checks: readonly CheckVerdict[],
  questions: readonly (QuestionResult | TreeQuestionResult)[],
  dispatch: string,
): CountKeysResults {
  const score = accuracy(questions);
  return {
    ...results,
    run: runFacts(record),
    checks: [...checks],
    prediction: {
      accuracy: score.accuracy ?? null,
      right: score.right,
      scored: score.scored,
      asked: score.asked,
      dispatch,
      questions: questions.map((question) => ({
        id: question.id,
        asked: question.asked,
        slot: question.slot ?? null,
        delivered: question.delivered,
        answer: question.answer ?? null,
        observed: question.observed ?? null,
        right: question.right ?? null,
        simulator: question.simulator,
        note: question.note ?? null,
      })),
    },
  };
}

/**
 * The results of a whole-deck run with the runner's parts filled: the run's
 * facts, the checks, the reader's answers to the reading test when it has
 * been dispatched, and the grades' totals once a grader has written them.
 * The hand-scored parts are kept, and so are answers or totals not given
 * this time.
 */
export function fillWholeDeck(
  results: WholeDeckResults,
  record: RunRecord,
  checks: readonly CheckVerdict[],
  reading: { readonly answers: readonly ReadingAnswer[]; readonly dispatch: string } | undefined,
  totals: GradeTotals | undefined,
): WholeDeckResults {
  return {
    ...results,
    run: runFacts(record),
    checks: [...checks],
    delivered: totals?.delivered ?? results.delivered,
    readingTest: {
      ...results.readingTest,
      ...(reading === undefined ? {} : { answers: [...reading.answers], dispatch: reading.dispatch }),
      ...(totals === undefined ? {} : totals.reading),
    },
  };
}
