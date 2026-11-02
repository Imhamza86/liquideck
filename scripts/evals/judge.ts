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
 */

import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";

import type { DeckLayout, KeyInput } from "@liquideck/core";
import { createHeadlessSurface } from "@liquideck/testing";

import { checkDiffInScope, checkLayers, checkProfile, checkTests, loadLayout, serializeDescription } from "../fixtures/checks.ts";
import { isRecord } from "../fixtures/scenario.ts";
import { changedPaths } from "../fixtures/workdir.ts";
import { ANSWERS_SCHEMA, accuracy, parseAnswers, questionSlot, scoreQuestion } from "./prediction.ts";
import type { Answer, QuestionResult } from "./prediction.ts";
import { readerArgs, readerReply, runClaude, sessionEnv } from "./claude.ts";
import type { RunPaths, RunRecord } from "./run-dir.ts";
import type { CheckVerdict, Results } from "./results.ts";
import type { AgentScenario } from "./scenario.ts";
import { locateKeys, observe, showsNumber, stringsIn, toKeyInput } from "./truth.ts";
import type { Located, Observation } from "./truth.ts";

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
export async function checkKeys(layout: DeckLayout, scenario: AgentScenario, located: Located): Promise<CheckVerdict> {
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

/**
 * Run the fixture runner's checks and the `keys` check on the finished
 * project. Every check runs whatever the others found.
 *
 * @param paths - The run.
 * @param scenario - The scenario.
 * @returns The layout, when it loads; the keys found; and every verdict.
 */
export async function judgeProject(paths: RunPaths, scenario: AgentScenario): Promise<{ layout: DeckLayout | undefined; located: Located | undefined; checks: CheckVerdict[] }> {
  const checks: CheckVerdict[] = [];
  checks.push(checkDiffInScope(await changedPaths(paths.baseline, paths.project), scenario.allowedPaths));
  checks.push(await checkLayers(paths.project));
  let layout: DeckLayout | undefined;
  let located: Located | undefined;
  try {
    layout = await loadLayout(paths.project, join(paths.dir, "layout.mjs"));
    located = await locateKeys(layout, scenario);
    checks.push(await checkKeys(layout, scenario, located));
  } catch (error: unknown) {
    checks.push({ check: "keys", ok: false, message: `keys: the layout could not be loaded: ${error instanceof Error ? error.message : String(error)}` });
  }
  checks.push(await checkProfile(paths.project, layout?.keys.map((placement) => placement.slot) ?? []));
  checks.push(await checkTests(paths.project));
  return { layout, located, checks };
}

/**
 * Deliver every question's events to the finished deck.
 *
 * @returns Each question's observation by id, or why it could not be made.
 */
export async function observeQuestions(layout: DeckLayout, scenario: AgentScenario, located: Located): Promise<Map<string, Observation | string>> {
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
export function scoreQuestions(scenario: AgentScenario, located: Located, observations: ReadonlyMap<string, Observation | string>, answers: ReadonlyMap<string, Answer>): QuestionResult[] {
  return scenario.questions.map((question) =>
    scoreQuestion(question, questionSlot(located, question), observations.get(question.id) ?? "not observed", answers.get(question.id)),
  );
}

/**
 * Dispatch the reader on the finished project, once, under the run's
 * reader configuration, on the scenario's model, and keep the prompt and
 * the reply in `reader/`.
 *
 * @returns The answers, and a line describing the dispatch for the results.
 * @throws Error when the dispatch fails or its reply is not in the answer form.
 */
export async function dispatchReader(paths: RunPaths, model: string, prompt: string): Promise<{ answers: Map<string, Answer>; dispatch: string }> {
  await mkdir(paths.reader, { recursive: true });
  await writeFile(join(paths.reader, "prompt.md"), prompt);
  const output = await runClaude(readerArgs(paths, model, ANSWERS_SCHEMA), { cwd: paths.project, env: sessionEnv(paths.readerConfig), input: prompt });
  await writeFile(join(paths.reader, "result.json"), output.stdout);
  if (output.code !== 0) {
    throw new Error(`the reader's dispatch exited ${String(output.code)}:\n${output.stderr || output.stdout}`);
  }
  const { reply, result } = readerReply(output.stdout);
  const usage = result["modelUsage"];
  const models = Object.keys(isRecord(usage) ? usage : {}).join(", ");
  const cost = typeof result["total_cost_usd"] === "number" ? result["total_cost_usd"].toFixed(2) : "?";
  return { answers: parseAnswers(reply), dispatch: `deck-kit:reader, session ${String(result["session_id"])}, model ${models}, US$${cost}` };
}

/** Read answers a person or a test supplied in the reader's answer form. */
export async function suppliedAnswers(file: string): Promise<Map<string, Answer>> {
  return parseAnswers(JSON.parse(await readFile(file, "utf8")));
}

/**
 * The results with the runner's parts filled: the run's facts from its
 * record, the checks, and the prediction. The hand-scored parts are kept as
 * they are.
 */
export function fillResults(results: Results, record: RunRecord, checks: readonly CheckVerdict[], questions: readonly QuestionResult[], dispatch: string): Results {
  const score = accuracy(questions);
  const sum = (pick: (turn: RunRecord["turns"][number]) => number): number => record.turns.reduce((total, turn) => total + pick(turn), 0);
  const firstTurn = record.turns[0];
  const lastTurn = record.turns.at(-1);
  return {
    ...results,
    run: {
      date: firstTurn === undefined ? null : firstTurn.startedAt.slice(0, 10),
      claudeCodeVersion: record.claudeCodeVersion ?? null,
      model: record.model ?? null,
      userTurns: record.turns.length,
      modelTurns: sum((turn) => turn.modelTurns),
      wallClockMinutes: Math.round(sum((turn) => turn.durationMs) / 60_000),
      // Each turn records the session's running total, so the run's cost is the last one, never a sum.
      costUsd: lastTurn === undefined ? null : Math.round(lastTurn.costUsd * 100) / 100,
      commit: record.commit,
    },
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

