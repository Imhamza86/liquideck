/** Regression coverage for shared build output at the real `pnpm run check` entry point. */
import { spawnSync, type SpawnSyncReturns } from "node:child_process";
import { cpSync, existsSync, mkdirSync, readFileSync, symlinkSync, writeFileSync } from "node:fs";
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
  writeFileSync(join(root, "pnpm-workspace.yaml"), "packages:\n  - packages/*\n");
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

it("shares the first build without rewriting output while checks are reading it", () => {
  const root = fixture();
  const result = check(root);
  expect(result.status, result.stdout + result.stderr).toBe(0);
  expect(existsSync(join(root, "package-lint-finished"))).toBe(true);
  expect(existsSync(join(root, "package-types-finished"))).toBe(true);
  expect(existsSync(join(root, "test-ran"))).toBe(true);
  expect(readFileSync(join(root, "builds"), "utf8")).toBe("built\n");
}, 95_000);

it("refuses to start tests when a source changes after the build", () => {
  const root = fixture();
  writeFileSync(join(root, "edit-before-test"), "");
  const result = check(root);
  const output = result.stdout + result.stderr;
  expect(result.status, output).toBe(1);
  expect(output).toContain("Workspace build changed before the tests started");
  expect(existsSync(join(root, "test-ran"))).toBe(false);
  expect(readFileSync(join(root, "builds"), "utf8")).toBe("built\n");
}, 95_000);
