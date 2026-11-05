/**
 * The seal the scorer runs a run's code under: a macOS sandbox (Seatbelt,
 * applied with `/usr/bin/sandbox-exec`) and an environment of the run's own.
 *
 * Scoring a run executes code an agent wrote: the deck's modules and what
 * they import, the project's `tsc` and `vitest` and their configuration, and
 * the tests. So every one of those runs in a sealed process, and the process
 * that scores only reads back data (see `sealed-runner.ts`).
 *
 * The profile denies by default, then allows only what a Node process
 * needs to run the run's project:
 *
 * - **Reads**: the root directory itself, the system's libraries and
 *   time-zone data, the one Node binary that runs the checks (not the
 *   version manager's directory around it), the scorer's own child modules
 *   and the bundler it uses, named file by file or by their package's
 *   directory, and the run directory. Nothing else: not the supervisor's
 *   home, the secret store, the Keychain's files, another run, or a
 *   credential kept in a file anywhere. A file's metadata (that it exists,
 *   its size) stays readable everywhere, as module resolution needs it.
 * - **Writes**: the run's project and its scoring directory, and
 *   `/dev/null`.
 * - **Programs**: Node, the bundler's binary, and programs under the run's
 *   project's `node_modules`. Each runs under the same seal.
 * - **Nothing else**: no network of any kind, no Mach service (so no Apple
 *   Event, no Launch Services, no Keychain or pasteboard), and no other
 *   process to inspect or signal, only those of the same seal.
 *
 * The environment is built, never inherited: the run's home as `HOME`, a
 * temporary directory inside the run, a `PATH` of Node's directory and the
 * system's, and no credential.
 */

