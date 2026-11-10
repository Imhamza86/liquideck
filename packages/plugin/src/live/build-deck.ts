/**
 * Bundle the reloadable unit: the user's deck, core, live world and surface.
 * The describe entry shares the same core so its identity-based deck marker
 * can be read. Describing runs in a disposable worker, never the CLI process.
 */
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { compileFunction } from "node:vm";
import { Worker } from "node:worker_threads";
import type { DeckDescription } from "@liquideck/core";
import { build, transform, type Plugin } from "esbuild";

import { REQUIRE_SHIM, filesUnder } from "../pack/stage.js";
import { PROTOCOL, writeJson, type ProfileKey } from "./live-folder.js";
import { publishBuild } from "./build-storage.js";

/** The inputs common to pack and push; the profile name remains part of the key.
 *
 * @internal
 */
export interface DeckBuildOptions {
  /** Absolute path of the user's deck module. */
  readonly deckModule: string;
  /** Output directory whose live child holds the builds. */
  readonly outDir: string;
  /** Name of the installed profile. */
  readonly profileName: string;
}

/** A complete immutable build retained for one producer, with its plain-data description.
 *
 * @internal
 */
export interface DeckBuild {
  /** Absolute live folder embedded into the installed shell. */
  readonly folder: string;
  /** Content hash of code and metadata. */
  readonly id: string;
  /** Description used to generate the profile. */
  readonly deck: DeckDescription;
  /** The profile this build requires. */
  readonly profileKey: ProfileKey;
  /** Release this producer's storage ownership after selection, packing and acknowledgement work ends. Idempotent. */
  readonly release: () => Promise<void>;
}

/** Resolve runtime and deck imports through the project's core, preserving its marker identity. */
function entries(deckModule: string): Plugin {
  const deckDir = dirname(deckModule);
  return {
    name: "deck-entries",
    setup(builder) {
      builder.onResolve({ filter: /^@liquideck\/core(\/.*)?$/ }, (args) => args.resolveDir === deckDir ? undefined : builder.resolve(args.path, { resolveDir: deckDir, kind: args.kind }));
      builder.onResolve({ filter: /^liquideck:describe$/ }, () => ({ path: "describe", namespace: "live" }));
      builder.onLoad({ filter: /.*/, namespace: "live" }, () => ({
        contents: `import deck from ${JSON.stringify(deckModule)}; import { describeDeck } from '@liquideck/core'; import { parentPort } from 'node:worker_threads'; parentPort.postMessage(describeDeck(deck));`,
        loader: "js", resolveDir: deckDir,
      }));
    },
  };
}

/** The `"type"` of the nearest `package.json` at or above a directory, or `undefined` when it has none (a typeless package, or no package). */
function packageType(dir: string, cache: Map<string, string | undefined>): string | undefined {
  if (cache.has(dir)) return cache.get(dir);
  let text: string | undefined;
  try { text = readFileSync(join(dir, "package.json"), "utf8"); }
  catch (error) { if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error; }
  let answer: string | undefined;
  if (text === undefined) {
    const parent = dirname(dir);
    answer = parent === dir ? undefined : packageType(parent, cache);
  } else {
    let parsed: unknown;
    try { parsed = JSON.parse(text); } catch { parsed = undefined; } // esbuild reports an invalid package.json itself
    const type = typeof parsed === "object" && parsed !== null && "type" in parsed ? parsed.type : undefined;
    answer = typeof type === "string" ? type : undefined;
  }
  cache.set(dir, answer);
  return answer;
}

/**
 * Whether Node loads a file as CommonJS: `.cjs` always; `.js` by the
 * `"type"` of its nearest `package.json`; and a `.js` in a package with no
 * `"type"` as Node 24 does, by syntax detection, as ES module only when it
 * does not compile as a CommonJS function body (an `import` or `export`
 * statement, `import.meta`).
 *
 * @see https://nodejs.org/api/packages.html#determining-module-system
 * @see https://nodejs.org/api/packages.html#syntax-detection
 */
