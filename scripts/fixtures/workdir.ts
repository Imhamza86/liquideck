/**
 * Work copies of fixture projects.
 *
 * A scenario never touches the fixture itself. The runner copies the fixture
 * to a work directory, links the fixture's installed `node_modules` into the
 * copy so the framework packages resolve without an install, applies the
 * change there, and later diffs the copy against the fixture to see exactly
 * what changed. A later agent eval prepares a copy the same way and lets the
 * agent work in it instead of applying a recorded change.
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
  await symlink(join(fixtureDir, "node_modules"), join(workdir, "node_modules"), "dir");
}

/**
 * Apply a recorded change to a work copy: copy the overlay over it, then
 * delete the removed files.
 *
 * @param workdir - The work copy.
 * @param changeDir - The overlay: a directory mirroring the project.
 * @param remove - Files to delete, relative to the project root.
 */
export async function applyChange(workdir: string, changeDir: string, remove: readonly string[]): Promise<void> {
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
