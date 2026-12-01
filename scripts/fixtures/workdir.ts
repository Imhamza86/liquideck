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
 *
 * Scope checks compare links as project entries. Consumers that open changed
 * paths as regular files use a separate diff over the regular-file inventory.
 */

import { cp, lstat, mkdir, readdir, readFile, readlink, rm, symlink } from "node:fs/promises";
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
  /** Entries present only in the copy. */
  readonly added: readonly string[];
  /** Entries present in both whose kind, file contents or link target differs. */
  readonly modified: readonly string[];
  /** Entries present only in the fixture. */
  readonly deleted: readonly string[];
}

/** Root `node_modules` belongs to dependency setup. Elsewhere, only real generated directories are ignored. */
function isIgnoredProjectEntry(name: string, atRoot: boolean, isDirectory: boolean): boolean {
  return (atRoot && name === "node_modules") || (isDirectory && IGNORED_DIRS.includes(name));
}

/**
 * Copy project entries for a work directory or scope baseline. At the root,
 * both copies use the inventory's exclusions for installs and build output.
 * Links keep their stored targets.
 *
 * @internal
 */
export async function copyProjectEntries(from: string, to: string): Promise<void> {
  await cp(from, to, {
    recursive: true,
    verbatimSymlinks: true,
    async filter(source) {
      const path = relative(from, source);
      return !IGNORED_DIRS.includes(path) || !isIgnoredProjectEntry(path, true, (await lstat(source)).isDirectory());
    },
  });
}

/**
 * Copy a fixture to a fresh work directory and link its dependencies.
 *
 * The copy's `node_modules` is a new directory holding one link per entry of
 * the fixture's packages and `.bin`, so the packages resolve while the directory itself is the
 * copy's own. A fixture without a `node_modules` gets a copy without one.
 *
 * Any previous copy at `workdir` is removed first. Project links keep their
 * stored target text so scope comparisons start from the same entries.
 *
 * @param fixtureDir - The fixture's directory, an installed workspace package.
 * @param workdir - Where the copy goes.
 */
