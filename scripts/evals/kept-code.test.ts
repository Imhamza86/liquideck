/**
 * Tests for keeping a run's code beside its results file (issue 128): the
 * run's `project/src` and `project/test` are copied to `results/code/<run>/`
 * and nothing else of the project is.
 *
 * Also holds the workspace to the claim the kept copies rest on: its lint
 * ignores them, since they hold code that does not belong to the workspace.
 */
import { mkdir, mkdtemp, readdir, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";

import { ESLint } from "eslint";
import { describe, expect, it } from "vitest";

import { keepCode, keptCodeDir } from "./kept-code.ts";
import { runPaths } from "./run-dir.ts";

const ROOT = new URL("../../", import.meta.url).pathname;

/** Write files under a directory, creating the directories they sit in. */
async function write(dir: string, files: Readonly<Record<string, string>>): Promise<void> {
  for (const [name, text] of Object.entries(files)) {
    await mkdir(dirname(join(dir, name)), { recursive: true });
    await writeFile(join(dir, name), text);
  }
}

/** Every file under a directory, relative to it, sorted. */
async function listed(dir: string): Promise<string[]> {
  const entries = await readdir(dir, { recursive: true, withFileTypes: true });
  return entries
    .filter((entry) => entry.isFile())
    .map((entry) => join(entry.parentPath, entry.name).slice(dir.length + 1))
    .sort();
}

describe("where a run's code is kept", () => {
  it("is results/code/<run>/, beside the results file", () => {
    expect(keptCodeDir("/repo/scenarios/omnifocus-counts/results/jsx-01.json")).toBe("/repo/scenarios/omnifocus-counts/results/code/jsx-01");
  });
});

describe("keeping a run's code", () => {
  it("copies project/src and project/test, and nothing else of the project", async () => {
    const dir = await mkdtemp(join(tmpdir(), "kept-"));
    const paths = runPaths(join(dir, "run"));
    await write(paths.project, {
      "src/deck.tsx": "export const deck = 1;\n",
      "src/keys/count.tsx": "export const count = 2;\n",
      "test/count.test.tsx": "// test\n",
      "package.json": "{}\n",
      "pnpm-lock.yaml": "lock\n",
      "CLAUDE.md": "statement\n",
      "tsconfig.json": "{}\n",
      "node_modules/pkg/index.js": "dependency\n",
      "dist/deck.js": "build\n",
      "src/node_modules/inner/index.js": "nested dependency\n",
      "src/dist/out.js": "nested build output\n",
    });
    const results = join(dir, "scenarios", "s", "results", "jsx-01.json");
    const { dir: kept, kept: names } = await keepCode(paths, results);
    expect(kept).toBe(join(dir, "scenarios", "s", "results", "code", "jsx-01"));
    expect(names).toEqual(["src", "test"]);
    expect(await listed(kept)).toEqual(["src/deck.tsx", "src/keys/count.tsx", "test/count.test.tsx"]);
    expect(await readFile(join(kept, "src", "keys", "count.tsx"), "utf8")).toBe("export const count = 2;\n");
  });

  it("replaces an earlier copy of the same run, so a rescored run keeps the code as last scored", async () => {
    const dir = await mkdtemp(join(tmpdir(), "kept-"));
    const paths = runPaths(join(dir, "run"));
    const results = join(dir, "results", "r.json");
    await write(paths.project, { "src/old.tsx": "old\n", "test/t.test.tsx": "t\n" });
    await keepCode(paths, results);
    await rmAndWrite(paths.project, { "src/new.tsx": "new\n" });
    const { kept } = await keepCode(paths, results);
    expect(await listed(keptCodeDir(results))).toEqual(["src/new.tsx"]);
    expect(kept).toEqual(["src"]);
  });

  it("refuses a project with neither directory, since there is no code to keep", async () => {
    const dir = await mkdtemp(join(tmpdir(), "kept-"));
    const paths = runPaths(join(dir, "run"));
    await write(paths.project, { "package.json": "{}\n" });
    await expect(keepCode(paths, join(dir, "results", "r.json"))).rejects.toThrow("no code to keep");
  });
});

/** Replace a project's `src` and `test` with the given files. */
async function rmAndWrite(project: string, files: Readonly<Record<string, string>>): Promise<void> {
  const { rm } = await import("node:fs/promises");
  await rm(join(project, "src"), { recursive: true, force: true });
  await rm(join(project, "test"), { recursive: true, force: true });
  await write(project, files);
}

describe("the workspace's view of kept code", () => {
  it("lints none of it", async () => {
    const eslint = new ESLint({ cwd: ROOT });
    expect(await eslint.isPathIgnored(join(ROOT, "scenarios/omnifocus-counts/results/code/jsx-01/src/deck.tsx"))).toBe(true);
    expect(await eslint.isPathIgnored(join(ROOT, "scenarios/omnifocus-counts/results/code/jsx-01/test/count.test.tsx"))).toBe(true);
  });

  it("still lints the workspace's own scripts", async () => {
    const eslint = new ESLint({ cwd: ROOT });
    expect(await eslint.isPathIgnored(join(ROOT, "scripts/evals/kept-code.ts"))).toBe(false);
  });
});
