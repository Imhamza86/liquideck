/**
 * The run directory: everything one eval run needs, outside this repository.
 *
 * A run hands the user's agent a project that must behave like a real
 * user's: it installs packages from the registry, `pnpm run check` runs
 * without a word about installs, and nothing of this repository or of the
 * supervisor is in the room. A work copy under the workspace's `temp/` could
 * do none of that: pnpm took it for a member of this workspace and refused
 * every install, its `node_modules` was a link to the fixture's, and Claude
 * Code walking up from it found this repository. So a run lives in a
 * directory of its own, by default under the system's temporary directory:
 *
 * - `framework/`: this checkout's framework packages packed as tarballs, as
 *   npm would serve them, so the project installs the framework under test
 *   and never a registry copy of it.
 * - `project/`: the fixture as a standalone project. Its framework
 *   dependencies name versions, as a user's would, and its own
 *   `pnpm-workspace.yaml` points them at the tarballs; its `tsconfig.json`
 *   holds the workspace's base options itself, since the `extends` path
 *   that reached them from `fixtures/` reaches nothing from here; it is
 *   installed, with a lockfile of its own; and it carries a `CLAUDE.md`
 *   saying it is an eval run (see {@link evalStatement}). This is where the
 *   agent works.
 * - `baseline/`: the project as the agent first saw it, without
 *   `node_modules`, so the agent's change is the difference between the two.
 * - `deck-kit/`: a copy of the arm's plugin (`deck-kit/` for today's
 *   model, `deck-kit-next/<form>/` for v2; see `arms.ts`), frozen for the
 *   run, loaded with `--plugin-dir`, so the run measures the plugin as it
 *   was when it started and no session path leads back into this
 *   repository.
 * - `claude-config/`: the agent's `CLAUDE_CONFIG_DIR`, empty at the start,
 *   so the supervisor's own instructions, rules, skills, plugins and MCP
 *   servers are not loaded; and `reader/claude-config/` for the reader,
 *   apart from the agent's so nothing the agent's session remembered about
 *   the project reaches it.
 * - `run.json`: the run's record (see {@link RunRecord}), and
 *   `transcript.jsonl`, every message of every turn.
 */

import { execFile } from "node:child_process";
import { cp, mkdir, readdir, readFile, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, isAbsolute, join, relative, resolve, sep } from "node:path";
import { promisify } from "node:util";

import { isRecord } from "../fixtures/scenario.ts";
import { IGNORED_DIRS } from "../fixtures/workdir.ts";
import { deckKitDir } from "./arms.ts";
import type { Arm } from "./arms.ts";
import { armSetup } from "./scenario.ts";
import type { AgentScenario } from "./scenario.ts";

const run = promisify(execFile);

/** Identity tag for the YAML the prepare step writes, for editors and linters. */
const yaml = String.raw;

/** Identity tag for the markdown the prepare step writes, for editors and linters. */
const md = String.raw;

/**
 * The file in the project that tells the agent it is in an eval run. It is
 * `CLAUDE.md` because Claude Code reads that file from its working directory
 * at the start of every session, so the agent finds it without being told
 * where to look.
 */
export const EVAL_STATEMENT_FILE = "CLAUDE.md";

/**
 * What the project tells the agent about the run: that it is an eval of the
 * scenario, and that the mock stands in for the real app, so the design-time
 * look at real data that deck-kit allows a user is neither offered nor
 * taken. Written before the baseline is copied, so it is not the agent's
 * change.
 *
 * @param scenario - The scenario the run is of.
 * @returns The file's text.
 */
export function evalStatement(scenario: AgentScenario): string {
  return md`# An eval run

This project is being built in an eval run of LiquiDeck's "${scenario.name}"
scenario. In an eval run the mock stands in for the real app: no role reads
the real app at design time or offers the user a look at its data, and no
test, check or command touches it. Deck-kit says the same of an eval run.
`;
}

/** Where runs go when the supervisor names no directory. */
export const DEFAULT_RUNS_DIR = join(tmpdir(), "liquideck-runs");

/** The places inside a run directory. */
export interface RunPaths {
  /** The run directory itself. */
  readonly dir: string;
  /** The framework tarballs. */
  readonly framework: string;
  /** The project the agent works in. */
  readonly project: string;
  /** The project as the agent first saw it. */
  readonly baseline: string;
  /** The frozen copy of deck-kit. */
  readonly deckKit: string;
  /** The agent's Claude Code configuration directory. */
  readonly agentConfig: string;
  /** Where the reader's dispatch keeps its configuration, prompt and reply. */
  readonly reader: string;
  /** The reader's Claude Code configuration directory. */
  readonly readerConfig: string;
  /** The run's record. */
  readonly record: string;
  /** Every message of every turn, one JSON object per line. */
  readonly transcript: string;
}

