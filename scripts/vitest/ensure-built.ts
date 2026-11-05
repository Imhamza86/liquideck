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
 * uses, and only when `needsBuild` says so. Test runs can start together
 * (`pnpm -r test`), so the build is taken under a lock and re-decided once the
 * lock is held: a run that waited finds the build already done.
 */

import { spawnSync } from "node:child_process";
import { mkdirSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { withLock } from "./build-lock.ts";
import { needsBuild } from "./needs-build.ts";

/** The repository root. */
const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "../..");

/** The directory holding the packages that are built. */
const PACKAGES = join(ROOT, "packages");

/** Files shared by every package's build, which a package's own inputs do not cover. */
const SHARED_INPUTS = [join(ROOT, "tsconfig.base.json"), join(ROOT, "api-extractor.base.json")];

/** Scratch space the workspace's tools write into; the lock lives here. */
const TEMP = join(ROOT, "temp");

/**
 * Build the workspace if any package needs it.
 *
 * @throws Error when the build fails, so no test runs against a partial build.
 */
export default async function setup(): Promise<void> {
  if (!needsBuild(PACKAGES, SHARED_INPUTS)) return;
  mkdirSync(TEMP, { recursive: true });
  await withLock(join(TEMP, "test-build.lock"), () => {
    if (!needsBuild(PACKAGES, SHARED_INPUTS)) return;
    const build = spawnSync("pnpm", ["run", "build"], { cwd: ROOT, encoding: "utf8" });
    if (build.status !== 0) {
      throw new Error(
        `pnpm run build failed (exit ${String(build.status)}), so the tests cannot run:\n${build.stdout}\n${build.stderr}`,
      );
    }
  });
}