function loadsAsCommonJs(file: string, source: string, cache: Map<string, string | undefined>): boolean {
  if (file.endsWith(".cjs")) return true;
  const type = packageType(dirname(file), cache);
  if (type === "module") return false;
  if (type === "commonjs") return true;
  try {
    compileFunction(source.replace(/^#!/, "//"), ["exports", "require", "module", "__filename", "__dirname"]);
    return true;
  } catch (error) {
    if (error instanceof SyntaxError) return false;
    throw error;
  }
}

/** Base64 digits of a source map's variable-length quantities. */
const BASE64 = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";

/** The signed integers of one source-map segment, in order. */
function decodeSegment(segment: string): number[] {
  const values: number[] = [];
  let value = 0;
  let shift = 0;
  for (const character of segment) {
    const digit = BASE64.indexOf(character);
    value += (digit & 31) << shift;
    if (digit & 32) { shift += 5; continue; }
    values.push(value & 1 ? -(value >> 1) : value >> 1);
    value = 0;
    shift = 0;
  }
  return values;
}

/**
 * Re-lay the lines of esbuild's reprint of a file at the lines they had in
 * the original, by blank-line padding guided by the source map. esbuild's own
 * diagnostics for a bundled file do not read input source maps, so this is
 * what keeps a build error in a rewritten dependency on its real line. A line
 * the map does not anchor, or that would have to move up, stays where it is.
 *
 * @param code - esbuild's reprint.
 * @param mappings - The `mappings` field of its source map.
 */
function restoreLines(code: string, mappings: string): string {
  const generated = code.split("\n");
  const anchors = mappings.split(";");
  const out: string[] = [];
  let sourceLine = 0;
  generated.forEach((line, index) => {
    let anchor: number | undefined;
    for (const segment of (anchors[index] ?? "").split(",")) {
      const fields = decodeSegment(segment);
      if (fields.length < 4) continue;
      sourceLine += fields[2] ?? 0;
      anchor ??= sourceLine;
    }
    while (anchor !== undefined && out.length < anchor) out.push("");
    out.push(line);
  });
  return out.join("\n");
}

/**
 * Give each CommonJS file in the bundle the `__dirname` and `__filename` Node
 * would give it.
 *
 * The bundle is ESM, where those names do not exist, so a dependency that
 * locates its own files through them (a native helper beside its wrapper, a
 * data file) would throw once bundled. A file Node loads as CommonJS (see
 * `loadsAsCommonJs`) has its free references to the two names replaced by the
 * absolute directory and path it was read from on the packing machine, which
 * is where the live build runs; the files stay where the package manager put
 * them. ES modules are untouched, as Node leaves the names undefined there.
 * The replacement is esbuild's own `define`, which is scope-aware: a file that
 * binds either name itself keeps its binding, and a hashbang or `"use strict"`
 * stays first. The rewrite keeps every statement on its original line, so a
 * later build diagnostic points at the dependency's own lines, and a file that
 * cannot be rewritten is left for esbuild to report at its own location. A
 * dependency whose file is missing fails in its own read with the real path
 * in the error. An ES module's `import.meta.url`-derived paths are not
 * rewritten: they resolve against the bundle.
 */
function moduleLocation(): Plugin {
  const types = new Map<string, string | undefined>();
  return {
    name: "module-location",
    setup(builder) {
      builder.onLoad({ filter: /\.c?js$/, namespace: "file" }, async (args) => {
        const source = await readFile(args.path, "utf8");
        if (!/\b__(?:dirname|filename)\b/.test(source) || !loadsAsCommonJs(args.path, source, types)) return undefined;
        try {
          const { code, map } = await transform(source, {
            loader: "js", sourcefile: args.path, sourcemap: "external", sourcesContent: false,
            define: { __dirname: JSON.stringify(dirname(args.path)), __filename: JSON.stringify(args.path) },
          });
          const { mappings } = JSON.parse(map) as { mappings: string };
          return { contents: restoreLines(code, mappings), loader: "js", resolveDir: dirname(args.path) };
        } catch { return undefined; }
      });
    },
  };
}

/** Describe without leaking top-level timers or module caches into pack/push. */
function describe(path: string): Promise<DeckDescription> {
  return new Promise((resolveDescription, reject) => {
    const worker = new Worker(path);
    let received = false;
    const timeout = setTimeout(() => { void worker.terminate(); reject(new Error("The deck did not describe itself within 10 seconds.")); }, 10_000);
    worker.once("error", (error: Error) => { clearTimeout(timeout); reject(error); });
    worker.once("message", (description: DeckDescription) => {
      received = true;
      clearTimeout(timeout);
      void worker.terminate().then(() => { resolveDescription(description); }, reject);
    });
    worker.once("exit", (code) => { if (!received && code !== 0) { clearTimeout(timeout); reject(new Error(`The describing worker exited ${String(code)}.`)); } });
  });
}

/** Staging cleanup must release a publication if its failure prevents the producer from receiving the ownership handle. */
async function discardStaging(staging: string, release: (() => Promise<void>) | undefined): Promise<void> {
  try { await rm(staging, { recursive: true, force: true }); }
  catch (error) { await release?.(); throw error; }
}

/** Publish a deterministic build; an unchanged deck reuses its directory and id.
 *
 * @param options - The user's module, output directory and profile name.
 * @returns The complete immutable build, its profile description and producer ownership to release after the caller's work ends.
 * @throws Error when bundling or describing the deck fails.
 *
 * @internal
 */
export async function buildDeck(options: DeckBuildOptions): Promise<DeckBuild> {
  const folder = resolve(options.outDir, "live");
  await mkdir(folder, { recursive: true });
  const staging = await mkdtemp(join(folder, ".build-"));
  let release: (() => Promise<void>) | undefined;
  try {
    await writeFile(join(staging, "package.json"), JSON.stringify({ type: "module" }));
    await build({
      entryPoints: [
        { in: fileURLToPath(new URL("./deck-worker.js", import.meta.url)), out: "worker" },
        { in: options.deckModule, out: "deck" },
        { in: "liquideck:describe", out: "describe" },
      ],
      outdir: staging, bundle: true, splitting: true, platform: "node", format: "esm", target: "node24",
      jsx: "automatic", jsxImportSource: "@liquideck/core", banner: { js: REQUIRE_SHIM }, legalComments: "none", logLevel: "silent",
      plugins: [entries(options.deckModule), moduleLocation()],
    });
    const deck = await describe(join(staging, "describe.js"));
    await rm(join(staging, "describe.js"));
    const profileKey: ProfileKey = { deviceType: deck.device.type, pageCount: deck.pages.length, name: options.profileName };
    await writeJson(join(staging, "build.json"), { protocol: PROTOCOL, profileKey });
    const hash = createHash("sha256");
    for (const file of (await filesUnder(staging)).sort()) { hash.update(file); hash.update(await readFile(join(staging, file))); }
    const id = hash.digest("hex");
    release = await publishBuild(folder, staging, id);
    return { folder, id, deck, profileKey, release };
  } finally { await discardStaging(staging, release); }
}
