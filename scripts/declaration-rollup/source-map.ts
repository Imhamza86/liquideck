/**
 * Validate that a debugger can follow a packed file to its map and originals
 * without leaving the package.
 */
import { posix } from "node:path";

/** A stand-in for the installed package's location, so references resolve as the URLs they are. */
const PACKAGE_ROOT = "file:///package/";

/**
 * Resolve a relative reference written in one packed file to the packed path it
 * names. Anything that leaves the package, or is not a relative reference, names
 * no packed path.
 */
function packedPathOf(fromPath: string, reference: string): string | undefined {
  if (posix.isAbsolute(reference) || URL.canParse(reference)) {
    return undefined;
  }
  try {
    const target = new URL(reference, new URL(fromPath, PACKAGE_ROOT)).href;
    return target.startsWith(PACKAGE_ROOT) ? decodeURIComponent(target.slice(PACKAGE_ROOT.length)) : undefined;
  } catch {
    return undefined;
  }
}

/**
 * Find the map a packed JavaScript or declaration file names but the package
 * does not carry. Only the closing directive counts, since that is the one a
 * debugger follows. Every named map must be a packed file, so that its own
 * sources can be checked.
 *
 * @param filePath - File path relative to the package root in the tarball.
 * @param text - Contents of the packed file.
 * @param packedFiles - File paths relative to the package root in the tarball.
 * @returns The unresolved reference, or `undefined` if there is none.
 * @internal
 */
export function findMissingMap(filePath: string, text: string, packedFiles: ReadonlySet<string>): string | undefined {
  const reference = /(?:^|\n)\/\/[#@] sourceMappingURL=(\S+)\s*$/.exec(text)?.[1];
  if (reference === undefined) {
    return undefined;
  }
  const target = packedPathOf(filePath, reference);
  return target !== undefined && packedFiles.has(target) ? undefined : reference;
}

/**
 * Find sources a debugger cannot read from the package alone. An inline string
 * supplies the source at the matching index. Otherwise the source must resolve
 * relative to the map to a path listed in the same tarball.
 *
 * @param mapPath - Map path relative to the package root in the tarball.
 * @param map - Parsed JSON from the packed map.
 * @param packedFiles - File paths relative to the package root in the tarball.
 * @returns Source references that require a file outside the tarball.
 * @internal
 */
export function findUnresolvableSources(mapPath: string, map: unknown, packedFiles: ReadonlySet<string>): string[] {
  if (typeof map !== "object" || map === null || !("sources" in map) || !Array.isArray(map.sources) ||
    !map.sources.every((source: unknown): source is string => typeof source === "string")) {
    throw new Error(`${mapPath} has no valid sources list.`);
  }

  const contents = "sourcesContent" in map && Array.isArray(map.sourcesContent) ? map.sourcesContent : [];
  const root = "sourceRoot" in map && typeof map.sourceRoot === "string" ? map.sourceRoot : "";
  // A source root is a prefix of each source reference, with or without its trailing slash.
  const prefix = root === "" || root.endsWith("/") ? root : `${root}/`;

  return map.sources.filter((source, index) => {
    if (typeof contents[index] === "string") {
      return false;
    }
    // Absolute paths and URLs have no package-relative meaning after installation.
    if (posix.isAbsolute(source) || URL.canParse(source)) {
      return true;
    }
    const target = packedPathOf(mapPath, prefix + source);
    return target === undefined || !packedFiles.has(target);
  });
}
