/**
 * A grader must detect its own writes as contamination, including hidden,
 * empty and restored files. Reads are observations and may change atime.
 */
import { spawnSync } from "node:child_process";
import { mkdir, mkdtemp, readFile, readdir, rm, symlink, utimes, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";

import { afterEach, expect, it } from "vitest";

import { emptyResults } from "./results.ts";
import { readAgentScenario } from "./scenario.ts";
import { runPaths } from "./run-dir.ts";
import { assertObserverCwd, assertScored, beginScoring, assertSubjectUnchanged, freezeSubject, recordScored } from "./subject-end.ts";

const ROOT = new URL("../../", import.meta.url).pathname;
const temporary: string[] = [];

/** A wholly synthetic subject; no real session, secret or network exists. */
async function subject(): Promise<ReturnType<typeof runPaths>> {
  await mkdir(join(ROOT, "temp"), { recursive: true });
  const dir = await mkdtemp(join(ROOT, "temp", "subject-end-"));
  temporary.push(dir);
  const paths = runPaths(dir);
  await mkdir(paths.project);
  await writeFile(paths.record, "{}");
  await writeFile(join(paths.project, "source.ts"), "the subject's code");
  return paths;
}

afterEach(async () => {
  await Promise.all(temporary.splice(0).map((dir) => rm(dir, { recursive: true, force: true })));
});

it("permits reads after the subject ends without treating atime as a write", async () => {
  const paths = await subject();
  const end = await freezeSubject(paths, new Date().toISOString());
  await readFile(join(paths.project, "source.ts"));
  await expect(assertSubjectUnchanged(paths, end)).resolves.toBeUndefined();
});

/** Filenames are evidence keys, including names inherited by ordinary objects. */
it.each(["__proto__", "constructor", "toString"].flatMap((name) => [false, true].map((directory) => ({ name, directory }))))("round-trips $name (directory: $directory) and rejects subsequent content changes", async ({ name, directory }) => {
  const paths = await subject();
  const entry = join(paths.project, name);
  if (directory) await mkdir(entry);
  const file = directory ? join(entry, "child.txt") : entry;
  await writeFile(file, "frozen evidence");
  const end = await freezeSubject(paths, new Date().toISOString());
  await expect(assertSubjectUnchanged(paths, end)).resolves.toBeUndefined();
  const manifest: unknown = JSON.parse(await readFile(join(paths.dir, "subject-end.json"), "utf8"));
  expect(Object.hasOwn(manifest as object, name)).toBe(true);
  await writeFile(file, "observer contamination");
  await expect(assertSubjectUnchanged(paths, end)).rejects.toThrow(/changed after the subject ended/);
});

it.each(["hidden empty file", "changed content", "deleted file", "restored content", "symlink", "timestamp"])("rejects a planted %s after subject completion", async (kind) => {
  const paths = await subject();
  const file = join(paths.project, "source.ts");
  const end = await freezeSubject(paths, new Date().toISOString());
  if (kind === "hidden empty file") {
    await mkdir(join(paths.project, ".claude"));
    await writeFile(join(paths.project, ".claude", "history"), "");
  } else if (kind === "deleted file") {
    await rm(file);
  } else if (kind === "symlink") {
    await symlink("source.ts", join(paths.project, "alias"));
  } else if (kind === "timestamp") {
    await utimes(file, 1, 1);
  } else {
    await writeFile(file, "observer contamination");
    if (kind === "restored content") await writeFile(file, "the subject's code");
  }
  await expect(assertSubjectUnchanged(paths, end)).rejects.toThrow(/changed after the subject ended/);
});

it("fails closed without an end snapshot or when its manifest was altered", async () => {
  const paths = await subject();
  await expect(assertSubjectUnchanged(paths, undefined)).rejects.toThrow(/no subject-end snapshot/);
  const end = await freezeSubject(paths, new Date().toISOString());
  await writeFile(join(paths.dir, "subject-end.json"), "{}");
  await expect(assertSubjectUnchanged(paths, end)).rejects.toThrow(/snapshot.*changed/);
});

it("rejects a write timestamp after the recorded end even if it precedes snapshot capture", async () => {
  const paths = await subject();
  await expect(freezeSubject(paths, "2000-01-01T00:00:00.000Z")).rejects.toThrow(/changed after the subject ended/);
});

it("requires the worktree cwd rather than the study project or any other directory", async () => {
  const paths = await subject();
  expect(() => { assertObserverCwd(ROOT); }).not.toThrow();
  expect(() => { assertObserverCwd(paths.project); }).toThrow(/worktree cwd/);
  expect(() => { assertObserverCwd(paths.dir); }).toThrow(/worktree cwd/);
});

it("requires sealed scoring before final grading and invalidates its receipt after another subject turn", async () => {
  const paths = await subject();
  const end = await freezeSubject(paths, new Date().toISOString());
  await expect(assertScored(paths, end)).rejects.toThrow(/sealed scoring must finish/);
  await recordScored(paths, end);
  await expect(assertScored(paths, end)).resolves.toBeUndefined();
  await writeFile(paths.record, '{"commit":"another source"}');
  await expect(assertScored(paths, end)).rejects.toThrow(/sealed scoring must finish/);
  await recordScored(paths, end);
  await writeFile(join(paths.project, "source.ts"), "another subject turn");
  const next = await freezeSubject(paths, new Date().toISOString());
  await expect(assertScored(paths, next)).rejects.toThrow(/sealed scoring must finish/);
});


it("invalidates a preceding receipt when a new pass is explicitly admitted", async () => {
  const paths = await subject();
  const end = await freezeSubject(paths, new Date().toISOString());
  await recordScored(paths, end);
  await beginScoring(paths);
  await expect(assertScored(paths, end)).rejects.toThrow(/sealed scoring must finish/);
});

it("refuses a contaminated run before sealed execution or a reader and preserves its results bytes", async () => {
  const paths = await subject();
  await mkdir(join(paths.project, "src"));
  await writeFile(join(paths.project, "src", "deck.ts"), "export const deck = {};\n");
  const end = await freezeSubject(paths, new Date().toISOString());
  await writeFile(paths.record, JSON.stringify({ scenario: "omnifocus-counts", arm: "jsx", turns: [], subjectEnd: end }));
  const results = join(paths.dir, "results.json");
  const scenario = await readAgentScenario(join(ROOT, "scenarios", "omnifocus-counts"));
  const original = JSON.stringify(emptyResults(scenario));
  await writeFile(results, original);
  // This is the observer-era empty hidden file that contaminated the earlier run.
  await mkdir(join(paths.project, ".claude"));
  await writeFile(join(paths.project, ".claude", "history"), "");
  const output = spawnSync(process.execPath, [join(ROOT, "scripts/evals/score.ts"), paths.dir, results], { cwd: ROOT, env: { HOME: paths.dir, PATH: dirname(process.execPath) }, encoding: "utf8", timeout: 10_000 });
  expect(output.error).toBeUndefined();
  expect(output.status).toBe(1);
  expect(output.stderr).toContain("changed after the subject ended");
  expect(await readFile(results, "utf8")).toBe(original);
  const files = await readdir(paths.dir);
  expect(files).not.toContain("reader");
  expect(files).not.toContain("scoring");
  expect(files).not.toContain("sealed-scored.json");
});

/** Retained code, truth and receipts must survive refused grading attempts byte for byte. */
it.each([false, true])("preserves all prior evidence on a refused repeat (post-end source write: %s)", async (contaminated) => {
  const paths = await subject();
  const source = "export const deck = {};\n";
  await mkdir(join(paths.project, "src"));
  await mkdir(join(paths.project, "test"));
  await writeFile(join(paths.project, "src", "deck.ts"), source);
  await writeFile(join(paths.project, "test", "deck.test.ts"), "// retained assertions\n");
  await mkdir(join(paths.baseline, "src"), { recursive: true });
  await writeFile(join(paths.baseline, "src", "deck.ts"), source);
  await writeFile(join(paths.baseline, "source.ts"), "the subject's code");
  const end = await freezeSubject(paths, new Date().toISOString());
  await writeFile(paths.record, JSON.stringify({ scenario: "omnifocus-counts", arm: "jsx", turns: [], subjectEnd: end }));
  const results = join(paths.dir, "results.json");
  const scenario = await readAgentScenario(join(ROOT, "scenarios", "omnifocus-counts"));
  const original = JSON.stringify(emptyResults(scenario));
  await writeFile(results, original);
  await writeFile(join(paths.dir, "mechanical-results.json"), original);
  await writeFile(join(paths.dir, "window-claims.json"), JSON.stringify({ claims: [], pendingOnly: false }));
  const kept = join(paths.dir, "code", "results");
  await mkdir(join(kept, "src"), { recursive: true });
  await mkdir(join(kept, "test"));
  await writeFile(join(kept, "src", "deck.ts"), source);
  await writeFile(join(kept, "test", "deck.test.ts"), "// retained assertions\n");
  await writeFile(join(kept, "retained-only.txt"), "retained evidence is not disposable");
  await recordScored(paths, end, results);
  const files = [results, paths.record, join(paths.dir, "subject-end.json"), join(paths.dir, "mechanical-results.json"), join(paths.dir, "window-claims.json"), join(paths.dir, "sealed-scored.json"), join(kept, "src", "deck.ts"), join(kept, "test", "deck.test.ts"), join(kept, "retained-only.txt")];
  const retained = async () => Promise.all(files.map((file) => readFile(file, "utf8").catch(() => "MISSING RETAINED FILE")));
  const before = await retained();
  if (contaminated) await writeFile(join(paths.project, "src", "deck.ts"), "export const deck = { contaminated: true };\n");
  const env = { HOME: paths.dir, PATH: dirname(process.execPath) };
  const refused = spawnSync(process.execPath, [join(ROOT, "scripts/evals/score.ts"), paths.dir, results], { cwd: ROOT, env, encoding: "utf8", timeout: 10_000 });
  expect(refused.error).toBeUndefined();
  expect(refused.status).toBe(1);
  expect(refused.stderr).toContain(contaminated ? "changed after the subject ended" : "already has retained sealed results");
  expect(await retained()).toEqual(before);
  const directories = await readdir(paths.dir);
  expect(directories).not.toContain("reader");
  expect(directories).not.toContain("scoring");
  if (!contaminated) {
    await expect(assertScored(paths, end, results)).resolves.toBeUndefined();
    const scrutiny = spawnSync(process.execPath, [join(ROOT, "scripts/evals/scrutinize.ts"), paths.dir], { cwd: ROOT, env, encoding: "utf8", timeout: 10_000 });
    expect(scrutiny.error).toBeUndefined();
    expect(scrutiny.status, scrutiny.stderr).toBe(0);
    expect(await retained()).toEqual(before);
  }
});
