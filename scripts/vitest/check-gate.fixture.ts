/** Exercise the gate with a build, a sibling reader and a real Vitest startup. */
import { spawnSync } from "node:child_process";
import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";

/** The build output consumed by both Vitest and the sibling check. */
const DIST = "packages/probe/dist";
const SOURCE = "packages/probe/src/value.js";

/** Keep the sibling reader active across Vitest startup without a timing race. */
async function waitFor(path: string): Promise<void> {
  const deadline = Date.now() + 60_000;
  while (!existsSync(path)) {
    if (Date.now() >= deadline) {
      throw new Error(`Timed out waiting for ${path}.`);
    }
    await new Promise((done) => setTimeout(done, 10));
  }
}

switch (process.argv[2]) {
  case "build": {
    appendFileSync("builds", "built\n");
    const generation = readFileSync("builds", "utf8").trimEnd().split("\n").length;
    mkdirSync(DIST, { recursive: true });
    writeFileSync(`${DIST}/value.js`, `${readFileSync(SOURCE, "utf8")}\n// Build ${String(generation)}\n`);
    writeFileSync(`${DIST}/value.d.ts`, "export declare const value: string;\n");
    break;
  }
  case "packages": {
    // Model the standalone package check, which reruns the declaration rollup.
    appendFileSync("dist/value.d.ts", "// Rewritten by the package check\n");
    writeFileSync("../../package-lint-finished", "");
    writeFileSync("../../package-types-finished", "");
    break;
  }
  case "lint": {
    writeFileSync("../../package-lint-finished", "");
    break;
  }
  case "types": {
    readFileSync("dist/value.d.ts", "utf8");
    writeFileSync("../../package-types-finished", "");
    break;
  }
  case "workspace": {
    const output = readFileSync(`${DIST}/value.js`, "utf8");
    writeFileSync("reader-ready", "");
    await waitFor("test-finished");
    if (readFileSync(`${DIST}/value.js`, "utf8") !== output) {
      throw new Error("The workspace reader's JavaScript changed during the parallel checks.");
    }
    break;
  }
  case "test": {
    await waitFor("reader-ready");
    await waitFor("package-types-finished");
    if (existsSync("edit-before-test")) {
      writeFileSync(SOURCE, "export const value = 'edited';\n");
    }
    try {
      const result = spawnSync(process.execPath, ["node_modules/vitest/vitest.mjs", "run"], { stdio: "inherit" });
      if (result.error !== undefined) {
        throw result.error;
      }
      process.exitCode = result.status ?? 1;
    } finally {
      writeFileSync("test-finished", "");
    }
    break;
  }
  default:
    throw new Error("Unknown check gate fixture command.");
}
