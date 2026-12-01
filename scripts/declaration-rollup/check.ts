/**
 * Command-line entry point for the declaration-rollup rule.
 *
 * Packs every workspace package with `pnpm pack` and fails if a tarball
 * carries any declaration file other than the rollups named by the
 * `types` of the package's `exports` entries (`"."` and any subpath), or
 * lacks one of them.
 */
import { execFileSync } from "node:child_process";
import { mkdtemp, readdir, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

import { findStrayDeclarations, rollupPathsOf, type ExportEntry } from "./declaration-rollup.ts";

/** The subset of a package manifest this check reads. */
interface Manifest {
  readonly name: string;
  readonly exports: Readonly<Record<string, ExportEntry>>;
}

/** The subset of `pnpm pack --json` output this check reads. */
interface PackResult {
  readonly files: readonly { readonly path: string }[];
}

const packagesDir = fileURLToPath(new URL("../../packages/", import.meta.url));
const stagingDir = await mkdtemp(join(tmpdir(), "liquideck-rollup-"));
let failed = false;

try {
  for (const packageName of (await readdir(packagesDir)).sort()) {
    const packageDir = join(packagesDir, packageName);
    const manifest = JSON.parse(await readFile(join(packageDir, "package.json"), "utf8")) as Manifest;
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
  }
} finally {
  await rm(stagingDir, { recursive: true, force: true });
}

if (failed) {
  process.exitCode = 1;
}
