/**
 * Native dependencies provided only to the simulator's browser module graph.
 * The examples can finish import-time setup, but any operation that would
 * reach the host fails through the deck's usual source or action handling.
 */
import type { Plugin } from "vite";

/** The virtual module ID keeps the requested specifier visible in browser linking errors. */
const PREFIX = "\0liquideck-preview:";

/** Vite uses this client ID when a built-in has no browser implementation. */
const BROWSER_EXTERNAL = "__vite-browser-external:";

/** The prebundler's equivalent ID represents a missing native implementation. */
const OPTIMIZED_BROWSER_EXTERNAL = "browser-external:";

/** Build a browser-side error without embedding anything from the user's machine. */
function unavailable(module: string, operation: string): string {
  return `new Error(${JSON.stringify(`${module}.${operation} is unavailable in the simulator preview.`)})`;
}

/** The exports used by the examples and the framework's URL-opening action. */
const modules = new Map<string, string>([
  ["node:child_process", `
    // A caller receives a failure, never a child or successful output.
    export function execFile(...args) {
      const error = ${unavailable("node:child_process", "execFile")};
      const callback = args.at(-1);
      if (typeof callback !== "function") throw error;
      queueMicrotask(() => callback(error, "", ""));
    }
    export default standIn({ execFile });
  `],
  ["node:fs/promises", `
    // File reads reject and watches cannot connect to a host directory.
    export async function readFile() { throw ${unavailable("node:fs/promises", "readFile")}; }
    export function watch() { throw ${unavailable("node:fs/promises", "watch")}; }
    export default standIn({ readFile, watch });
  `],
  ["node:os", `
    // Path setup has an inert root and cannot expose the user's home.
    export function homedir() { return "/__liquideck_preview__"; }
    export default standIn({ homedir });
  `],
  ["node:path", `
    // Assemble the synthetic home and its relative path components.
    export function join(...parts) { return parts.filter(Boolean).join("/"); }
    export default standIn({ join });
  `],
  ["node:util", `
    // Adapting the callback is harmless at import time and preserves its failure.
    export function promisify(fn) {
      return (...args) => new Promise((resolve, reject) => {
        fn(...args, (error, value) => error == null ? resolve(value) : reject(error));
      });
    }
    export default standIn({ promisify });
  `],
  ["@ofocus/sdk", `
    // Neither read nor mutation reports success or consults an installed SDK.
    export async function queryTasks() { throw ${unavailable("@ofocus/sdk", "queryTasks")}; }
    export async function completeTask() { throw ${unavailable("@ofocus/sdk", "completeTask")}; }
    export default standIn({ queryTasks, completeTask });
  `],
]);

/** Match only table entries, including the bare forms of supported Node built-ins. */
function previewSpecifier(id: string): string | undefined {
  const specifier = modules.has(id) ? id : `node:${id}`;
  return modules.has(specifier) ? specifier : undefined;
}

/**
 * Supply the listed fallbacks when Vite has no browser implementation. Vite
 * owns unlisted requests, package mappings, and the optimizer's CommonJS interop.
 * @internal
 */
export function previewModules(): Plugin {
  return {
    name: "liquideck-preview-native-fallbacks",
    enforce: "pre",
    applyToEnvironment: (environment) => environment.name === "client",
    configEnvironment(name) {
      if (name !== "client") {
        return undefined;
      }
      return { optimizeDeps: { rolldownOptions: { plugins: [{
        name: "liquideck-preview-esm-fallbacks",
        async resolveId(id, importer, { kind }) {
          const specifier = previewSpecifier(id);
          // Vite's browser proxy lets a CommonJS dependency require a native
          // module during initialization without a browser-side require.
          if (specifier === undefined || kind.startsWith("require")) {
            return undefined;
          }
          const resolved = await this.resolve(id, importer, { kind, skipSelf: true });
          if (resolved && resolved.id !== `${OPTIMIZED_BROWSER_EXTERNAL}${id}`) {
            return resolved;
          }
          // Keep a fallback as an ESM import so the client graph loads it.
          return { id: specifier, external: true };
        },
      }] } } };
    },
    async resolveId(id, importer, options) {
      const specifier = previewSpecifier(id);
      if (specifier === undefined) {
        return undefined;
      }
      const resolved = await this.resolve(id, importer, { ...options, skipSelf: true });
      return resolved && resolved.id !== `${BROWSER_EXTERNAL}${id}` ? resolved : `${PREFIX}${specifier}`;
    },
    load(id) {
      if (!id.startsWith(PREFIX)) {
        return undefined;
      }
      const specifier = id.slice(PREFIX.length);
      const source = modules.get(specifier);
      if (source === undefined) {
        return undefined;
      }
      return `${source}
        // Default imports share the named functions. Other property reads fail
        // explicitly, and the fixed target prevents adding apparent operations.
        function standIn(operations) {
          return new Proxy(Object.freeze(operations), {
            get(target, key) {
              if (Object.hasOwn(target, key)) return target[key];
              throw new Error(${JSON.stringify(`${specifier}.`)} + String(key) + " is unavailable in the simulator preview.");
            },
          });
        }
      `;
    },
  };
}
