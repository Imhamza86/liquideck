/**
 * Whether the workspace's packages have to be built before tests run.
 *
 * A package needs building when its build output is missing, or when anything
 * it is built from is newer than that output. Nothing here runs a build: the
 * decision is separate so it can be proven on a temporary directory.
 */

import { existsSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";

/** The build output a package's freshness is judged by: its main entry. */
const OUTPUT_MARKER = join("dist", "index.js");

/** The newest modification time under `path`, in milliseconds; `0` when it holds no file. */
function newestMtime(path: string): number {
  if (!existsSync(path)) return 0;
  const stats = statSync(path);
  if (!stats.isDirectory()) return stats.mtimeMs;
  return readdirSync(path).reduce((newest, name) => Math.max(newest, newestMtime(join(path, name))), 0);
}

/**
 * The paths the build of the package in `dir` reads, as files or directories:
 * `src/`, `package.json`, `tsconfig.build.json`, every `api-extractor*.json`
 * and `sharedInputs`.
 *
 * @param dir - A package's directory.
 * @param sharedInputs - Files outside the package that every package's build reads, such as the base `tsconfig`.
 */
export function packageInputs(dir: string, sharedInputs: readonly string[] = []): string[] {
  return [
    join(dir, "src"),
    join(dir, "package.json"),
    join(dir, "tsconfig.build.json"),
    ...sharedInputs,
    ...readdirSync(dir)
      .filter((name) => name.startsWith("api-extractor") && name.endsWith(".json"))
      .map((name) => join(dir, name)),
  ];
}

/**
 * Whether the build output of the package in `dir` is missing or older than
 * its inputs (see `packageInputs`).
 *
 * @param dir - A package's directory.
 * @param sharedInputs - Files outside the package that every package's build reads, such as the base `tsconfig`.
 */
export function isPackageStale(dir: string, sharedInputs: readonly string[] = []): boolean {
  const marker = join(dir, OUTPUT_MARKER);
  if (!existsSync(marker)) return true;
  const builtAt = statSync(marker).mtimeMs;
  return packageInputs(dir, sharedInputs).some((input) => newestMtime(input) > builtAt);
}

/**
 * Whether any package under `packagesDir` is stale. One stale package makes
 * its dependents stale too, so the answer is for the workspace as a whole.
 *
 * @param packagesDir - The directory whose child directories are the packages.
 * @param sharedInputs - Files outside the packages that every package's build reads; a change to one rebuilds all.
 */
export function needsBuild(packagesDir: string, sharedInputs: readonly string[] = []): boolean {
  return readdirSync(packagesDir, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .some((entry) => isPackageStale(join(packagesDir, entry.name), sharedInputs));
}
