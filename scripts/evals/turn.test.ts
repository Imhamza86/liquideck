/** A turn's launch prerequisites must not invalidate retained scoring evidence. */
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";

import { afterEach, beforeEach, expect, it, vi } from "vitest";

import type { runClaude } from "./claude.ts";
import { runPaths } from "./run-dir.ts";
import type { RunPaths } from "./run-dir.ts";
import type { sandboxPlaces } from "./session-sandbox.ts";
import { assertScored, assertSubjectUnchanged, freezeSubject, OBSERVER_CWD, recordScored } from "./subject-end.ts";

/** Only synthetic environment values and launcher/sandbox stand-ins enter these tests. */
const isolated = vi.hoisted(() => {
  const from: NodeJS.ProcessEnv = {};
  return { from, launch: vi.fn<typeof runClaude>(), sandbox: vi.fn<typeof sandboxPlaces>() };
});

vi.mock("./claude.ts", async (original) => {
  const actual = await original<typeof import("./claude.ts")>();
  return { ...actual, agentSessionEnv: (paths: RunPaths) => actual.agentSessionEnv(paths, isolated.from), runClaude: isolated.launch };
});
vi.mock("./session-sandbox.ts", async (original) => ({ ...await original<typeof import("./session-sandbox.ts")>(), sandboxPlaces: isolated.sandbox }));
vi.mock("./run-dir.ts", async (original) => {
  const actual = await original<typeof import("./run-dir.ts")>();
  return { ...actual, runPaths: (dir: string) => ({ ...actual.runPaths(dir), agentTmp: join(dir, "agent-tmp") }) };
});

const temporary: string[] = [];
const originalArgv = process.argv;
const originalExitCode = process.exitCode;

/** Retained evidence and a frozen synthetic project; no session directories are read. */
async function scoredSubject() {
  await mkdir(join(OBSERVER_CWD, "temp"), { recursive: true });
  const dir = await mkdtemp(join(OBSERVER_CWD, "temp", "turn-prerequisites-"));
  temporary.push(dir);
  const paths = runPaths(dir);
  await mkdir(paths.project);
  const source = join(paths.project, "source.ts");
  await writeFile(source, "// frozen synthetic project\n");
  const end = await freezeSubject(paths, new Date().toISOString());
  await writeFile(paths.record, JSON.stringify({ scenario: "omnifocus-counts", arm: "jsx", commit: "sentinel-source", turns: [], subjectEnd: end }));
  await writeFile(paths.transcript, "retained transcript\n");
  const retained = [source, paths.record, paths.transcript, join(paths.dir, "subject-end.json")];
  for (const name of ["results.json", "mechanical-results.json", "window-claims.json"]) {
    const file = join(paths.dir, name);
    await writeFile(file, JSON.stringify({ retained: name }));
    retained.push(file);
  }
  const results = join(paths.dir, "results.json");
  await recordScored(paths, end, results);
  retained.push(join(paths.dir, "sealed-scored.json"));
  const bytes = () => Promise.all(retained.map((file) => readFile(file).catch(() => Buffer.from("MISSING RETAINED EVIDENCE"))));
  isolated.sandbox.mockResolvedValue({ realHome: "/synthetic/no-account", runReads: [paths.project], agentHome: paths.agentHome, tmpRoot: paths.agentTmp, pnpmLocks: join(paths.dir, "locks"), toolchain: [process.execPath] });
  process.argv = [process.execPath, join(OBSERVER_CWD, "scripts/evals/turn.ts"), paths.dir, "sentinel prompt"];
  return { paths, end, results, bytes };
}

beforeEach(() => {
  vi.resetModules();
  isolated.from = {};
  isolated.launch.mockReset();
  isolated.sandbox.mockReset();
  isolated.launch.mockRejectedValue(new Error("A test must never launch a real session."));
});

afterEach(async () => {
  process.argv = originalArgv;
  process.exitCode = originalExitCode;
  await Promise.all(temporary.splice(0).map((dir) => rm(dir, { recursive: true, force: true })));
});

it.each(["environment", "sandbox"])("preserves every retained byte when the %s prerequisite fails before a session starts", async (kind) => {
  const { paths, end, results, bytes } = await scoredSubject();
  const before = await bytes();
  if (kind === "sandbox") {
    isolated.from = { ANTHROPIC_API_KEY: "test-sentinel-never-used" };
    isolated.sandbox.mockRejectedValue(new Error("synthetic sandbox preparation failure"));
  }
  await expect(import("./turn.ts")).rejects.toThrow(kind === "environment" ? /Set CLAUDE_CODE_OAUTH_TOKEN or ANTHROPIC_API_KEY/ : /synthetic sandbox preparation failure/);
  expect(isolated.launch).not.toHaveBeenCalled();
  expect(await bytes()).toEqual(before);
  await expect(assertSubjectUnchanged(paths, end)).resolves.toBeUndefined();
  await expect(assertScored(paths, end, results)).resolves.toBeUndefined();
});

