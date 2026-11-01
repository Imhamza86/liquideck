/**
 * The `liquideck-layers` command, run as a user project's `check:layers`
 * script runs it: as a subprocess in the project's directory. In a project
 * in shape it prints one line and exits 0; with a button importing a source
 * it prints the violation and a count and exits 1; outside a user project
 * it says so and exits 2; given an argument it prints usage and exits 2.
 * Needs the package built, like every test that runs a workspace bin.
 */
import { execFile } from "node:child_process";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { promisify } from "node:util";

import { afterAll, beforeAll, describe, expect, it } from "vitest";

const CLI = new URL("../dist/cli.js", import.meta.url).pathname;
const run = promisify(execFile);

let root: string;

beforeAll(async () => {
  root = await mkdtemp(join(tmpdir(), "liquideck-layers-cli-"));
});

afterAll(async () => {
  await rm(root, { recursive: true, force: true });
});

/** A project under a fresh directory, written from relative paths to file text. */
async function project(name: string, files: Record<string, string>): Promise<string> {
  const dir = join(root, name);
  for (const [path, text] of Object.entries(files)) {
    await mkdir(dirname(join(dir, path)), { recursive: true });
    await writeFile(join(dir, path), text);
  }
  return dir;
}

/** The command's exit code and output, run inside `cwd`. */
async function layers(cwd: string, args: readonly string[] = []): Promise<{ code: number; stdout: string; stderr: string }> {
  try {
    const { stdout, stderr } = await run(process.execPath, [CLI, ...args], { cwd });
    return { code: 0, stdout, stderr };
  } catch (error: unknown) {
    const failed = error as { code?: number; stdout?: string; stderr?: string };
    return { code: failed.code ?? -1, stdout: failed.stdout ?? "", stderr: failed.stderr ?? "" };
  }
}

const SOURCE = 'export const taskCounts = { name: "task-counts" };\n';
const LAYOUT = 'import { overdueCount } from "./buttons/overdue-count.js";\nimport { taskCounts } from "./sources/task-counts.js";\nexport default { keys: [{ button: overdueCount, source: taskCounts }] };\n';

describe("liquideck-layers", () => {
  it("exits 0 with one line for a project in shape", async () => {
    const dir = await project("in-shape", {
      "src/sources/task-counts.ts": SOURCE,
      "src/buttons/overdue-count.ts": 'export const overdueCount = { accepts: "overdue" };\n',
      "src/layout.ts": LAYOUT,
    });
    expect(await layers(dir)).toEqual({ code: 0, stdout: "layers: every module under src/ is in its layer and no import crosses a layer rule.\n", stderr: "" });
  });

  it("exits 1 and prints each violation when a button imports a source", async () => {
    const dir = await project("button-imports-source", {
      "src/sources/task-counts.ts": SOURCE,
      "src/buttons/overdue-count.ts": 'import { taskCounts } from "../sources/task-counts.js";\nexport const overdueCount = { source: taskCounts };\n',
      "src/layout.ts": LAYOUT,
    });
    const result = await layers(dir);
    expect(result.code).toBe(1);
    expect(result.stdout).toBe("");
    expect(result.stderr).toBe(
      "layers: src/buttons/overdue-count.ts imports ../sources/task-counts.js: a button never imports a source; it declares the data it accepts and the layout names which source feeds it.\nlayers: 1 violation(s).\n",
    );
  });

  it("exits 2 and says so outside a user project", async () => {
    const dir = await project("not-a-project", { "README.md": "# nothing here\n" });
    const result = await layers(dir);
    expect(result.code).toBe(2);
    expect(result.stderr).toMatch(/^layers: .* has no src\/ directory/);
  });

  it("exits 2 with usage when given an argument", async () => {
    const result = await layers(root, ["src"]);
    expect(result.code).toBe(2);
    expect(result.stderr).toMatch(/^Usage: liquideck-layers/);
  });
});
