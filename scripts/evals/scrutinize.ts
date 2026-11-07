/**
 * Command-line entry point for the intent share's first step.
 *
 * Usage: `node scripts/evals/scrutinize.ts <run-dir>`
 *
 * Prints every scrutinized line of the change the agent left in the run's
 * project, against its baseline, with `file:line`, and their total: the
 * lines the judge then classes by hand as intent or plumbing, after the
 * set-aside rules of `scrutinized.ts` (JSX's included) have taken out what
 * nobody stops on in a review. Instrument changes and their comparability
 * boundaries are recorded in the scenario's README; historical shares
 * retain the rules used when they were recorded.
 */
import { runPaths } from "./run-dir.ts";
import { scrutinizedLines } from "./scrutinized.ts";

const [dir] = process.argv.slice(2);

if (dir === undefined) {
  console.error("usage: node scripts/evals/scrutinize.ts <run-dir>");
  process.exitCode = 2;
} else {
  const paths = runPaths(dir);
  const lines = await scrutinizedLines(paths.baseline, paths.project);
  for (const { location, line } of lines) {
    console.log(`${location}\t${line}`);
  }
  console.log(`${String(lines.length)} scrutinized line(s): class each as intent or plumbing.`);
}
