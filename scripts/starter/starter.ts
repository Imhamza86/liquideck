/**
 * The starter: the project a user's agent copies to begin a deck, and the
 * project every eval run starts from, made from one source.
 *
 * The source is the frozen fixture `fixtures/counter-only` (see
 * `docs/fixtures.md`). Inside this workspace its framework dependencies are
 * `workspace:^` links and its `tsconfig.json` extends the workspace's base,
 * so it cannot be copied out as it is. {@link standaloneProject} makes it a
 * project that stands alone: every `workspace:` dependency named by the
 * version this checkout's package declares, and the base options folded into
 * its `tsconfig.json`. Nothing else changes.
 *
 * Two places take that project:
 *
 * - deck-kit's `start-a-project` skill carries it as files, under
 *   {@link STARTER_DIR}, for the user's agent to copy. `pnpm run fix:starter`
 *   writes them and `pnpm run check:starter` fails when they differ from
 *   what the fixture makes, so the copy a user gets cannot drift from the
 *   fixture. The release's `version-packages` script runs `fix:starter`
 *   after `changeset version`, so the versions it names are the ones being
 *   released.
 * - an eval run's prepare step (`scripts/evals/run-dir.ts`) writes it as the
 *   project the agent works in, and adds only what an eval needs beside it.
 *
 * So the eval measures the start a user gets.
 */
