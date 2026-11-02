/**
 * Command-line entry point for the deck-kit structural check.
 *
 * Usage: `node scripts/deck-kit/check.ts`
 *
 * Reads the plugin under `deck-kit/` and the marketplace entry at the
 * workspace root, runs every structural check, runs the official validator
 * when the `claude` command is present (and says so when it is not), prints
 * one line per finding and exits non-zero on any failure.
 */
import { checkPlugin, formatReport, officialValidation, readPlugin } from "./deck-kit.ts";

const root = new URL("../../", import.meta.url).pathname;

const findings = checkPlugin(await readPlugin(root));
const official = await officialValidation(root);

for (const line of formatReport(findings, official)) {
  console.log(line);
}

if (findings.length === 0 && official.status !== "failed") {
  const skip = official.status === "skipped" ? " (official validator skipped, see above)" : "";
  console.log(`deck-kit: the plugin is structurally sound${skip}.`);
} else {
  console.error(`deck-kit: ${String(findings.length + (official.status === "failed" ? 1 : 0))} problem(s).`);
  process.exitCode = 1;
}
