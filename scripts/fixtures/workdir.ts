/**
 * Work copies of fixture projects.
 *
 * A scenario never touches the fixture itself. The runner copies the fixture
 * to a work directory, links each package the fixture has installed into the
 * copy's own `node_modules` so the framework packages resolve without an
 * install, applies the
 * change there, and later diffs the copy against the fixture to see exactly
 * what changed. A later agent eval prepares a copy the same way and lets the
 * agent work in it instead of applying a recorded change.
 *
 * A run never changes what the fixture has installed. The copy's
 * `node_modules` is a real directory, so what a run adds to it (a test
 * runner's cache) stays in the copy, and a recorded change may not name a
 * path inside it, since a path through one of the links would write or delete
 * in the installed package itself.
 *
 * Work directories live directly under the workspace's `temp/`, two levels
 * below the root like the fixture itself, so a fixture's relative
 * `tsconfig.json` `extends` resolves the same way from the copy.
 */

import { cp, mkdir, readdir, readFile, rm, symlink } from "node:fs/promises";
import { dirname, join, relative, sep } from "node:path";

/**
 * Directories that are neither part of a project's sources nor of a change:
 * installed dependencies, and build output the checks themselves write.
 */
export const IGNORED_DIRS: readonly string[] = ["node_modules", "dist"];

/**
 * The paths a change touched, relative to the project root, with `/`
 * separators, each list sorted.
 */
export interface ChangedPaths {
  /** Files present in the copy but not in the fixture. */
  readonly added: readonly string[];
  /** Files present in both whose contents differ. */
  readonly modified: readonly string[];
  /** Files present in the fixture but not in the copy. */
  readonly deleted: readonly string[];
}

/**
 * Copy a fixture to a fresh work directory and link its dependencies.
 *
 * The copy's `node_modules` is a new directory holding one link per entry of
 * the fixture's packages and `.bin`, so the packages resolve while the directory itself is the
 * copy's own. A fixture without a `node_modules` gets a copy without one.
 *
 * Any previous copy at `workdir` is removed first.
 *
 * @param fixtureDir - The fixture's directory, an installed workspace package.
 * @param workdir - Where the copy goes.
 */
export async function prepareWorkdir(fixtureDir: string, workdir: string): Promise<void> {
  await rm(workdir, { recursive: true, force: true });
  await mkdir(dirname(workdir), { recursive: true });
  await cp(fixtureDir, workdir, {
    recursive: true,
    filter: (source) => !IGNORED_DIRS.includes(relative(fixtureDir, source).split(sep)[0] ?? ""),
  });
  const installed = await readdir(join(fixtureDir, "node_modules")).catch(() => undefined);
  if (installed === undefined) {
    return;
  }
  await mkdir(join(workdir, "node_modules"));
  for (const entry of installed.filter(isPackageEntry)) {
    await symlink(join(fixtureDir, "node_modules", entry), join(workdir, "node_modules", entry));
  }
}

/**
 * Whether an entry of a `node_modules` is something a run resolves from: a
 * package, or `.bin`. Other dot-entries (`.vite`, `.pnpm`, `.modules.yaml`)
 * are the installer's and the tools' own state; linking one would let a run
 * write into it, so the copy gets none.
 */
function isPackageEntry(entry: string): boolean {
  return !entry.startsWith(".") || entry === ".bin";
}

/** Whether a path, relative to the project root, lies in an installed-dependencies directory. */
function isInstalledPath(path: string): boolean {
  return path.split(/[\\/]/)[0] === "node_modules";
}

/**
 * Apply a recorded change to a work copy: copy the overlay over it, then
 * delete the removed files.
 *
 * @param workdir - The work copy.
 * @param changeDir - The overlay: a directory mirroring the project.
 * @param remove - Files to delete, relative to the project root.
 * @throws When the overlay has a `node_modules` entry or `remove` names a path
 *   inside `node_modules`: those paths lead through links into what the
 *   fixture has installed. Nothing is applied in that case.
 */
export async function applyChange(workdir: string, changeDir: string, remove: readonly string[]): Promise<void> {
  const touching = [...(await readdir(changeDir).catch(() => [])).filter(isInstalledPath), ...remove.filter(isInstalledPath)];
  if (touching.length > 0) {
    throw new Error(`a recorded change may not touch node_modules, which holds what the fixture has installed: ${touching.join(", ")}`);
  }
  await cp(changeDir, workdir, { recursive: true, force: true });
  for (const path of remove) {
    await rm(join(workdir, path), { force: true });
  }
}

/** Every file under a directory, as `/`-separated paths relative to it, skipping ignored directories. */
async function filesUnder(dir: string): Promise<Map<string, string>> {
  const files = new Map<string, string>();
  async function walk(current: string): Promise<void> {
    for (const entry of await readdir(current, { withFileTypes: true })) {
      const path = join(current, entry.name);
      if (entry.isDirectory()) {
        if (!IGNORED_DIRS.includes(entry.name)) {
          await walk(path);
        }
      } else if (entry.isFile()) {
        files.set(relative(dir, path).split(sep).join("/"), path);
      }
    }
  }
  await walk(dir);
  return files;
}

/**
 * What differs between a fixture and a work copy, file by file.
 *
 * @param fixtureDir - The fixture.
 * @param workdir - The work copy.
 * @returns The added, modified and deleted paths.
 */
export async function changedPaths(fixtureDir: string, workdir: string): Promise<ChangedPaths> {
  const before = await filesUnder(fixtureDir);
  const after = await filesUnder(workdir);
  const added: string[] = [];
  const modified: string[] = [];
  const deleted: string[] = [];
  for (const [path, afterFile] of after) {
    const beforeFile = before.get(path);
    if (beforeFile === undefined) {
      added.push(path);
    } else if (!(await readFile(beforeFile)).equals(await readFile(afterFile))) {
      modified.push(path);
    }
  }
  for (const path of before.keys()) {
    if (!after.has(path)) {
      deleted.push(path);
    }
  }
  const byName = (a: string, b: string): number => a.localeCompare(b);
  return { added: added.sort(byName), modified: modified.sort(byName), deleted: deleted.sort(byName) };
}