export async function prepareWorkdir(fixtureDir: string, workdir: string): Promise<void> {
  await rm(workdir, { recursive: true, force: true });
  await mkdir(dirname(workdir), { recursive: true });
  await copyProjectEntries(fixtureDir, workdir);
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

/** Remove a work-copy entry by name, allowing a link only at the final component. */
async function removeWorkEntry(workdir: string, path: string): Promise<void> {
  let parent = workdir;
  for (const segment of path.split("/").slice(0, -1)) {
    parent = join(parent, segment);
    // Check each parent before inspecting its children, even for dangling links.
    const entry = await lstat(parent).catch((error: unknown) => {
      if (error instanceof Error && "code" in error && error.code === "ENOENT") {
        return undefined;
      }
      throw error;
    });
    if (entry === undefined) {
      return;
    }
    if (entry.isSymbolicLink()) {
      throw new Error(`recorded removal ${JSON.stringify(path)} passes through symbolic link ${JSON.stringify(relative(workdir, parent))}`);
    }
  }
  await rm(join(workdir, path), { force: true });
}

/**
 * Apply a recorded change to a work copy: copy the overlay over it, then
 * delete the removed entries. Recorded links replace files and links at the
 * same path and keep their stored targets. Removals may name a link itself.
 *
 * @param workdir - The work copy.
 * @param changeDir - The overlay: a directory mirroring the project.
 * @param remove - Files to delete, relative to the project root.
 * @throws When the overlay has a `node_modules` entry or `remove` names a path
 *   inside `node_modules`: those paths lead through links into what the
 *   fixture has installed. Nothing is applied in that case. Also throws if
 *   a removal would traverse a symbolic link after the overlay is copied.
 */
export async function applyChange(workdir: string, changeDir: string, remove: readonly string[]): Promise<void> {
  const touching = [...(await readdir(changeDir).catch(() => [])).filter(isInstalledPath), ...remove.filter(isInstalledPath)];
  if (touching.length > 0) {
    throw new Error(`a recorded change may not touch node_modules, which holds what the fixture has installed: ${touching.join(", ")}`);
  }
  await cp(changeDir, workdir, {
    recursive: true,
    force: true,
    verbatimSymlinks: true,
    async filter(source, destination) {
      if ((await lstat(source)).isSymbolicLink()) {
        // With the destination absent, cp copies the link without resolving its target.
        await rm(destination, { force: true });
      }
      return true;
    },
  });
  for (const path of remove) {
    await removeWorkEntry(workdir, path);
  }
}

/** A regular file whose bytes are used for comparison. */
interface FileEntry {
  /** Filesystem path to the file. */
  readonly file: string;
}

/** A symbolic link compared by its stored target. */
interface LinkEntry {
  /** Filesystem path to the link itself. */
  readonly link: string;
}

/** Selected project entries, keyed by `/`-separated paths relative to the root. */
interface Inventory {
  /** Entries eligible for regular-file content comparisons. */
  readonly files: ReadonlyMap<string, FileEntry>;
  /** Link entries that can contribute to scope changes. */
  readonly links: ReadonlyMap<string, LinkEntry>;
}

/** Inventory regular files and link paths, descending only into included directories. */
async function entriesUnder(dir: string): Promise<Inventory> {
  const files = new Map<string, FileEntry>();
  const links = new Map<string, LinkEntry>();
  async function walk(current: string): Promise<void> {
    for (const entry of await readdir(current, { withFileTypes: true })) {
      if (isIgnoredProjectEntry(entry.name, current === dir, entry.isDirectory())) {
        continue;
      }
      const path = join(current, entry.name);
      if (entry.isDirectory()) {
        await walk(path);
      } else if (entry.isFile()) {
        files.set(relative(dir, path).split(sep).join("/"), { file: path });
      } else if (entry.isSymbolicLink()) {
        links.set(relative(dir, path).split(sep).join("/"), { link: path });
      }
    }
  }
  await walk(dir);
  return { files, links };
}

/** An entry that can contribute to the scope diff. */
type ScopeEntry = FileEntry | LinkEntry;

/** Compare file bytes or the link's stored bytes, with a kind replacement counted as a change. */
async function entriesMatch(before: ScopeEntry, after: ScopeEntry): Promise<boolean> {
  if ("link" in before) {
    return "link" in after && (await readlink(before.link, { encoding: "buffer" })).equals(await readlink(after.link, { encoding: "buffer" }));
  }
  return "file" in after && (await readFile(before.file)).equals(await readFile(after.file));
}

/** Classify each changed path once and sort each list for stable diagnostics. */
async function diffEntries(before: ReadonlyMap<string, ScopeEntry>, after: ReadonlyMap<string, ScopeEntry>): Promise<ChangedPaths> {
  const added: string[] = [];
  const modified: string[] = [];
  const deleted: string[] = [];
  for (const [path, afterEntry] of after) {
    const beforeEntry = before.get(path);
    if (beforeEntry === undefined) {
      added.push(path);
    } else if (!(await entriesMatch(beforeEntry, afterEntry))) {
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

/** What the change touched for allowlist checks, including symbolic links as entries. */
export async function changedScopePaths(baselineDir: string, projectDir: string): Promise<ChangedPaths> {
  const before = await entriesUnder(baselineDir);
  const after = await entriesUnder(projectDir);
  return diffEntries(new Map<string, ScopeEntry>([...before.files, ...before.links]), new Map<string, ScopeEntry>([...after.files, ...after.links]));
}

/** What changed in the regular-file inventories used by intent-share analysis. */
export async function changedRegularFilePaths(baselineDir: string, projectDir: string): Promise<ChangedPaths> {
  const before = await entriesUnder(baselineDir);
  const after = await entriesUnder(projectDir);
  return diffEntries(before.files, after.files);
}