it("invalidates prior scoring when a fully prepared turn reaches its launcher", async () => {
  const { paths, end } = await scoredSubject();
  isolated.from = { ANTHROPIC_API_KEY: "test-sentinel-never-used" };
  isolated.launch.mockImplementation(async () => {
    await expect(readFile(join(paths.dir, "sealed-scored.json"))).rejects.toThrow(/ENOENT/);
    throw new Error("sentinel admitted launch boundary");
  });
  await expect(import("./turn.ts")).rejects.toThrow(/sentinel admitted launch boundary/);
  expect(isolated.launch).toHaveBeenCalledOnce();
  await expect(assertSubjectUnchanged(paths, end)).resolves.toBeUndefined();
});

it("records only the closed turn's final cumulative result, freezes finished background output, and resumes the same session for sentence two", async () => {
  const { paths } = await scoredSubject();
  const { readRunRecord } = await import("./run-dir.ts");
  const { readAgentScenario } = await import("./scenario.ts");
  const scenario = await readAgentScenario(join(OBSERVER_CWD, "scenarios", "omnifocus-counts"));
  isolated.from = { ANTHROPIC_API_KEY: "test-sentinel-never-used", CLAUDE_CODE_PRINT_BG_WAIT_CEILING_MS: "1" };
  const artifact = join(paths.project, "finished.txt");
  isolated.launch.mockImplementation(async (_args, options) => {
    expect(options.env["CLAUDE_CODE_PRINT_BG_WAIT_CEILING_MS"]).toBe("0");
    const index = isolated.launch.mock.calls.length;
    const messages = [
      { type: "system", subtype: "init", session_id: "same-sentinel-session", claude_code_version: "fake-only", model: scenario.model, plugins: [], mcp_servers: [] },
      { type: "result", result: "still building", total_cost_usd: index, num_turns: 1, is_error: false },
    ];
    for (const message of messages) { expect(options.onLine?.(JSON.stringify(message))).toBe(true); }
    // A result event is not process close: the source boundary must still describe the earlier project.
    await expect(readFile(artifact)).rejects.toThrow(/ENOENT/);
    await writeFile(artifact, `background finished turn ${String(index)}\n`);
    const final = { type: "result", result: "finished", total_cost_usd: index * 2.5, num_turns: index * 3, is_error: false };
    expect(options.onLine?.(JSON.stringify(final))).toBe(true);
    return { code: 0, stdout: [...messages, final].map((message) => JSON.stringify(message)).join("\n") + "\n", stderr: "" };
  });
  for (const sentence of [1, 2]) {
    process.argv = [process.execPath, join(OBSERVER_CWD, "scripts/evals/turn.ts"), paths.dir, "--sentence", String(sentence)];
    await import("./turn.ts");
    const recorded = await readRunRecord(paths);
    expect(recorded.turns).toHaveLength(sentence);
    expect(recorded.turns.at(-1)).toMatchObject({ line: scenario.sentences[sentence - 1], costUsd: sentence * 2.5, modelTurns: sentence * 3, isError: false });
    expect(recorded.subjectEnd).toBeDefined();
    if (recorded.subjectEnd !== undefined) { await expect(assertSubjectUnchanged(paths, recorded.subjectEnd)).resolves.toBeUndefined(); }
    expect(await readFile(artifact, "utf8")).toBe(`background finished turn ${String(sentence)}\n`);
    if (sentence === 1) { await rm(artifact); vi.resetModules(); }
  }
  const [first, second] = isolated.launch.mock.calls;
  expect(first?.[1].input).toBe(scenario.sentences[0]);
  expect(second?.[1].input).toBe(scenario.sentences[1]);
  expect(first?.[0]).not.toContain("--resume");
  expect(second?.[0]).toEqual([...(first?.[0] ?? []), "--resume", "same-sentinel-session"]);
  const transcript = await readFile(paths.transcript, "utf8");
  expect(transcript.startsWith("retained transcript\n")).toBe(true);
  expect(transcript).toContain('"total_cost_usd":2.5');
  expect(transcript).toContain('"total_cost_usd":5');
});
