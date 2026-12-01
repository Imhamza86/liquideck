/**
 * Verify what published workspace packages make available to their consumers.
 *
 * Packs each package with `pnpm pack` and fails if a tarball
 * carries any declaration file other than the rollups named by the
 * `types` of the package's `exports` entries (`"."` and any subpath), or
 * lacks one of them. Every map a packed JavaScript or declaration file names
 * must be in that same tarball, and every packed map must resolve its sources
 * from it.
 */
import { execFileSync } from "node:child_process";
import { mkdir, mkdtemp, readdir, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

import { findStrayDeclarations, rollupPathsOf, type ExportEntry } from "./declaration-rollup.ts";
import { findMissingMap, findUnresolvableSources } from "./source-map.ts";

/** The subset of a package manifest this check reads. */
interface Manifest {
  readonly name: string;
  readonly private?: boolean;
  readonly exports: Readonly<Record<string, ExportEntry>>;
}

/** The subset of `pnpm pack --json` output this check reads. */
interface PackResult {
  readonly filename: string;
  readonly files: readonly { readonly path: string }[];
}

const packagesDir = new URL("../../packages/", import.meta.url).pathname;
const stagingDir = await mkdtemp(join(tmpdir(), "liquideck-rollup-"));
let failed = false;

try {
  for (const packageName of (await readdir(packagesDir)).sort()) {
    const packageDir = join(packagesDir, packageName);
    const manifest = JSON.parse(await readFile(join(packageDir, "package.json"), "utf8")) as Manifest;
    if (manifest.private === true) {
      continue;
    }
    const main = manifest.exports["."];
    if (typeof main !== "object" || main.types === undefined) {
      console.error(`declaration-rollup: ${manifest.name} has no exports["."].types entry.`);
      failed = true;
      continue;
    }
    const rollupPaths = rollupPathsOf(manifest.exports);

    const packed = JSON.parse(
      execFileSync("pnpm", ["pack", "--json", "--pack-destination", stagingDir], {
        cwd: packageDir,
        encoding: "utf8",
      }),
    ) as PackResult;
    const files = packed.files.map((file) => file.path);

    for (const rollupPath of rollupPaths.filter((path) => !files.includes(path))) {
      console.error(`declaration-rollup: ${manifest.name} tarball does not contain its rollup ${rollupPath}.`);
      failed = true;
    }
    const strays = findStrayDeclarations(files, rollupPaths);
    for (const stray of strays) {
      console.error(`declaration-rollup: ${manifest.name} ships a stray declaration file ${stray}.`);
      failed = true;
    }
    if (strays.length === 0) {
      console.log(`declaration-rollup: ${manifest.name} ships only ${rollupPaths.join(", ")}.`);
    }

    // Inspect the archive bytes so checkout files cannot satisfy a missing reference.
    const unpacked = join(stagingDir, packageName);
    await mkdir(unpacked);
    execFileSync("tar", ["-xzf", resolve(stagingDir, packed.filename), "-C", unpacked]);
    const readPacked = (path: string): Promise<string> => readFile(join(unpacked, "package", path), "utf8");
    const packedFiles = new Set(files);
    const mapProblems: string[] = [];
    for (const path of files.filter((file) => /\.(?:[cm]?js|d\.[cm]?ts)$/.test(file))) {
      const missing = findMissingMap(path, await readPacked(path), packedFiles);
      if (missing !== undefined) {
        mapProblems.push(`${path} names the map ${missing}, which its tarball does not contain.`);
      }
    }
    const mapPaths = files.filter((path) => path.endsWith(".map"));
    for (const mapPath of mapPaths) {
      const map: unknown = JSON.parse(await readPacked(mapPath));
      const missing = findUnresolvableSources(mapPath, map, packedFiles);
      if (missing.length > 0) {
        mapProblems.push(`${mapPath} cannot resolve ${missing.join(", ")} from its tarball.`);
      }
    }
    for (const problem of mapProblems) {
      console.error(`source-maps: ${manifest.name} ${problem}`);
      failed = true;
    }
    if (mapProblems.length === 0 && mapPaths.length > 0) {
      console.log(`source-maps: ${manifest.name} ships ${String(mapPaths.length)} self-contained source maps.`);
    }
  }
} finally {
  await rm(stagingDir, { recursive: true, force: true });
}

if (failed) {
  process.exitCode = 1;
}
