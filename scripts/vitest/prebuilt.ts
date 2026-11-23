/**
 * Proof that a focused test run's packages are built, so Vitest's global
 * setup can skip the workspace-wide build for that run without guessing.
 *
 * `pnpm run test:focused:<name>` (`scripts/vitest/focused.ts`) builds the
 * selected packages and their workspace dependencies through Nx, which may
 * restore them from its local cache. A restored file keeps the modification
 * time it had when it was first built, and packages outside the selection
 * stay unbuilt, so the modification-time rule in `needs-build.ts` would call
 * the workspace stale and rebuild all of it. Instead, once Nx has succeeded,
 * the entry point records a digest of each package's build inputs and of its
 * `dist/`. It then runs Vitest with `LIQUIDECK_TEST_PREBUILT` naming the
 * selection, and the global setup checks that every recorded digest still
 * matches. Anything missing or changed fails the run loudly; nothing is
 * skipped silently and nothing is built.
 */

import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { join, relative } from "node:path";

import { packageInputs } from "./needs-build.ts";

/** The variable naming the packages a focused run has proven built, comma-separated. */
export const PREBUILT_ENV = "LIQUIDECK_TEST_PREBUILT";

/** A workspace package under `packages/`: its name, directory and the workspace packages it depends on. */
export interface WorkspacePackage {
  /** The package's name, such as `@liquideck/core`. */
  readonly name: string;
  /** Its directory. */
  readonly dir: string;
  /** The names of the workspace packages it depends on (`workspace:` ranges). */
  readonly dependencies: readonly string[];
}

/** What a package's stamp records: digests of its build inputs and of its `dist/`. */
interface Stamp {
  readonly name: string;
  readonly inputs: string;
  readonly dist: string;
}

/** The packages under `packagesDir`, by name. */
export function workspacePackages(packagesDir: string): Map<string, WorkspacePackage> {
  const found = new Map<string, WorkspacePackage>();
  for (const entry of readdirSync(packagesDir, { withFileTypes: true })) {
    if (!entry.isDirectory()) continue;
    const dir = join(packagesDir, entry.name);
    const manifestPath = join(dir, "package.json");
    if (!existsSync(manifestPath)) continue;
    const manifest = JSON.parse(readFileSync(manifestPath, "utf8")) as {
      name: string;
      dependencies?: Record<string, string>;
      devDependencies?: Record<string, string>;
      peerDependencies?: Record<string, string>;
    };
    const ranges = { ...manifest.peerDependencies, ...manifest.devDependencies, ...manifest.dependencies };
    const dependencies = Object.entries(ranges)
      .filter(([, range]) => range.startsWith("workspace:"))
      .map(([name]) => name)
      .sort();
    found.set(manifest.name, { name: manifest.name, dir, dependencies });
  }
  return found;
}

/**
 * The named packages and every workspace package they depend on, directly or
 * not, in name order.
 *
 * @throws Error when a name is not a package under `packages/`.
 */
export function withDependencies(names: readonly string[], packages: ReadonlyMap<string, WorkspacePackage>): WorkspacePackage[] {
  const seen = new Map<string, WorkspacePackage>();
  const visit = (name: string): void => {
    if (seen.has(name)) return;
    const pkg = packages.get(name);
    if (pkg === undefined) throw new Error(`${name} is not a package under packages/.`);
    seen.set(name, pkg);
    pkg.dependencies.forEach(visit);
  };
  names.forEach(visit);
  return [...seen.values()].sort((a, b) => a.name.localeCompare(b.name));
}

/** Every file under `path` (itself, when it is a file), sorted. */
function filesUnder(path: string): string[] {
  if (!existsSync(path)) return [];
  if (!statSync(path).isDirectory()) return [path];
  return readdirSync(path)
    .sort()
    .flatMap((name) => filesUnder(join(path, name)));
}