import { mkdir, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { dirname, join, relative, resolve, sep } from "node:path";

import { IGNORED_DIRS } from "../fixtures/workdir.ts";
import { isRecord } from "../fixtures/scenario.ts";

/** The fixture the starter is made from. */
export const STARTER_FIXTURE = "counter-only";

/** Where deck-kit carries the starter, relative to the workspace root. */
export const STARTER_DIR = "deck-kit/skills/start-a-project/starter";

/** A publishable framework package of this checkout: one a user project can depend on. */
export interface FrameworkPackage {
  /** The package's name, `@liquideck/core`. */
  readonly name: string;
  /** The version its `package.json` declares: the one released, or about to be. */
  readonly version: string;
  /** Its directory. */
  readonly dir: string;
}

/**
 * Every publishable package under `packages/`, in directory order. A package
 * marked `private` is never published, so no user project can name it.
 *
 * @param root - The workspace root.
 */
export async function frameworkPackages(root: string): Promise<FrameworkPackage[]> {
  const packagesDir = join(root, "packages");
  const packages: FrameworkPackage[] = [];
  for (const entry of (await readdir(packagesDir, { withFileTypes: true })).filter((e) => e.isDirectory()).sort((a, b) => a.name.localeCompare(b.name))) {
    const dir = join(packagesDir, entry.name);
    const manifest = JSON.parse(await readFile(join(dir, "package.json"), "utf8")) as { name: string; version: string; private?: boolean };
    if (manifest.private !== true) {
      packages.push({ name: manifest.name, version: manifest.version, dir });
    }
  }
  return packages;
}

/**
 * A project's `package.json` as a user's: every `workspace:` dependency
 * named as `^<version>`, the version this checkout declares for it. A
 * dependency that is not a workspace link is kept as written.
 *
 * @param manifest - The fixture's `package.json`, parsed.
 * @param versions - Each framework package's version, by name.
 */
export function standaloneManifest(manifest: Record<string, unknown>, versions: ReadonlyMap<string, string>): Record<string, unknown> {
  const result = { ...manifest };
  for (const field of ["dependencies", "devDependencies"]) {
    const ranges = manifest[field];
    if (isRecord(ranges)) {
      result[field] = Object.fromEntries(
        Object.entries(ranges).map(([name, range]) => {
          const version = versions.get(name);
          return [name, typeof range === "string" && range.startsWith("workspace:") && version !== undefined ? `^${version}` : range];
        }),
      );
    }
  }
  return result;
}

/**
 * A project's `tsconfig.json` with the file it extends folded in, when that
 * file lies outside the project: the base's options first, the project's
 * over them, as `extends` would have merged them. A `tsconfig.json` that
 * extends nothing, or a file inside the project, is kept as it is.
 *
 * @param projectDir - The project's directory, which `extends` is relative to.
 * @param tsconfig - Its `tsconfig.json`, parsed.
 */
export async function standaloneTsconfig(projectDir: string, tsconfig: Record<string, unknown>): Promise<Record<string, unknown>> {
  const { extends: extended, ...own } = tsconfig;
  if (typeof extended !== "string") {
    return tsconfig;
  }
  const basePath = resolve(projectDir, extended);
  if (!relative(projectDir, basePath).startsWith("..")) {
    return tsconfig;
  }
  const base = JSON.parse(await readFile(basePath, "utf8")) as Record<string, unknown>;
  const options = { ...(isRecord(base["compilerOptions"]) ? base["compilerOptions"] : {}), ...(isRecord(own["compilerOptions"]) ? own["compilerOptions"] : {}) };
  return { ...(typeof base["$schema"] === "string" ? { $schema: base["$schema"] } : {}), ...own, compilerOptions: options };
}

/** A project's files: each file's contents by its path relative to the project, with `/` between segments. */
export type ProjectFiles = ReadonlyMap<string, Buffer>;

/**
 * Every file of a project, leaving out installed dependencies and build
 * output (`node_modules/`, `dist/`), which no copy of a project carries.
 *
 * @param dir - The project's directory.
 */
export async function readProjectFiles(dir: string): Promise<ProjectFiles> {
  const files = new Map<string, Buffer>();
  async function walk(at: string): Promise<void> {
    for (const entry of await readdir(at, { withFileTypes: true })) {
      const path = join(at, entry.name);
      const rel = relative(dir, path).split(sep).join("/");
      if (entry.isDirectory()) {
        if (!IGNORED_DIRS.includes(rel.split("/")[0] ?? "")) {
          await walk(path);
        }
      } else if (entry.isFile()) {
        files.set(rel, await readFile(path));
      }
    }
  }
  await walk(dir);
  return new Map([...files].sort(([a], [b]) => a.localeCompare(b)));
}

/** A JSON file as this workspace writes one: two-space indentation and a closing newline. */
function jsonFile(value: unknown): Buffer {
  return Buffer.from(`${JSON.stringify(value, null, 2)}\n`);
}

/**
 * A fixture made a standalone project: its files, with `package.json` and
 * `tsconfig.json` made standalone (see {@link standaloneManifest} and
 * {@link standaloneTsconfig}) and every other file as it is.
 *
 * @param fixtureDir - The fixture's directory.
 * @param versions - Each framework package's version, by name.
 */
export async function standaloneProject(fixtureDir: string, versions: ReadonlyMap<string, string>): Promise<ProjectFiles> {
  const files = new Map(await readProjectFiles(fixtureDir));
  const manifest = JSON.parse(await readFile(join(fixtureDir, "package.json"), "utf8")) as Record<string, unknown>;
  files.set("package.json", jsonFile(standaloneManifest(manifest, versions)));
  const tsconfig = JSON.parse(await readFile(join(fixtureDir, "tsconfig.json"), "utf8")) as Record<string, unknown>;
  files.set("tsconfig.json", jsonFile(await standaloneTsconfig(fixtureDir, tsconfig)));
  return files;
}

/**
 * Write a project's files into a directory, making the directories they need.
 *
 * @param dir - Where the project goes.
 * @param files - Its files.
 */
export async function writeProjectFiles(dir: string, files: ProjectFiles): Promise<void> {
  for (const [path, contents] of files) {
    const target = join(dir, ...path.split("/"));
    await mkdir(dirname(target), { recursive: true });
    await writeFile(target, contents);
  }
}

/**
 * The starter as the fixture and this checkout's versions make it: what
 * {@link STARTER_DIR} must hold.
 *
 * @param root - The workspace root.
 */
export async function expectedStarter(root: string): Promise<ProjectFiles> {
  const versions = new Map((await frameworkPackages(root)).map((pkg) => [pkg.name, pkg.version]));
  return standaloneProject(join(root, "fixtures", STARTER_FIXTURE), versions);
}

/**
 * How one project's files differ from another's: one line per file that is
 * missing, extra or different, in path order. Empty when they are the same.
 *
 * @param expected - The files that should be there.
 * @param actual - The files that are there.
 */
export function projectDifferences(expected: ProjectFiles, actual: ProjectFiles): string[] {
  const paths = [...new Set([...expected.keys(), ...actual.keys()])].sort((a, b) => a.localeCompare(b));
  const differences: string[] = [];
  for (const path of paths) {
    const want = expected.get(path);
    const have = actual.get(path);
    if (have === undefined) {
      differences.push(`${path}: missing`);
    } else if (want === undefined) {
      differences.push(`${path}: not made from the fixture`);
    } else if (!want.equals(have)) {
      differences.push(`${path}: differs from what the fixture makes`);
    }
  }
  return differences;
}

/**
 * How deck-kit's starter differs from what the fixture makes. Empty when
 * they are the same. A missing starter directory counts as every file missing.
 *
 * @param root - The workspace root.
 * @throws Error when the starter is there but cannot be read, such as a
 * file in place of its directory or a directory it may not read: that is not
 * a starter that differs, and saying it is would hide the cause.
 */
export async function starterDifferences(root: string): Promise<string[]> {
  const actual = await readProjectFiles(join(root, STARTER_DIR)).catch((error: unknown) => {
    if ((error as { code?: unknown }).code === "ENOENT") {
      return new Map<string, Buffer>();
    }
    throw error;
  });
  return projectDifferences(await expectedStarter(root), actual);
}

/**
 * Write deck-kit's starter from the fixture, replacing whatever was there,
 * so a file the fixture no longer has does not linger.
 *
 * @param root - The workspace root.
 */
export async function writeStarter(root: string): Promise<void> {
  const files = await expectedStarter(root);
  const dir = join(root, STARTER_DIR);
  await rm(dir, { recursive: true, force: true });
  await writeProjectFiles(dir, files);
}
