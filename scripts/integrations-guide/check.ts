/**
 * Command-line entry point for the integrations guide check.
 *
 * Usage: `node scripts/integrations-guide/check.ts`
 *
 * Reads every entry under `deck-kit/integrations/`, verifies each route
 * table row is installable (npm registry, or the `PATH` on macOS) and that
 * no route is named in prose without a row, prints one line per finding and
 * exits non-zero on any failure. An unreachable registry is printed as a
 * skip and does not fail the check, so the rest of `pnpm run check` is not
 * held hostage to the network; it is never a silent pass.
 */
import { access, constants } from "node:fs/promises";
import { delimiter, join } from "node:path";

import { checkGuide, formatReport, npmRegistryLookup, readGuide } from "./integrations-guide.ts";

const root = new URL("../../", import.meta.url).pathname;
const guideDir = join(root, "deck-kit", "integrations");

/** Whether an executable of that name sits in any `PATH` directory. */
async function onPath(command: string): Promise<boolean> {
  for (const dir of (process.env["PATH"] ?? "").split(delimiter).filter((entry) => entry !== "")) {
    try {
      await access(join(dir, command), constants.X_OK);
      return true;
    } catch {
      // not in this directory
    }
  }
  return false;
}

const report = await checkGuide(await readGuide(guideDir), {
  platform: process.platform,
  registry: npmRegistryLookup(),
  command: onPath,
});

for (const line of formatReport(report)) {
  console.log(line);
}

const failed = report.verdicts.filter((verdict) => verdict.status === "failed").length;
const skipped = report.verdicts.filter((verdict) => verdict.status === "skipped").length;
const ok = report.rows.length > 0 && report.malformed.length === 0 && report.unlisted.length === 0 && failed === 0;

if (ok) {
  const skips = skipped === 0 ? "" : `, ${String(skipped)} skipped (see above)`;
  console.log(`integrations-guide: ${String(report.rows.length)} route(s) checked, every route is installable${skips}.`);
} else {
  console.error(`integrations-guide: ${String(report.malformed.length + report.unlisted.length + failed)} problem(s) in deck-kit/integrations.`);
  process.exitCode = 1;
}
