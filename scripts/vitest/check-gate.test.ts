/** Regression coverage for shared build output at the real `pnpm run check` entry point. */
import { spawn, spawnSync, type SpawnSyncReturns } from "node:child_process";
import { cpSync, existsSync, mkdirSync, readFileSync, readdirSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterEach, expect, it } from "vitest";

import { ROOT } from "./ensure-built.ts";
import { TemporaryDirectories } from "./temp-dirs.ts";

/** Each gate has its own workspace, build record and checkout lock. */
const temporary = new TemporaryDirectories();
afterEach(async () => { await temporary.removeAll(); });

/** Keep the real gate and global setup while substituting cheap package commands. */
function fixture(): string {
  const root = temporary.makeSync(join(tmpdir(), "liquideck-check-gate-"));
  const { scripts, packageManager } = JSON.parse(readFileSync(join(ROOT, "package.json"), "utf8")) as {
    readonly scripts: Readonly<Record<string, string>>;
    readonly packageManager: string;
  };
  writeFileSync(join(root, "package.json"), JSON.stringify({
    private: true, type: "module", packageManager,
    scripts: {
      check: scripts["check"], "check:packages": scripts["check:packages"],
      build: "node scripts/vitest/check-gate.fixture.ts build",
      "check:workspace": "node scripts/vitest/check-gate.fixture.ts workspace",
      test: "node scripts/vitest/check-gate.fixture.ts test",
    },
  }));
  writeFileSync(join(root, "pnpm-workspace.yaml"), "packages:\n  - packages/*\n  - fixtures/*\n");
  cpSync(join(ROOT, "scripts/vitest"), join(root, "scripts/vitest"), { recursive: true });
  // pnpm owns task state in this workspace. Only the installed tools are shared.
  mkdirSync(join(root, "node_modules/.bin"), { recursive: true });
  symlinkSync(join(ROOT, "node_modules/vitest"), join(root, "node_modules/vitest"), "dir");
  symlinkSync(join(ROOT, "node_modules/.bin/concurrently"), join(root, "node_modules/.bin/concurrently"));
  writeFileSync(join(root, "vitest.config.ts"), `export default { test: { globalSetup: ["scripts/vitest/ensure-built.ts"], include: ["probe.test.ts"] } };\n`);
  mkdirSync(join(root, "packages/probe/src"), { recursive: true });
  writeFileSync(join(root, "packages/probe/package.json"), JSON.stringify({
    name: "probe", type: "module", exports: { types: "./dist/value.d.ts", default: "./dist/value.js" },
    scripts: {
      check: "node ../../scripts/vitest/check-gate.fixture.ts packages",
      "check:lint": "node ../../scripts/vitest/check-gate.fixture.ts lint",
      "check:types": "node ../../scripts/vitest/check-gate.fixture.ts types",
    },
  }));
  writeFileSync(join(root, "packages/probe/src/value.js"), "export const value = 'built';\n");
  // User projects can check their standalone test configuration as well as the root suite.
  mkdirSync(join(root, "fixtures/user-project"), { recursive: true });
  writeFileSync(join(root, "fixtures/user-project/package.json"), JSON.stringify({
    name: "probe-user-project", scripts: { check: "pnpm run test", test: "node ../../scripts/vitest/check-gate.fixture.ts project-test" },
  }));
  writeFileSync(join(root, "probe.test.ts"), `
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { expect, it } from "vitest";
import { value } from "./packages/probe/dist/value.js";
it("consumes the first build while the sibling check reads it", () => {
  writeFileSync("test-ran", "");
  expect(existsSync("reader-ready")).toBe(true);
  expect(value).toBe("built");
  expect(readFileSync("builds", "utf8") + readFileSync("packages/probe/dist/value.d.ts", "utf8"))
    .toBe("built\\nexport declare const value: string;\\n");
});\n`);
  return root;
}

/** Run the fixture gate using the same pnpm command a developer uses. */
function check(root: string): SpawnSyncReturns<string> {
  const result = spawnSync("pnpm", ["run", "check"], { cwd: root, encoding: "utf8", timeout: 90_000 });
  if (result.error !== undefined) {
    throw new Error(result.stdout + result.stderr, { cause: result.error });
  }
  return result;
}

