/** Validate that a packed source map can resolve its originals within the same package. */
import { posix } from "node:path";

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
  const mapDir = posix.dirname(mapPath);

  return map.sources.filter((source, index) => {
    if (typeof contents[index] === "string") {
      return false;
    }
    // Absolute paths and URLs have no package-relative meaning after installation.
    if (posix.isAbsolute(root) || URL.canParse(root) || posix.isAbsolute(source) || URL.canParse(source)) {
      return true;
    }
    return !packedFiles.has(posix.join(mapDir, root, source));
  });
}
