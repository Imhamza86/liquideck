/**
 * Command-line entry point for `pnpm run test:focused:<name>`: one package's
 * tests, against a build Nx made or restored from its local cache.
 *
 * `node scripts/vitest/focused.ts <package>... [vitest arguments]` first runs
 * `nx run-many -t build` for the named packages, which builds their workspace
 * dependencies too and replays any build whose inputs it has seen before. It
 * then records that those packages are built (`prebuilt.ts`) and runs
 * `vitest run --project <package>...` with `LIQUIDECK_TEST_PREBUILT` naming
 * them, so Vitest's global setup checks that record instead of building the
 * whole workspace. Arguments that are not package names go to Vitest, such as
 * a test file filter or `--maxWorkers=2`.
 *
 * Nx and Vitest run one after the other, never one inside the other. This is
 * a pilot for `@liquideck/core` and `@liquideck/plugin`; any other package,
 * and anything this path does not cover, is tested with `pnpm test` or
 * `pnpm run check` (see `docs/process.md`).
 */

import { spawnSync } from "node:child_process";

import { PACKAGES, PREBUILT_STAMPS, ROOT, SHARED_INPUTS } from "./ensure-built.ts";
import { PREBUILT_ENV, withDependencies, workspacePackages, writeStamps } from "./prebuilt.ts";

/** The packages the pilot covers: their builds, and their dependencies' builds, are cached by Nx. */
const PILOT = new Set(["@liquideck/core", "@liquideck/plugin"]);

/** Run `pnpm <args>` at the root with `env` added, and exit with its status if it fails. */
function run(args: readonly string[], env: Record<string, string> = {}): void {
  const base = Object.fromEntries(Object.entries(process.env).filter(([key]) => key !== PREBUILT_ENV));
  const result = spawnSync("pnpm", args, { cwd: ROOT, stdio: "inherit", env: { ...base, ...env } });
  if (result.error !== undefined) throw result.error;
  if (result.status !== 0) process.exit(result.status ?? 1);
}

const args = process.argv.slice(2).filter((arg) => arg !== "--");
const packages = workspacePackages(PACKAGES);
const selected = args.filter((arg) => packages.has(arg));
const vitestArgs = args.filter((arg) => !packages.has(arg));
const outside = selected.filter((name) => !PILOT.has(name));
if (selected.length === 0 || outside.length > 0) {
  const notInPilot = outside.length > 0 ? `${outside.join(", ")} is not in the Nx pilot; ` : "";
  console.error(`Name one or more of ${[...PILOT].join(", ")}. ${notInPilot}test other packages with pnpm test or pnpm run check.`);
  process.exit(2);
}

run(["exec", "nx", "run-many", "--targets=build", `--projects=${selected.join(",")}`, "--output-style=static"]);
writeStamps(PREBUILT_STAMPS, withDependencies(selected, packages), SHARED_INPUTS);
run(["exec", "vitest", "run", ...selected.flatMap((name) => ["--project", name]), ...vitestArgs], {
  [PREBUILT_ENV]: selected.join(","),
});
