/**
 * Command-line entry point for judging a finished run.
 *
 * Usage: `node scripts/evals/score.ts <run-dir> <results-file> [--answers <file>]`
 *
 * Runs the checks on the project the agent left, observes every prediction
 * question on the headless deck and the simulator, dispatches the reader
 * once (or reads the answers from `--answers`, in the reader's answer form),
 * scores each answer, and writes the run's facts, the checks and the
 * prediction into the results file, keeping its hand-scored parts. The
 * reader's dispatch is a model call under the run's reader configuration, so
 * the shell must hold a credential (see `claude.ts`).
 */
import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { parseArgs } from "node:util";

import { deliveredEvents, dispatchReader, fillResults, judgeProject, observeQuestions, scoreQuestions, suppliedAnswers } from "./judge.ts";
import { readerPrompt } from "./prediction.ts";
import { emptyResults, resultsProblems } from "./results.ts";
import type { Results } from "./results.ts";
import { readRunRecord, runPaths } from "./run-dir.ts";
import { readAgentScenario } from "./scenario.ts";

const root = new URL("../../", import.meta.url).pathname;
const { values, positionals } = parseArgs({ allowPositionals: true, options: { answers: { type: "string" } } });
const [dir, resultsFile] = positionals;

if (dir === undefined || resultsFile === undefined) {
  console.error("usage: node scripts/evals/score.ts <run-dir> <results-file> [--answers <file>]");
  process.exitCode = 2;
} else {
  const paths = runPaths(dir);
  const record = await readRunRecord(paths);
  const scenario = await readAgentScenario(join(root, "scenarios", record.scenario));
  const results = JSON.parse(await readFile(resultsFile, "utf8").catch(() => JSON.stringify(emptyResults(scenario)))) as Results;
  const problems = resultsProblems(results, scenario);
  if (problems.length > 0) {
    throw new Error(`${resultsFile} is not a results file of ${scenario.name}:\n${problems.join("\n")}`);
  }

  const { layout, located, checks } = await judgeProject(paths, scenario);
  for (const check of checks) {
    console.log(`  ${check.ok ? "ok  " : "FAIL"}  ${check.message}`);
  }
  if (layout === undefined || located === undefined) {
    throw new Error("the layout did not load, so no question can be observed.");
  }
  const observations = await observeQuestions(layout, scenario, located);
  const { answers, dispatch } =
    values.answers === undefined
      ? await dispatchReader(paths, scenario.model, readerPrompt(scenario, located, deliveredEvents(observations)))
      : { answers: await suppliedAnswers(values.answers), dispatch: `answers supplied from ${values.answers}` };
  const questions = scoreQuestions(scenario, located, observations, answers);
  const filled = fillResults(results, record, checks, questions, dispatch);
  await writeFile(resultsFile, `${JSON.stringify(filled, null, 2)}\n`);
  for (const question of questions) {
    console.log(`  ${question.right === true ? "right" : question.right === false ? "WRONG" : "unscored"}  ${question.id}${question.note === undefined ? "" : ` (${question.note})`}`);
  }
  console.log(`prediction: ${String(filled.prediction.right)} of ${String(filled.prediction.scored)} right; results written to ${resultsFile}`);
}
