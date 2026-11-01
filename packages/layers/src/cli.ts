#!/usr/bin/env node
/**
 * The `liquideck-layers` command: check the user project in the current
 * directory against the layer convention.
 *
 * Usage: `liquideck-layers`
 *
 * Prints one line per violation (the file, the import as written, and what
 * the rule asks for) and exits non-zero when there is any; prints one line
 * and exits zero when the project keeps to the convention; exits 2 when the
 * directory is not a user project (no `src/`). A user project's
 * `check:layers` script is this command and nothing else: the rules live in
 * the framework, so the project carries no configuration for them.
 */

import { findLayerViolations, formatLayerViolation } from "./check.js";

if (process.argv.length > 2) {
  console.error("Usage: liquideck-layers\n  Checks the project in the current directory: src/buttons/, src/flows/, src/sources/ and src/layout.ts.");
  process.exit(2);
}

let violations;
try {
  violations = await findLayerViolations(process.cwd());
} catch (error: unknown) {
  console.error(`layers: ${error instanceof Error ? error.message : String(error)}`);
  process.exit(2);
}
if (violations.length === 0) {
  console.log("layers: every module under src/ is in its layer and no import crosses a layer rule.");
} else {
  for (const violation of violations) {
    console.error(`layers: ${formatLayerViolation(violation)}`);
  }
  console.error(`layers: ${String(violations.length)} violation(s).`);
  process.exitCode = 1;
}
