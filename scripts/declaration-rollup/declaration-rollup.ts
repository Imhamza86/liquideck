/**
 * The declaration-rollup rule: a published package ships exactly one
 * declaration file, the API Extractor rollup, so consumers never see stray
 * internal declarations.
 */

/** Suffixes that mark a TypeScript declaration file in a packed tarball. */
const DECLARATION_SUFFIXES = [".d.ts", ".d.mts", ".d.cts"];

/**
 * Find declaration files in a packed tarball that are not the rollup.
 *
 * @param files - Paths of the files in the tarball, relative to the package root.
 * @param rollupPath - The rollup's path relative to the package root, for example `dist/index.d.ts`.
 * @returns Paths of every stray declaration file; empty when the rule holds.
 */
export function findStrayDeclarations(files: readonly string[], rollupPath: string): string[] {
  return files.filter(
    (file) => file !== rollupPath && DECLARATION_SUFFIXES.some((suffix) => file.endsWith(suffix)),
  );
}