import { execFile } from "node:child_process";
import { mkdir, realpath, rm, stat, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";

import type { RunPaths } from "./run-dir.ts";

const run = promisify(execFile);

/** The program that applies a Seatbelt profile and runs a command under it. */
export const SANDBOX_EXEC = "/usr/bin/sandbox-exec";

/**
 * What the system lets every sealed process read: the root directory
 * itself (Node reads it as it resolves its working directory), the
 * system's libraries and frameworks, the dynamic linker's shared cache,
 * time-zone data, and the devices a program reads to start.
 */
export const SYSTEM_READS = {
  files: ["/", "/dev/null", "/dev/random", "/dev/urandom", "/private/etc/localtime"],
  dirs: ["/usr/lib", "/usr/share", "/System", "/private/var/db/dyld", "/private/var/db/timezone", "/Library/Apple"],
} as const;

/** The scorer's modules the sealed child runs, from this repository's root: `scoring-child.ts` and everything it imports. */
export const CHILD_MODULES = ["scripts/evals/scoring-child.ts", "scripts/evals/wire.ts", "scripts/fixtures/deck.ts", "scripts/fixtures/load-deck.ts", "scripts/fixtures/scenario.ts"] as const;

/** Where a sealed process may read, write and run programs, every path as the operating system resolves it. */
export interface SealedPlaces {
  /** The Node binary that runs the checks. */
  readonly node: string;
  /** Files and directories it may read, besides {@link SYSTEM_READS}. */
  readonly reads: {
    readonly files: readonly string[];
    readonly dirs: readonly string[];
  };
  /** Directories it may write under. */
  readonly writes: readonly string[];
  /** Programs it may run besides Node: files, and directories whose programs it may run. */
  readonly runs: {
    readonly files: readonly string[];
    readonly dirs: readonly string[];
  };
}

/** A path as a Seatbelt string literal. */
function quoted(path: string): string {
  return `"${path.replaceAll("\\", "\\\\").replaceAll('"', '\\"')}"`;
}

/**
 * The Seatbelt profile for a sealed process (see the module comment). Rules
 * are matched last to first, so the denial of everything comes first.
 *
 * @param places - Where it may read, write and run programs.
 * @returns The profile, in Seatbelt's profile language.
 */
export function sealProfile(places: SealedPlaces): string {
  const filters = (files: readonly string[], dirs: readonly string[]): string => [...files.map((file) => `(literal ${quoted(file)})`), ...dirs.map((dir) => `(subpath ${quoted(dir)})`)].join("\n  ");
  return [
    "(version 1)",
    "(deny default)",
    "(allow process-fork)",
    `(allow process-exec\n  ${filters([places.node, ...places.runs.files], places.runs.dirs)})`,
    "(allow file-read-metadata)",
    `(allow file-read*\n  ${filters([...SYSTEM_READS.files, places.node, ...places.reads.files], [...SYSTEM_READS.dirs, ...places.reads.dirs])})`,
    `(allow file-write*\n  ${filters(["/dev/null"], places.writes)})`,
    "(allow sysctl-read)",
    "(allow process-info* (target same-sandbox))",
    "(allow signal (target same-sandbox))",
    "",
  ].join("\n");
}

/** This repository's root, where the scorer's modules are. */
const ROOT = fileURLToPath(new URL("../../", import.meta.url));

/** The bundler's package directory and its binary's, as the operating system resolves them. */
async function bundlerPlaces(): Promise<{ dirs: string[]; binary: string }> {
  const fromLoader = createRequire(join(ROOT, "scripts", "fixtures", "load-deck.ts"));
  const main = await realpath(fromLoader.resolve("esbuild"));
  const fromEsbuild = createRequire(main);
  const binary = await realpath(fromEsbuild.resolve(`@esbuild/${process.platform}-${process.arch}/bin/esbuild`));
  // .../node_modules/esbuild/lib/main.js and .../node_modules/@esbuild/<platform>/bin/esbuild: each package's own directory.
  return { dirs: [dirname(dirname(main)), dirname(dirname(binary))], binary };
}

/** The scoring directory's temporary directory, the sealed process's `TMPDIR`. */
function scoringTmp(paths: RunPaths): string {
  return join(paths.scoring, "tmp");
}

/**
 * Where a run's sealed processes may read, write and run programs: the run
 * directory, the project and the scoring directory, the scorer's child
 * modules and bundler, and the Node running this process.
 *
 * @param paths - The run, whose directories must exist.
 */
export async function runPlaces(paths: RunPaths): Promise<SealedPlaces> {
  const bundler = await bundlerPlaces();
  const runDir = await realpath(paths.dir);
  const project = await realpath(paths.project);
  const files = await Promise.all([join(ROOT, "package.json"), ...CHILD_MODULES.map((module) => join(ROOT, module))].map((file) => realpath(file)));
  return {
    node: await realpath(process.execPath),
    reads: { files, dirs: [...bundler.dirs, runDir] },
    writes: [project, await realpath(paths.scoring)],
    runs: { files: [bundler.binary], dirs: [join(project, "node_modules")] },
  };
}

/**
 * The environment of a sealed process: the run's home, a temporary
 * directory inside the run, Node's directory and the system's on `PATH`,
 * the locale, and a time zone when one is given. Nothing else of the
 * supervisor's, so no credential.
 *
 * @param paths - The run.
 * @param zone - The time zone, or `undefined` for the machine's.
 * @param from - The supervisor's environment, read for the locale only.
 */
export function sealedEnv(paths: RunPaths, zone: string | undefined, from: NodeJS.ProcessEnv = process.env): Record<string, string> {
  const env: Record<string, string> = {
    HOME: paths.agentHome,
    TMPDIR: scoringTmp(paths),
    PATH: [dirname(process.execPath), "/usr/bin", "/bin"].join(":"),
  };
  for (const name of ["LANG", "LC_ALL", "LC_CTYPE"]) {
    const value = from[name];
    if (value !== undefined) {
      env[name] = value;
    }
  }
  if (zone !== undefined) {
    env["TZ"] = zone;
  }
  return env;
}

/**
 * Whether a seal can apply on this machine at all: macOS, with
 * `sandbox-exec`, in a process not already sandboxed. Scoring never asks
 * this; it calls {@link prepareSeal}, which refuses. A test asks it to choose
 * between judging its own project sealed and judging it in process.
 */
export async function sealApplies(): Promise<boolean> {
  if (process.platform !== "darwin") {
    return false;
  }
  return run(SANDBOX_EXEC, ["-p", "(version 1)(allow default)", "/usr/bin/true"]).then(
    () => true,
    () => false,
  );
}

/**
 * Write a run's profile, after checking that the seal applies here, and
 * return how to start a sealed command.
 *
 * The check runs a sealed Node that tries to list the supervisor's real
 * home and to write a file beside the run directory, and expects both
 * refused. A seal that cannot apply (another platform, no
 * `sandbox-exec`, a process already sandboxed, which cannot apply another)
 * or that lets either through is a refusal to score, never a fallback.
 *
 * @param paths - The run.
 * @param realHome - The supervisor's real home.
 * @returns The command and arguments that run a program sealed.
 * @throws Error when the seal does not apply.
 */
export async function prepareSeal(paths: RunPaths, realHome: string = homedir()): Promise<{ readonly command: string; readonly prefix: readonly string[] }> {
  if (
    process.platform !== "darwin" ||
    !(await stat(SANDBOX_EXEC).then(
      (entry) => entry.isFile(),
      () => false,
    ))
  ) {
    throw new Error(`Refusing to score: the scorer runs a run's code only under ${SANDBOX_EXEC}, macOS's sandbox, which this machine (${process.platform}) does not have.`);
  }
  await mkdir(scoringTmp(paths), { recursive: true });
  const profile = join(paths.scoring, "seal.sb");
  await writeFile(profile, sealProfile(await runPlaces(paths)));
  const prefix = ["-f", profile, await realpath(process.execPath)];
  const outside = join(dirname(await realpath(paths.dir)), `seal-probe-${String(process.pid)}`);
  const probe = `
    const fs = require("node:fs");
    const refused = (act) => { try { act(); return false; } catch (error) { return error.code === "EPERM" || error.code === "EACCES"; } };
    console.log(JSON.stringify({ home: refused(() => fs.readdirSync(${JSON.stringify(realHome)})), write: refused(() => fs.writeFileSync(${JSON.stringify(outside)}, "")) }));`;
  const seen = await run(SANDBOX_EXEC, [...prefix, "-e", probe], {
    cwd: paths.project,
    env: sealedEnv(paths, undefined),
  }).then(
    ({ stdout }) => stdout.trim(),
    (error: unknown) => `failed: ${error instanceof Error ? error.message : String(error)}`,
  );
  await rm(outside, { force: true });
  if (seen !== JSON.stringify({ home: true, write: true })) {
    throw new Error(`Refusing to score: the seal did not hold. A sealed Node should be refused ${realHome} and a write beside the run, and reported ${seen}.`);
  }
  return { command: SANDBOX_EXEC, prefix };
}
