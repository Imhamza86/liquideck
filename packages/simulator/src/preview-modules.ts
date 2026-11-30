/**
 * Native dependencies provided only to the simulator's browser module graph.
 * The examples can finish import-time setup, but any operation that would
 * reach the host fails through the deck's usual source or action handling.
 */
import { isBuiltin } from "node:module";

import type { Plugin } from "vite";

/** The virtual module ID keeps the requested specifier visible in browser linking errors. */
const PREFIX = "\0liquideck-preview:";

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
  `],
  ["node:fs/promises", `
    // File reads reject and watches cannot connect to a host directory.
    export async function readFile() { throw ${unavailable("node:fs/promises", "readFile")}; }
    export function watch() { throw ${unavailable("node:fs/promises", "watch")}; }
  `],
  ["node:os", `
    // Path setup has an inert root and cannot expose the user's home.
    export function homedir() { return "/__liquideck_preview__"; }
  `],
  ["node:path", `
    // Assemble the synthetic home and its relative path components.
    export function join(...parts) { return parts.filter(Boolean).join("/"); }
  `],
  ["node:util", `
    // Adapting the callback is harmless at import time and preserves its failure.
    export function promisify(fn) {
      return (...args) => new Promise((resolve, reject) => {
        fn(...args, (error, value) => error == null ? resolve(value) : reject(error));
      });
    }
  `],
  ["@ofocus/sdk", `
    // Neither read nor mutation reports success or consults an installed SDK.
    export async function queryTasks() { throw ${unavailable("@ofocus/sdk", "queryTasks")}; }
    export async function completeTask() { throw ${unavailable("@ofocus/sdk", "completeTask")}; }
  `],
]);

/** Find a stand-in or an explicitly unsupported Node import, including bare built-in names. */
function previewSpecifier(id: string): string | undefined {
  if (id.startsWith("node:") || modules.has(id)) {
    return id;
  }
  return isBuiltin(id) ? `node:${id}` : undefined;
}

/**
 * Resolve native imports before Vite's generic browser externals or package
 * resolution. Unhandled Node modules fail at load with their specifier.
 * @internal
 */
export function previewModules(): Plugin {
  return {
    name: "liquideck-preview-modules",
    enforce: "pre",
    applyToEnvironment: (environment) => environment.name === "client",
    configEnvironment(name) {
      if (name !== "client") {
        return undefined;
      }
      return { optimizeDeps: { rolldownOptions: { plugins: [{
        name: "liquideck-preserve-preview-imports",
        // Preserve native imports through prebundling so the client graph
        // supplies the same stand-ins to optimized packages and deck files.
        resolveId(id) {
          return previewSpecifier(id) === undefined ? undefined : { id, external: true };
        },
      }] } } };
    },
    resolveId(id) {
      const specifier = previewSpecifier(id);
      return specifier === undefined ? undefined : `${PREFIX}${specifier}`;
    },
    load(id) {
      if (!id.startsWith(PREFIX)) {
        return undefined;
      }
      const specifier = id.slice(PREFIX.length);
      const message = `The simulator preview has no stand-in for "${specifier}".`;
      return modules.get(specifier) ?? `throw new Error(${JSON.stringify(message)}); export default undefined;`;
    },
  };
}