/** The places inside the run directory at `dir`. */
export function runPaths(dir: string): RunPaths {
  return {
    dir,
    framework: join(dir, "framework"),
    project: join(dir, "project"),
    baseline: join(dir, "baseline"),
    deckKit: join(dir, "deck-kit"),
    agentConfig: join(dir, "claude-config"),
    reader: join(dir, "reader"),
    readerConfig: join(dir, "reader", "claude-config"),
    record: join(dir, "run.json"),
    transcript: join(dir, "transcript.jsonl"),
  };
}

/** One turn of the agent's session: the user's line and what Claude Code reported for it. */
export interface TurnRecord {
  /** What the user said, verbatim. */
  readonly line: string;
  /** When the turn started, as an ISO date. */
  readonly startedAt: string;
  /** How long the turn took, wall clock, in ms. */
  readonly durationMs: number;
  /**
   * What the session has cost so far, this turn included, in US dollars, as
   * Claude Code reported it. A resumed session reports its running total,
   * not the turn's own cost, so the run's cost is the last turn's figure and
   * a turn's own cost is the difference from the turn before.
   */
  readonly costUsd: number;
  /**
   * How many model turns the session took in this turn, as Claude Code
   * reported it. It counts only the top-level agent's turns; the turns of
   * subagents it dispatched are not included.
   */
  readonly modelTurns: number;
  /** Whether Claude Code reported the turn as an error. */
  readonly isError: boolean;
}

/** The run's record, kept in `run.json` and read when the results are filled. */
export interface RunRecord {
  /** The scenario the run is of. */
  readonly scenario: string;
  /** The arm the run is on. */
  readonly arm: Arm;
  /** The fixture the project was prepared from. */
  readonly fixture: string;
  /** When the run directory was prepared, as an ISO date. */
  readonly preparedAt: string;
  /** The commit of this repository the framework and deck-kit were taken from. */
  readonly commit: string;
  /** The agent's session, once the first turn has started it. */
  readonly sessionId?: string;
  /** The Claude Code version the session ran, from its first message. */
  readonly claudeCodeVersion?: string;
  /** The model the session ran, from its first message. */
  readonly model?: string;
  /** Every turn, in order. */
  readonly turns: readonly TurnRecord[];
  /** Present when the run was relabelled to the scenario and arm above after it ran (see {@link relabelRecord}). */
  readonly relabelled?: Relabelling;
}

/** What a relabelled run was labelled before, why it was relabelled, and when. */
export interface Relabelling {
  readonly from: { readonly scenario: string; readonly arm: Arm };
  readonly reason: string;
  /** When, as an ISO date. */
  readonly at: string;
}

/**
 * A run's record labelled with another scenario and arm, for a run that was
 * driven as that scenario on that arm but prepared under another label (a
 * run prepared before its scenario existed).
 *
 * A run is that scenario's run only if it was driven and started as one, so
 * the label moves only when every turn sent was the scenario's sentence of
 * the same number, and the project was prepared from the arm's fixture. A
 * sentence's trailing whitespace is not part of it: a sentence read from a
 * file keeps the file's closing newline, and one typed for `turn.ts` does
 * not. The record keeps what it was labelled before, and why.
 *
 * @param record - The run's record.
 * @param scenario - The scenario the run was driven as.
 * @param arm - The arm it was on.
 * @param reason - Why the run carries the wrong label.
 * @param at - When it is relabelled, as an ISO date.
 * @throws Error when the run was not driven as the scenario on the arm, or
 * already carries that label, or no reason is given.
 */
export function relabelRecord(record: RunRecord, scenario: AgentScenario, arm: Arm, reason: string, at: string): RunRecord {
  if (reason.trim() === "") {
    throw new Error("relabelling a run needs a reason, which its record keeps.");
  }
  if (record.scenario === scenario.name && record.arm === arm) {
    throw new Error(`the run is already a ${scenario.name} run on the ${arm} arm.`);
  }
  const { fixture } = armSetup(scenario, arm);
  if (record.fixture !== fixture) {
    throw new Error(`the run's project was prepared from ${record.fixture}, and ${scenario.name}'s ${arm} arm starts from ${fixture}.`);
  }
  if (record.turns.length > scenario.sentences.length) {
    throw new Error(`the run has ${String(record.turns.length)} turns, and ${scenario.name} has ${String(scenario.sentences.length)} sentences.`);
  }
  for (const [index, turn] of record.turns.entries()) {
    if (turn.line.trimEnd() !== scenario.sentences[index]?.trimEnd()) {
      throw new Error(`turn ${String(index + 1)} was not ${scenario.name}'s sentence ${String(index + 1)}.`);
    }
  }
  return { ...record, scenario: scenario.name, arm, relabelled: { from: { scenario: record.scenario, arm: record.arm }, reason, at } };
}

