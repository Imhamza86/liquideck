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

/** The installed SDK also requires Node, so the browser always uses its stand-in. */
const OMNIFOCUS_SDK = "@ofocus/sdk";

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
  [OMNIFOCUS_SDK, `
    // Neither read nor mutation reports success or consults an installed SDK.
    export async function queryTasks() { throw ${unavailable(OMNIFOCUS_SDK, "queryTasks")}; }
    export async function completeTask() { throw ${unavailable(OMNIFOCUS_SDK, "completeTask")}; }
    export default standIn({ queryTasks, completeTask });
  `],
]);

/** Match only table entries, including the bare forms of supported Node built-ins. */
function previewSpecifier(id: string): string | undefined {
  const specifier = modules.has(id) ? id : `node:${id}`;
  return modules.has(specifier) ? specifier : undefined;
}

/** Provide the same inert operations in the client graph and in bundled CommonJS. */
function loadStandIn(id: string): string | undefined {
  if (!id.startsWith(PREFIX)) {
    return undefined;
  }
  const specifier = id.slice(PREFIX.length);
  const source = modules.get(specifier);
  if (source === undefined) {
    return undefined;
  }
  return `
    // Optional protocols must be absent so ordinary value handling can use
    // its plain-object fallback instead of failing during a property read.
    const absentValueHooks = new Set([
      // Promise assimilation, JSON serialization, and array-like handling.
      "then", "toJSON", "length",
      Symbol.toPrimitive, Symbol.toStringTag, Symbol.isConcatSpreadable,
      Symbol.iterator, Symbol.asyncIterator, "@@iterator",
      // Pattern matching, instance and constructor hooks, and disposal.
      Symbol.match, Symbol.matchAll, Symbol.replace, Symbol.search, Symbol.split,
      Symbol.hasInstance, Symbol.species, Symbol.unscopables, Symbol.dispose, Symbol.asyncDispose,
      // Module interop, inspection, and formatter type detection.
      "__esModule", "inspect", Symbol.for("nodejs.util.inspect.custom"),
      "$$typeof", "asymmetricMatch", "nodeType", "tagName", "hasAttribute",
      "@@__IMMUTABLE_ITERABLE__@@", "@@__IMMUTABLE_RECORD__@@",
    ]);

    // Coercion and inspection reuse Object's ordinary behavior. Only these
    // inherited members are exposed, so extension methods cannot appear native.
    const plainObjectMembers = new Set([
      "constructor", "toString", "toLocaleString", "valueOf",
      "hasOwnProperty", "isPrototypeOf", "propertyIsEnumerable",
    ]);

    // Default imports share the named functions. The fixed target prevents
    // adding apparent operations, and other reads report unavailable members.
    function standIn(operations) {
      return new Proxy(Object.freeze(operations), {
        get(target, key) {
          if (Object.hasOwn(target, key)) return target[key];
          if (absentValueHooks.has(key)) return undefined;
          if (plainObjectMembers.has(key)) return Object.prototype[key];
          throw new Error(${JSON.stringify(`${specifier}.`)} + String(key) + " is unavailable in the simulator preview.");
        },
      });
    }
    ${source}
  `;
}

/**
 * Replace the Node-only SDK and supply the other listed fallbacks when Vite
 * has no browser implementation. Vite retains resolution and CommonJS interop
 * for requests outside the SDK and the existing ESM fallbacks.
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
          if (specifier === OMNIFOCUS_SDK) {
            // ESM uses the client stand-in. A require must be bundled so
            // it has no browser-side require or dependency on the real SDK.
            return kind.startsWith("require") ? `${PREFIX}${specifier}` : { id: specifier, external: true };
          }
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
        load: loadStandIn,
      }] } } };
    },
    async resolveId(id, importer, options) {
      const specifier = previewSpecifier(id);
      if (specifier === undefined) {
        return undefined;
      }
      if (specifier === OMNIFOCUS_SDK) {
        return `${PREFIX}${specifier}`;
      }
      const resolved = await this.resolve(id, importer, { ...options, skipSelf: true });
      return resolved && resolved.id !== `${BROWSER_EXTERNAL}${id}` ? resolved : `${PREFIX}${specifier}`;
    },
    load: loadStandIn,
  };
}
