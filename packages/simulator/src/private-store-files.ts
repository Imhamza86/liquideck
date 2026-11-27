/** Keep Vite's file serving separate from the store read through the preview route. */

import { realpathSync } from "node:fs";
import { isAbsolute, join, sep } from "node:path";

import type { Plugin } from "vite";

/** The same location `@liquideck/secrets` resolves from the launching environment. */
const STORE_PATH = ".config/liquideck/secrets";

/** Vite must refuse the conventional store path even when it has no canonical target yet. */
const NAMED_STORE = /(?:^|\/)\.config\/liquideck\/secrets(?:\/|$)/i;

/** Resolve aliases and the on-disk spelling, including on case-insensitive volumes. */
function canonicalPath(path: string): string | undefined {
  try {
    return realpathSync.native(path);
  } catch {
    // A path that does not resolve cannot serve file contents through Vite.
    return undefined;
  }
}

/**
 * Exclude both the named store directory and its resolved contents, even
 * if an allowed workspace includes the user's home or an alias to it.
 * Vite's deny glob normally checks the requested path without following
 * symlinks. Extend that same check so both static files and transforms
 * reject aliases, including when the store directory itself is a link.
 * @internal
 */
export function privateStoreFiles(home: string | undefined): Plugin {
  const store = home !== undefined && isAbsolute(home) ? join(home, STORE_PATH) : undefined;
  return {
    name: "liquideck:private-store-files",
    configResolved(config) {
      // Vite's shared static and transform policy. Fail startup if a Vite
      // upgrade moves it, so canonical-path checks cannot silently disappear.
      if (!("fsDenyGlob" in config) || typeof config.fsDenyGlob !== "function") {
        throw new Error("Vite's private-file denial policy is unavailable.");
      }
      const deniedByVite = config.fsDenyGlob as (path: string) => boolean;
      // Supplying fs.deny would replace Vite's default protections for private files.
      const denied = (path: string): boolean => NAMED_STORE.test(path) || deniedByVite(path);
      config.fsDenyGlob = (path: string): boolean => {
        if (denied(path)) {
          return true;
        }
        const target = canonicalPath(path);
        if (target === undefined) {
          return false;
        }
        const protectedDirectory = store === undefined ? undefined : canonicalPath(store)?.toLowerCase();
        const location = target.toLowerCase();
        return denied(target) || (protectedDirectory !== undefined && (location === protectedDirectory || location.startsWith(`${protectedDirectory}${sep}`)));
      };
    },
  };
}