/**
 * Read a run's record. A record written before runs had arms names none,
 * and every such run was on today's model, so it is read as `today`.
 */
export async function readRunRecord(paths: RunPaths): Promise<RunRecord> {
  const record = JSON.parse(await readFile(paths.record, "utf8")) as Omit<RunRecord, "arm"> & { arm?: Arm };
  return { ...record, arm: record.arm ?? "today" };
}

/** Write a run's record. */
export async function writeRunRecord(paths: RunPaths, record: RunRecord): Promise<void> {
  await writeFile(paths.record, `${JSON.stringify(record, null, 2)}\n`);
}

/**
 * The environment for a tool run inside the project, such as pnpm: the
 * caller's, without what an enclosing pnpm script or Vitest run sets, so the
 * tool behaves as it would in the user's own terminal.
 */
export function toolEnv(from: NodeJS.ProcessEnv = process.env): NodeJS.ProcessEnv {
  return Object.fromEntries(Object.entries(from).filter(([key]) => !/^(npm_|pnpm_|VITEST|INIT_CWD$)/i.test(key)));
}

/** Run pnpm in a directory, as the user would in a terminal there. */
export async function pnpm(cwd: string, args: readonly string[]): Promise<{ ok: boolean; output: string }> {
  try {
    const { stdout, stderr } = await run("pnpm", [...args], { cwd, env: toolEnv(), maxBuffer: 64 * 1024 * 1024 });
    return { ok: true, output: stdout + stderr };
  } catch (error: unknown) {
    const failed = error as { stdout?: string; stderr?: string; message?: string };
    return { ok: false, output: (failed.stdout ?? "") + (failed.stderr ?? "") || (failed.message ?? String(error)) };
  }
}

/** A framework package as the run installs it. */
export interface PackedPackage {
  /** The package's name, `@liquideck/core`. */
  readonly name: string;
  /** Its version, which the project's `package.json` names. */
  readonly version: string;
  /** The tarball's file name inside `framework/`. */
  readonly tarball: string;
}

/**
 * Pack every publishable package under `packages/` into `framework/`, as
 * `pnpm publish` would: `workspace:` ranges become the versions they name.
 *
 * @param root - This repository's root, with the packages built.
 * @param framework - Where the tarballs go.
 * @returns One entry per package, by name.
 * @throws Error when a package has not been built, since its tarball would
 * carry no code.
 */
export async function packFramework(root: string, framework: string): Promise<Map<string, PackedPackage>> {
  await mkdir(framework, { recursive: true });
  const packed = new Map<string, PackedPackage>();
  const packagesDir = join(root, "packages");
  for (const entry of (await readdir(packagesDir, { withFileTypes: true })).filter((e) => e.isDirectory())) {
    const dir = join(packagesDir, entry.name);
    const manifest = JSON.parse(await readFile(join(dir, "package.json"), "utf8")) as { name: string; version: string; private?: boolean };
    if (manifest.private === true) {
      continue;
    }
    if (!(await stat(join(dir, "dist")).then(() => true, () => false))) {
      throw new Error(`${manifest.name} has not been built; run pnpm run build first.`);
    }
    const packing = await pnpm(dir, ["pack", "--pack-destination", framework]);
    const tarball = packing.output.trim().split("\n").at(-1) ?? "";
    if (!packing.ok || !tarball.endsWith(".tgz")) {
      throw new Error(`pnpm pack failed for ${manifest.name}:\n${packing.output}`);
    }
    packed.set(manifest.name, { name: manifest.name, version: manifest.version, tarball: relative(framework, tarball) });
  }
  return packed;
}

/**
 * The fixture's `package.json` as a user's: every `workspace:` dependency
 * named by the version that was packed.
 */
function standaloneManifest(manifest: Record<string, unknown>, packed: ReadonlyMap<string, PackedPackage>): Record<string, unknown> {
  const result = { ...manifest };
  for (const field of ["dependencies", "devDependencies"]) {
    const ranges = manifest[field];
    if (isRecord(ranges)) {
      result[field] = Object.fromEntries(
        Object.entries(ranges).map(([name, range]) => {
          const version = packed.get(name)?.version;
          return [name, typeof range === "string" && range.startsWith("workspace:") && version !== undefined ? `^${version}` : range];
        }),
      );
    }
  }
  return result;
}

/**
 * The fixture's `tsconfig.json` with the file it extends folded in, when that
 * file lies outside the fixture: the base's options first, the fixture's
 * over them, as `extends` would have merged them.
 */
