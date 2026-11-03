/**
 * Command-line entry point for correcting the label of a run prepared under
 * another scenario.
 *
 * Usage: `node scripts/evals/relabel.ts <run-dir> <scenario> --arm <arm> --reason "<why>"`
 *
 * A run is scored as the scenario and arm its `run.json` names. A run driven
 * as one scenario but prepared under another (prepared before its scenario
 * existed) is relabelled here, and only when its turns were the scenario's
 * sentences and its project the arm's fixture (see `relabelRecord`). Only
 * `run.json` changes; the record keeps what it was labelled before, and why.
 * The project, its baseline and the transcript are left as they are.
 */
import { join } from "node:path";
import { parseArgs } from "node:util";

import { ARMS, isArm } from "./arms.ts";
import { readRunRecord, relabelRecord, runPaths, writeRunRecord } from "./run-dir.ts";
import { readAgentScenario } from "./scenario.ts";

const root = new URL("../../", import.meta.url).pathname;
const { values, positionals } = parseArgs({ allowPositionals: true, options: { arm: { type: "string" }, reason: { type: "string" } } });
const [dir, scenarioName] = positionals;

if (dir === undefined || scenarioName === undefined || values.reason === undefined || !isArm(values.arm)) {
  console.error(`usage: node scripts/evals/relabel.ts <run-dir> <scenario> --arm <${ARMS.join("|")}> --reason "<why>"`);
  process.exitCode = 2;
} else {
  const paths = runPaths(dir);
  const record = await readRunRecord(paths);
  const relabelled = relabelRecord(record, await readAgentScenario(join(root, "scenarios", scenarioName)), values.arm, values.reason, new Date().toISOString());
  await writeRunRecord(paths, relabelled);
  console.log(`relabelled ${dir} from ${record.scenario} on the ${record.arm} arm to ${relabelled.scenario} on the ${relabelled.arm} arm`);
}
