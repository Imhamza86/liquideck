/**
 * Vitest global setup: the workspace's packages are built before any test runs.
 *
 * Some tests run a package the way a consumer does, from its `exports` and
 * `bin` at `dist/`: the command-line tools as subprocesses, the pack command
 * resolving `@liquideck/core` through Node, the simulator serving its compiled
 * page, an eval installing packed tarballs. They can only run against a build.
 * This setup makes that build part of `pnpm test`, so a fresh checkout needs
 * no separate step and a test never runs against output older than its source.
 *
 * It builds with the workspace's own `build` script, the one `pnpm run check`
 * uses, and only when some package's output is missing or older than its
 * inputs, so a run on an up-to-date tree adds one directory scan.
 */

import { spawnSync } from "node:child_process";
import { existsSync, readdirSync, statSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

/** The repository root. */
const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "../..");

/** The directory holding the packages that are built. */
const PACKAGES = join(ROOT, "packages");

/** The build output a package's freshness is judged by: its main entry. */
const OUTPUT_MARKER = join("dist", "index.js");

/** The newest modification time under `path`, in milliseconds; `0` when it holds no file. */
function newestMtime(path: string): number {
  if (!existsSync(path)) return 0;
  const stats = statSync(path);
  if (!stats.isDirectory()) return stats.mtimeMs;
  return readdirSync(path).reduce((newest, name) => Math.max(newest, newestMtime(join(path, name))), 0);
}

/** Whether the build output of the package in `dir` is missing or older than what it is built from. */
function isStale(dir: string): boolean {
  const marker = join(dir, OUTPUT_MARKER);
  if (!existsSync(marker)) return true;
  const builtAt = statSync(marker).mtimeMs;
  const inputs = [
    join(dir, "src"),
    join(dir, "package.json"),
    join(dir, "tsconfig.build.json"),
    ...readdirSync(dir)
      .filter((name) => name.startsWith("api-extractor") && name.endsWith(".json"))
      .map((name) => join(dir, name)),
  ];
  return inputs.some((input) => newestMtime(input) > builtAt);
}

/**
 * Build the workspace if any package is missing its output or has an input
 * newer than it. A stale package makes its dependents stale too, so the
 * build is of the whole workspace.
 *
 * @throws Error when the build fails, so no test runs against a partial build.
 */
export default function setup(): void {
  const stale = readdirSync(PACKAGES, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .some((entry) => isStale(join(PACKAGES, entry.name)));
  if (!stale) return;
  const build = spawnSync("pnpm", ["run", "build"], { cwd: ROOT, encoding: "utf8" });
  if (build.status !== 0) {
    throw new Error(
      `pnpm run build failed (exit ${String(build.status)}), so the tests cannot run:\n${build.stdout}\n${build.stderr}`,
    );
  }
}