async function standaloneTsconfig(fixtureDir: string, tsconfig: Record<string, unknown>): Promise<Record<string, unknown>> {
  const { extends: extended, ...own } = tsconfig;
  if (typeof extended !== "string") {
    return tsconfig;
  }
  const basePath = resolve(fixtureDir, extended);
  if (!relative(fixtureDir, basePath).startsWith("..")) {
    return tsconfig;
  }
  const base = JSON.parse(await readFile(basePath, "utf8")) as Record<string, unknown>;
  const options = { ...(isRecord(base["compilerOptions"]) ? base["compilerOptions"] : {}), ...(isRecord(own["compilerOptions"]) ? own["compilerOptions"] : {}) };
  return { ...(typeof base["$schema"] === "string" ? { $schema: base["$schema"] } : {}), ...own, compilerOptions: options };
}

/**
 * The project's `pnpm-workspace.yaml`: the framework from the tarballs, and
 * esbuild's install script left unrun as the workspace leaves it.
 */
function workspaceYaml(packed: ReadonlyMap<string, PackedPackage>): string {
  const overrides = [...packed.values()].map((pkg) => `  '${pkg.name}': file:../framework/${pkg.tarball}`).join("\n");
  return yaml`# The LiquiDeck framework under test, packed from the repository it was
# prepared from, in place of the registry's.
overrides:
${overrides}
# esbuild ships its binary as an optional platform package; its install script
# only double-checks that, so it is not needed.
allowBuilds:
  esbuild: false
`;
}

/** Copy a project directory, leaving out installed dependencies and build output. */
async function copyProject(from: string, to: string): Promise<void> {
  await cp(from, to, { recursive: true, filter: (source) => !IGNORED_DIRS.includes(relative(from, source).split(sep)[0] ?? "") });
}

/**
 * Prepare a run directory for a scenario on an arm: pack the framework,
 * make the arm's fixture a standalone installed project, keep its baseline,
 * copy the arm's deck-kit, and make the empty configuration directories.
 *
 * @param root - This repository's root, with the packages built.
 * @param scenario - The scenario the run is of.
 * @param dir - The run directory; must not exist, and must lie outside the
 * repository.
 * @param arm - The arm the run is on.
 * @returns The run's paths.
 * @throws Error when the scenario cannot be run on the arm, the directory
 * exists or lies inside the repository, a package is not built, the fixture
 * already carries the eval statement's file, or the install fails.
 */
export async function prepareRun(root: string, scenario: AgentScenario, dir: string, arm: Arm): Promise<RunPaths> {
  const { fixture } = armSetup(scenario, arm);
  const paths = runPaths(resolve(dir));
  const fromRoot = relative(root, paths.dir);
  if (!fromRoot.startsWith("..") && !isAbsolute(fromRoot)) {
    throw new Error(`${paths.dir} is inside the repository; a run directory must lie outside it, or pnpm and Claude Code find the repository from it.`);
  }
  if (await stat(paths.dir).then(() => true, () => false)) {
    throw new Error(`${paths.dir} already exists; a run directory holds one run, so name a new one.`);
  }
  await mkdir(dirname(paths.dir), { recursive: true });
  const packed = await packFramework(root, paths.framework);

  const fixtureDir = join(root, "fixtures", fixture);
  await copyProject(fixtureDir, paths.project);
  const manifest = JSON.parse(await readFile(join(fixtureDir, "package.json"), "utf8")) as Record<string, unknown>;
  await writeFile(join(paths.project, "package.json"), `${JSON.stringify(standaloneManifest(manifest, packed), null, 2)}\n`);
  const tsconfig = JSON.parse(await readFile(join(fixtureDir, "tsconfig.json"), "utf8")) as Record<string, unknown>;
  await writeFile(join(paths.project, "tsconfig.json"), `${JSON.stringify(await standaloneTsconfig(fixtureDir, tsconfig), null, 2)}\n`);
  await writeFile(join(paths.project, "pnpm-workspace.yaml"), workspaceYaml(packed));
  const statement = join(paths.project, EVAL_STATEMENT_FILE);
  if (await stat(statement).then(() => true, () => false)) {
    throw new Error(`${fixtureDir} already has a ${EVAL_STATEMENT_FILE}; the eval statement needs that file for itself.`);
  }
  await writeFile(statement, evalStatement(scenario));
  const installed = await pnpm(paths.project, ["install"]);
  if (!installed.ok) {
    throw new Error(`pnpm install failed in ${paths.project}:\n${installed.output}`);
  }
  await copyProject(paths.project, paths.baseline);

  await cp(join(root, deckKitDir(arm)), paths.deckKit, { recursive: true });
  await mkdir(paths.agentConfig, { recursive: true });
  await mkdir(paths.readerConfig, { recursive: true });
  const { stdout: commit } = await run("git", ["rev-parse", "HEAD"], { cwd: root });
  await writeRunRecord(paths, { scenario: scenario.name, arm, fixture, preparedAt: new Date().toISOString(), commit: commit.trim(), turns: [] });
  return paths;
}
