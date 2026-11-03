/**
 * Command-line entry point for an eval run's prepare step.
 *
 * Usage: `node scripts/evals/prepare.ts <scenario> <run-name> --arm <arm> [--into <dir>]`
 *
 * Prepares `<dir>/<run-name>` (by default under the system's temporary
 * directory, never inside this repository) for one run of the agent-driven
 * scenario on an arm (`today`, `v2-jsx` or `v2-objects`; see `arms.ts`):
 * the framework packed, the arm's fixture as a standalone installed
 * project, its baseline, the arm's deck-kit, and empty configuration
 * directories for the agent and the reader. Prints the run directory and
 * the next command. The arm is never assumed, since a run on the wrong arm
 * compares with nothing. The workspace must be built first
 * (`pnpm run build`).
 */
import { join } from "node:path";
import { parseArgs } from "node:util";

import { ARMS, isArm } from "./arms.ts";
import { DEFAULT_RUNS_DIR, prepareRun } from "./run-dir.ts";
import { readAgentScenario } from "./scenario.ts";

const root = new URL("../../", import.meta.url).pathname;
const { values, positionals } = parseArgs({ allowPositionals: true, options: { into: { type: "string" }, arm: { type: "string" } } });
const [scenarioName, runName] = positionals;

if (scenarioName === undefined || runName === undefined || runName.includes("/") || !isArm(values.arm)) {
  console.error(`usage: node scripts/evals/prepare.ts <scenario> <run-name> --arm <${ARMS.join("|")}> [--into <dir>]`);
  process.exitCode = 2;
} else {
  const scenario = await readAgentScenario(join(root, "scenarios", scenarioName));
  const paths = await prepareRun(root, scenario, join(values.into ?? DEFAULT_RUNS_DIR, runName), values.arm);
  console.log(`prepared ${paths.dir} for ${scenario.name} on the ${values.arm} arm`);
  console.log(`the agent works in ${paths.project}`);
  console.log(`next: node scripts/evals/turn.ts ${paths.dir} --sentence 1`);
}
