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
 *
 * A focused run (`pnpm run test:focused:<name>`, see `prebuilt.ts`) has
 * already built its packages through Nx and sets `LIQUIDECK_TEST_PREBUILT`.
 * Then this setup builds nothing: it checks that the run selected only those
 * packages' projects and that they and their workspace dependencies are
 * exactly as that build left them, and fails the run when they are not.
 */

import { spawnSync } from "node:child_process";
import { mkdirSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import type { TestProject } from "vitest/node";

import { withLock } from "./build-lock.ts";
import { needsBuild } from "./needs-build.ts";
import { assertPrebuilt, PREBUILT_ENV } from "./prebuilt.ts";

/** The repository root. */
export const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "../..");

/** The directory holding the packages that are built. */
export const PACKAGES = join(ROOT, "packages");

/** Files shared by every package's build, which a package's own inputs do not cover. */
export const SHARED_INPUTS = [join(ROOT, "tsconfig.base.json"), join(ROOT, "api-extractor.base.json")];

/** Scratch space the workspace's tools write into; the lock lives here. */
const TEMP = join(ROOT, "temp");

/** Where a focused run records the packages it built (see `prebuilt.ts`). */
export const PREBUILT_STAMPS = join(TEMP, "prebuilt");

/**
 * Build the workspace if any package needs it, or, in a focused run, prove
 * that the packages it named are built.
 *
 * @param project - The root project; its Vitest instance lists the projects this run selected.
 * @throws Error when the build fails, so no test runs against a partial build, or when a focused run's packages are not ready.
 */
export default async function setup(project: TestProject): Promise<void> {
  const prebuilt = process.env[PREBUILT_ENV];
  if (prebuilt !== undefined) {
    const names = prebuilt.split(",").map((name) => name.trim()).filter((name) => name !== "");
    const selected = project.vitest.projects.map((each) => each.name);
    try {
      assertPrebuilt(names, selected, PACKAGES, PREBUILT_STAMPS, SHARED_INPUTS);
    } catch (error) {
      // Vitest 5 can fail while source-mapping an error thrown here and print
      // only its own TypeError, so the reason is printed first.
      console.error(`\n${(error as Error).message}\n`);
      throw error;
    }
    return;
  }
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