/** Wait for a subprocess checkpoint without depending on startup ordering. */
async function waitFor(predicate: () => boolean, checkpoint: string): Promise<void> {
  const deadline = Date.now() + 60_000;
  while (!predicate()) {
    if (Date.now() >= deadline) {
      throw new Error(`Timed out waiting for ${checkpoint}.`);
    }
    await new Promise((done) => setTimeout(done, 10));
  }
}

/** Stop only the disposable gate's group if an assertion prevents normal shutdown. */
function stopGroup(group: number): void {
  try {
    process.kill(-group, "SIGKILL");
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ESRCH") {
      throw error;
    }
  }
}

it("shares the first build without rewriting output while checks are reading it", () => {
  const root = fixture();
  const result = check(root);
  expect(result.status, result.stdout + result.stderr).toBe(0);
  expect(existsSync(join(root, "package-lint-finished"))).toBe(true);
  expect(existsSync(join(root, "package-types-finished"))).toBe(true);
  expect(existsSync(join(root, "project-test-ran")), "The user project's standalone test ran").toBe(true);
  expect(existsSync(join(root, "test-ran"))).toBe(true);
  expect(readFileSync(join(root, "builds"), "utf8")).toBe("built\n");
  expect(existsSync(join(root, "temp/test-build.complete.json"))).toBe(true);
  const token = readFileSync(join(root, "build-lock-token"), "utf8");
  expect(token).not.toBe("no lock");
  expect(readFileSync(join(root, "reader-lock-token"), "utf8")).toBe(token);
}, 95_000);

it.each([
  { phase: "build", signal: "SIGTERM", status: 143 },
  { phase: "workspace", signal: "SIGINT", status: 130 },
  { phase: "workspace", signal: "SIGTERM", status: 143 },
] as const)("forwards $signal during $phase and retains the lock through shutdown", async ({ phase, signal, status }) => {
  const root = fixture();
  const lock = join(root, "temp/test-build.lock");
  // pnpm may also forward SIGTERM to its children while responding to SIGINT.
  const received = (): boolean => existsSync(join(root, `received-${signal}`)) || existsSync(join(root, "received-SIGTERM"));
  const release = join(root, "release-phase");
  writeFileSync(join(root, `hold-${phase}`), "");
  // Signal the Node entry point in the pnpm script, which owns the checkout lock.
  const gate = spawn(process.execPath, ["scripts/vitest/check-gate.ts"], {
    cwd: root,
    env: { ...process.env, PATH: `${join(root, "node_modules/.bin")}:${process.env["PATH"] ?? ""}` },
    stdio: "ignore",
  });
  let exited = false;
  gate.once("exit", () => { exited = true; });
  let group: number | undefined;
  try {
    await waitFor(() => exited || existsSync(join(root, "phase-ready")), `${phase} startup`);
    expect(exited, `The gate exited before ${phase} startup`).toBe(false);
    const [owner] = readdirSync(lock);
    const activeGroup = Number(/-g(\d+)-/.exec(owner ?? "")?.[1]);
    expect(activeGroup).toBeGreaterThan(0);
    group = activeGroup;
    expect(gate.kill(signal)).toBe(true);
    await waitFor(() => exited || received(), `${signal} delivery`);
    expect(received(), `The gate exited without delivering an interrupt to ${phase}`).toBe(true);
    expect(exited).toBe(false);
    expect(() => process.kill(-activeGroup, 0)).not.toThrow();
    expect(readdirSync(lock)).toEqual([owner]);

    writeFileSync(release, "");
    await waitFor(() => exited, "gate shutdown");
    expect(gate.exitCode).toBe(status);
    expect(existsSync(lock)).toBe(false);
    expect(() => process.kill(-activeGroup, 0)).toThrow(expect.objectContaining({ code: "ESRCH" }));
    group = undefined;
  } finally {
    gate.kill("SIGKILL");
    if (group !== undefined) {
      stopGroup(group);
    }
  }
}, 95_000);
