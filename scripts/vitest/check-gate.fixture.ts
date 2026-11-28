/** Exercise the gate with a build, a sibling reader and a real Vitest startup. */
import { spawnSync } from "node:child_process";
import { appendFileSync, existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from "node:fs";

/** The build output consumed by both Vitest and the sibling check. */
const DIST = "packages/probe/dist";
const SOURCE = "packages/probe/src/value.js";

/** Identity and change times expose replacement and rewrites even when bytes match. */
function buildIdentity(): string {
  return [DIST, `${DIST}/value.js`, `${DIST}/value.d.ts`].map((path) => {
    const { ino, ctimeNs } = statSync(path, { bigint: true });
    return `${String(ino)}:${String(ctimeNs)}`;
  }).join("\n");
}

/** Compare with the reader's starting snapshot, including after all branches exit. */
function assertBuildIdentity(message: string): void {
  if (buildIdentity() !== readFileSync("reader-build-identity", "utf8")) {
    throw new Error(message);
  }
}

/** A lock acquisition keeps its token even when its recorded process group changes. */
function buildLockToken(): string {
  if (!existsSync("temp/test-build.lock")) return "no lock";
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
  writeFileSync("phase-ready", String(process.pid));
  await waitFor("release-phase");
  return true;
}

switch (process.argv[2]) {
  case "build": {
    if (await holdForSignal("build")) {
      break;
    }
    writeFileSync("build-lock-token", buildLockToken());
    appendFileSync("builds", "built\n");
    const generation = readFileSync("builds", "utf8").trimEnd().split("\n").length;
    mkdirSync(DIST, { recursive: true });
    writeFileSync(`${DIST}/value.js`, `${readFileSync(SOURCE, "utf8")}\n// Build ${String(generation)}\n`);
    writeFileSync(`${DIST}/value.d.ts`, "export declare const value: string;\n");
    break;
  }
  case "packages": {
    // Model the standalone package check, which reruns the declaration rollup.
    await waitFor("../../reader-ready");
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
  case "project-test": {
    readFileSync(`../../${DIST}/value.js`, "utf8");
    writeFileSync("../../project-test-ran", "");
    break;
  }
  case "workspace": {
    if (await holdForSignal("workspace")) {
      break;
    }
    writeFileSync("reader-lock-token", buildLockToken());
    writeFileSync("reader-build-identity", buildIdentity());
    writeFileSync("reader-ready", "");
    await waitFor("test-finished");
    assertBuildIdentity("Package output was mutated while the workspace reader was active.");
    break;
  }
  case "verify-output": {
    assertBuildIdentity("Package output was mutated before the parallel checks finished.");
    break;
  }
  case "test": {
    await waitFor("reader-ready");
    await waitFor("package-types-finished");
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
