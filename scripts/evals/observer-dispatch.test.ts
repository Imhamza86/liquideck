/** Reader observations keep their cwd in the worktree and target the subject absolutely. */
import { mkdir, mkdtemp, readFile, rm } from "node:fs/promises";
import { join } from "node:path";

import { afterEach, expect, it, vi } from "vitest";

import { runClaude } from "./claude.ts";
import { dispatchReader } from "./judge.ts";
import { runPaths } from "./run-dir.ts";
import { OBSERVER_CWD } from "./subject-end.ts";

vi.mock("./claude.ts", async (original) => ({
  ...await original<typeof import("./claude.ts")>(),
  runClaude: vi.fn().mockResolvedValue({ code: 1, stdout: "", stderr: "sentinel reader stop" }),
}));

const temporary: string[] = [];
afterEach(async () => {
  vi.unstubAllEnvs();
  vi.clearAllMocks();
  await Promise.all(temporary.splice(0).map((dir) => rm(dir, { recursive: true, force: true })));
});

it("launches the reader with a worktree cwd and an absolute project path in its retained prompt", async () => {
  await mkdir(join(OBSERVER_CWD, "temp"), { recursive: true });
  const dir = await mkdtemp(join(OBSERVER_CWD, "temp", "observer-dispatch-"));
  temporary.push(dir);
  const paths = runPaths(dir);
  vi.stubEnv("CLAUDE_CODE_OAUTH_TOKEN", "sentinel-not-a-credential");
  await expect(dispatchReader(paths, "sentinel-model", "the questions", {})).rejects.toThrow("sentinel reader stop");
  const options = vi.mocked(runClaude).mock.calls[0]?.[1];
  expect(options?.cwd).toBe(OBSERVER_CWD);
  expect(options?.input).toContain(paths.project);
  expect(options?.input).toContain("Use absolute target paths");
  expect(await readFile(join(paths.reader, "prompt.md"), "utf8")).toBe(options?.input);
});
