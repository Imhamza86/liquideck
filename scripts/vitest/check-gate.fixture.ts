/** Exercise the gate with a build, a sibling reader and a real Vitest startup. */
import { spawnSync } from "node:child_process";
import { appendFileSync, existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";

/** The build output consumed by both Vitest and the sibling check. */
const DIST = "packages/probe/dist";
const SOURCE = "packages/probe/src/value.js";
/** A lock acquisition keeps its token even when its recorded process group changes. */
function buildLockToken(): string {
  const [owner] = readdirSync("temp/test-build.lock");
  const token = /^owner-\d+-(?:g\d+-)?(.+)$/.exec(owner ?? "")?.[1];
  if (token === undefined) {
    throw new Error("The gate has no recorded build lock acquisition.");
  }
  return token;
}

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

/** Substitute a phase that waits for the test's shutdown acknowledgement. */
async function holdForSignal(phase: string): Promise<boolean> {
  if (!existsSync(`hold-${phase}`)) {
    return false;
  }
  const markSignal = (signal: NodeJS.Signals) => { writeFileSync(`received-${signal}`, ""); };
  process.on("SIGINT", markSignal);
  process.on("SIGTERM", markSignal);
  writeFileSync("phase-ready", "");
  await waitFor("release-phase");
  return true;
}

switch (process.argv[2]) {
  case "build": {
    if (existsSync("verify-lock-continuity")) {
      writeFileSync("build-lock-token", buildLockToken());
    }
    if (await holdForSignal("build")) {
      break;
    }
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
    if (await holdForSignal("workspace")) {
      break;
    }
    writeFileSync("reader-ready", "");
    if (existsSync("verify-lock-continuity") && buildLockToken() !== readFileSync("build-lock-token", "utf8")) {
      throw new Error("The build and workspace reader had different lock acquisitions.");
    }
    if (existsSync("check-nested-gate")) {
      const nested = spawnSync(process.execPath, ["scripts/vitest/check-gate.ts"], { encoding: "utf8", timeout: 2_000 });
      if (nested.error !== undefined || nested.status !== 1 || !nested.stderr.includes("already running")) {
        throw new Error(`The nested gate did not refuse immediately: ${nested.stderr}`, { cause: nested.error });
      }
    }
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
      if (result.status === 0 && existsSync("edit-after-test")) {
        writeFileSync(SOURCE, "export const value = 'edited';\n");
      }
    } finally {
      writeFileSync("test-finished", "");
    }
    break;
  }
  default:
    throw new Error("Unknown check gate fixture command.");
}
