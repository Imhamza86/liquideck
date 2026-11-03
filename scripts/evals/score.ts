/**
 * Command-line entry point for judging a finished run.
 *
 * Usage: `node scripts/evals/score.ts <run-dir> <results-file> [--answers <file>] [--grades <file>]`
 *
 * Runs the checks on the project the agent left, on the arm the run was on,
 * and fills the results file's mechanical parts, keeping its hand-scored
 * ones:
 *
 * - **count-keys**: observes every prediction question (on today's arm on
 *   the headless deck and the simulator, on a v2 arm on the test deck),
 *   dispatches the reader once, or reads its answers from `--answers` in the
 *   reader's answer form, and scores each answer.
 * - **whole-deck**: dispatches the reader once on the reading test, or reads
 *   its answers from `--answers`, and records them; with `--grades`, totals
 *   the grades file a grader wrote by the scenario's grading protocol into
 *   the delivered count and the reading test's score. Run it again with
 *   `--grades` (and the recorded answers) once the grades are written.
 *
 * The reader's dispatch is a model call under the run's reader
 * configuration, so the shell must hold a credential (see `claude.ts`).
 */
import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { parseArgs } from "node:util";

import {
  askReader,
  deliveredEvents,
  deliveredTreeEvents,
  dispatchReader,
  fillResults,
  fillWholeDeck,
  judgeProject,
  observeQuestions,
  observeTreeQuestions,
  scoreQuestions,
  scoreTreeQuestions,
  suppliedReply,
} from "./judge.ts";
import { ANSWERS_SCHEMA, parseAnswers, readerPrompt } from "./prediction.ts";
import { emptyResults, resultsProblems } from "./results.ts";
import type { CountKeysResults, Results, WholeDeckResults } from "./results.ts";
import { readRunRecord, runPaths } from "./run-dir.ts";
import { readAgentScenario } from "./scenario.ts";
import { TREE_ANSWERS_SCHEMA, parseTreeAnswers, treeReaderPrompt } from "./tree-prediction.ts";
import { READING_ANSWERS_SCHEMA, parseReadingAnswers, readInstruments, readingPrompt, totalGrades } from "./whole-deck.ts";

const root = new URL("../../", import.meta.url).pathname;
const { values, positionals } = parseArgs({ allowPositionals: true, options: { answers: { type: "string" }, grades: { type: "string" } } });
const [dir, resultsFile] = positionals;

/** The reader's reply: dispatched once, or supplied from a file. */
async function reply(prompt: () => string, schema: unknown, model: string, paths: ReturnType<typeof runPaths>): Promise<{ reply: unknown; dispatch: string }> {
  return values.answers === undefined ? dispatchReader(paths, model, prompt(), schema) : { reply: await suppliedReply(values.answers), dispatch: `answers supplied from ${values.answers}` };
}

if (dir === undefined || resultsFile === undefined) {
  console.error("usage: node scripts/evals/score.ts <run-dir> <results-file> [--answers <file>] [--grades <file>]");
  process.exitCode = 2;
} else {
  const paths = runPaths(dir);
  const record = await readRunRecord(paths);
  const scenario = await readAgentScenario(join(root, "scenarios", record.scenario));
  const results = JSON.parse(await readFile(resultsFile, "utf8").catch(() => JSON.stringify(emptyResults(scenario, record.arm)))) as Results;
  const problems = resultsProblems(results, scenario);
  if (problems.length > 0) {
    throw new Error(`${resultsFile} is not a results file of ${scenario.name}:\n${problems.join("\n")}`);
  }
  if (results.arm !== record.arm) {
    throw new Error(`${resultsFile} is of a run on the ${results.arm} arm, and ${dir} was run on the ${record.arm} arm.`);
  }

  const { deck, checks } = await judgeProject(paths, scenario, record.arm);
  for (const check of checks) {
    console.log(`  ${check.ok ? "ok  " : "FAIL"}  ${check.message}`);
  }

  if (scenario.grading === "whole-deck") {
    const instruments = await readInstruments(scenario);
    const reading =
      values.answers === undefined && values.grades !== undefined
        ? undefined
        : await reply(() => readingPrompt(instruments.questions), READING_ANSWERS_SCHEMA, scenario.model, paths).then(({ reply: answers, dispatch }) => ({ answers: parseReadingAnswers(answers), dispatch }));
    const totals = values.grades === undefined ? undefined : totalGrades(JSON.parse(await readFile(values.grades, "utf8")), values.grades, instruments);
    const filled = fillWholeDeck(results as WholeDeckResults, record, checks, reading, totals);
    await writeFile(resultsFile, `${JSON.stringify(filled, null, 2)}\n`);
    console.log(
      `reading test: ${String(filled.readingTest.answers.length)} answer(s) recorded; delivered: ${filled.delivered.delivered === null ? "not graded yet" : `${String(filled.delivered.delivered)} of ${String(filled.delivered.items)}`}; results written to ${resultsFile}`,
    );
  } else if (deck?.located === undefined) {
    throw new Error("the deck did not load, so no question can be observed.");
  } else {
    const filled =
      deck.surface === "frames"
        ? await (async (layout, located) => {
            const observations = await observeQuestions(layout, scenario, located);
            const delivered = deliveredEvents(observations);
            const { reply: answers, dispatch } = await askReader(delivered.size, () => reply(() => readerPrompt(scenario, located, delivered), ANSWERS_SCHEMA, scenario.model, paths));
            return fillResults(results as CountKeysResults, record, checks, scoreQuestions(scenario, located, observations, parseAnswers(answers)), dispatch);
          })(deck.layout, deck.located)
        : await (async (loaded, located) => {
            const observations = await observeTreeQuestions(loaded, scenario, located);
            const delivered = deliveredTreeEvents(observations);
            const { reply: answers, dispatch } = await askReader(delivered.size, () => reply(() => treeReaderPrompt(scenario, located, delivered), TREE_ANSWERS_SCHEMA, scenario.model, paths));
            return fillResults(results as CountKeysResults, record, checks, scoreTreeQuestions(scenario, located, observations, parseTreeAnswers(answers)), dispatch);
          })(deck.loaded, deck.located);
    await writeFile(resultsFile, `${JSON.stringify(filled, null, 2)}\n`);
    for (const question of filled.prediction.questions) {
      console.log(`  ${question.right === true ? "right" : question.right === false ? "WRONG" : "unscored"}  ${question.id}${question.note === null ? "" : ` (${question.note})`}`);
    }
    console.log(`prediction: ${String(filled.prediction.right)} of ${String(filled.prediction.scored)} right; results written to ${resultsFile}`);
  }
}