/** A digest of the names, relative to `base`, and contents of every file under `paths`. */
function digest(base: string, paths: readonly string[]): string {
  const hash = createHash("sha256");
  for (const file of paths.flatMap(filesUnder)) {
    hash.update(relative(base, file)).update("\0").update(readFileSync(file)).update("\0");
  }
  return hash.digest("hex");
}

/** What the stamp of `pkg` would record now. */
function currentStamp(pkg: WorkspacePackage, sharedInputs: readonly string[]): Stamp {
  return {
    name: pkg.name,
    inputs: digest(pkg.dir, packageInputs(pkg.dir, sharedInputs)),
    dist: digest(pkg.dir, [join(pkg.dir, "dist")]),
  };
}

/** Where the stamp of `pkg` is kept under `stampDir`. */
function stampPath(stampDir: string, pkg: WorkspacePackage): string {
  return join(stampDir, `${pkg.name.replace(/^@/, "").replace("/", "__")}.json`);
}

/**
 * Record, for each of `packages`, digests of its build inputs and its `dist/`.
 * Call it only once their build has just succeeded.
 *
 * @param stampDir - The directory the stamps are written to; created if missing.
 */
export function writeStamps(stampDir: string, packages: readonly WorkspacePackage[], sharedInputs: readonly string[]): void {
  mkdirSync(stampDir, { recursive: true });
  for (const pkg of packages) {
    if (!existsSync(join(pkg.dir, "dist", "index.js"))) throw new Error(`${pkg.name} has no dist/index.js after its build.`);
    writeFileSync(stampPath(stampDir, pkg), `${JSON.stringify(currentStamp(pkg, sharedInputs), null, 2)}\n`);
  }
}

/**
 * Why each of `packages` cannot be trusted as built: no stamp, or inputs or
 * `dist/` that changed since it was written. Empty when all are ready.
 */
export function unready(stampDir: string, packages: readonly WorkspacePackage[], sharedInputs: readonly string[]): string[] {
  return packages.flatMap((pkg) => {
    const path = stampPath(stampDir, pkg);
    if (!existsSync(path)) return [`${pkg.name}: no record of a build by the focused entry point`];
    const recorded = JSON.parse(readFileSync(path, "utf8")) as Stamp;
    const now = currentStamp(pkg, sharedInputs);
    if (recorded.inputs !== now.inputs) return [`${pkg.name}: its sources or build configuration changed after it was built`];
    if (recorded.dist !== now.dist) return [`${pkg.name}: its dist/ changed or was removed after it was built`];
    return [];
  });
}

/**
 * Check a focused run before its tests start.
 *
 * @param prebuilt - The packages named in `LIQUIDECK_TEST_PREBUILT`.
 * @param selected - The Vitest projects this run selected.
 * @throws Error when a selected project is not one of `prebuilt`, or when any of `prebuilt` or their workspace dependencies is not ready.
 */
export function assertPrebuilt(
  prebuilt: readonly string[],
  selected: readonly string[],
  packagesDir: string,
  stampDir: string,
  sharedInputs: readonly string[],
): void {
  const outside = selected.filter((name) => !prebuilt.includes(name));
  if (prebuilt.length === 0 || outside.length > 0) {
    throw new Error(
      `${PREBUILT_ENV}=${prebuilt.join(",")} does not cover the selected Vitest project(s) ${outside.join(", ")}. ` +
        `Run them through pnpm run test:focused:<name>, or unset ${PREBUILT_ENV} so the global setup builds the workspace.`,
    );
  }
  const reasons = unready(stampDir, withDependencies(prebuilt, workspacePackages(packagesDir)), sharedInputs);
  if (reasons.length > 0) {
    throw new Error(
      `${PREBUILT_ENV} says these packages are built, but they are not ready:\n  ${reasons.join("\n  ")}\n` +
        `Run pnpm run test:focused:<name> again, which builds them first, or unset ${PREBUILT_ENV} so the global setup builds the workspace.`,
    );
  }
}
