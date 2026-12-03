/**
 * Validate that a packed package carries each script's map and every original a
 * map needs, so a debugger never has to leave the package.
 */
import { posix } from "node:path";

/** A stand-in for the installed package's location, so references resolve as the URLs they are. */
const PACKAGE_ROOT = "file:///package/";

/**
 * Resolve a map's source reference to the packed path it names. Anything that
 * leaves the package, or is not a relative reference, names no packed path.
 */
function packedPathOf(mapPath: string, reference: string): string | undefined {
  if (posix.isAbsolute(reference) || URL.canParse(reference)) {
    return undefined;
  }
  try {
    // The archive path is a literal file name; the reference is a URL.
    const base = new URL(mapPath.split("/").map(encodeURIComponent).join("/"), PACKAGE_ROOT);
    const target = new URL(reference, base).href;
    return target.startsWith(PACKAGE_ROOT) ? decodeURIComponent(target.slice(PACKAGE_ROOT.length)) : undefined;
  } catch {
    return undefined;
  }
}

/**
 * Find packed JavaScript shipped without its map. The TypeScript build writes
 * each map beside its script under the script's name plus `.map`, so a missing
 * neighbor means a debugger cannot follow that script to its source.
 *
 * @param packedFiles - File paths relative to the package root in the tarball.
 * @returns Scripts whose adjacent map is not in the tarball.
 * @internal
 */
export function findUnmappedScripts(packedFiles: ReadonlySet<string>): string[] {
  return [...packedFiles].filter((path) => /\.[cm]?js$/.test(path) && !packedFiles.has(`${path}.map`));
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
