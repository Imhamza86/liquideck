/**
 * The code a run was scored on, kept beside its results file.
 *
 * A run's directory is temporary, so once it is gone nothing else shows the
 * code the results describe, and a later ticket can only approximate it. The
 * scorer therefore copies the two directories the agent's work lives in,
 * `project/src` and `project/test`, to `results/code/<run>/`, where `<run>`
 * is the results file's name without `.json`, the way `results/grades/<run>.json`
 * sits beside its results file.
 *
 * Only those two directories are copied, never the project as a whole, so no
 * manifest, lockfile, configuration or installed dependency is committed by
 * accident, and a kept copy holds no `package.json` for the workspace's tools
 * to take for a package. Installed dependencies and build output are left out
 * of the copy wherever they sit under the two directories. The copy is code
 * to read and quote; it does not belong to the workspace and is not built,
 * linted, type-checked or tested by it.
 */

import { cp, mkdir, rm, stat } from "node:fs/promises";
import { basename, dirname, join, relative, sep } from "node:path";

import { IGNORED_DIRS } from "../fixtures/workdir.ts";
import type { RunPaths } from "./run-dir.ts";

/** The directories of a run's project that are kept, relative to the project. */
export const KEPT_DIRS = ["src", "test"] as const;

/** The directory under `results/` that holds every run's kept code. */
export const KEPT_CODE_DIR = "code";

/**
 * Where a run's kept code goes.
 *
 * @param resultsFile - The run's results file, `results/<run>.json`.
 * @returns `results/code/<run>/`, beside the results file.
 */
export function keptCodeDir(resultsFile: string): string {
  return join(dirname(resultsFile), KEPT_CODE_DIR, basename(resultsFile, ".json"));
}

/**
 * Keep a copy of the code a run was scored on, replacing any earlier copy of
 * the same run so the kept code is the project as last scored.
 *
 * @param paths - The run.
 * @param resultsFile - The run's results file.
 * @returns Where the copy is, and which of {@link KEPT_DIRS} it holds.
 * @throws Error when the project has none of them, since there would be no
 * code to keep.
 */
export async function keepCode(paths: RunPaths, resultsFile: string): Promise<{ readonly dir: string; readonly kept: readonly string[] }> {
  const dir = keptCodeDir(resultsFile);
  const present: string[] = [];
  for (const name of KEPT_DIRS) {
    if (await stat(join(paths.project, name)).then((entry) => entry.isDirectory(), () => false)) {
      present.push(name);
    }
  }
  if (present.length === 0) {
    throw new Error(`${paths.project} has no ${KEPT_DIRS.join(" or ")} directory, so there is no code to keep.`);
  }
  await rm(dir, { recursive: true, force: true });
  await mkdir(dir, { recursive: true });
  for (const name of present) {
    const from = join(paths.project, name);
    await cp(from, join(dir, name), {
      recursive: true,
      filter: (source) => !relative(from, source).split(sep).some((part) => IGNORED_DIRS.includes(part)),
    });
  }
  return { dir, kept: present };
}
