/**
 * Bundle the reloadable unit: the user's deck, core, live world and surface.
 * The describe entry shares the same core so its identity-based deck marker
 * can be read. Describing runs in a disposable worker, never the CLI process.
 */
import { createHash } from "node:crypto";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { Worker } from "node:worker_threads";
import type { DeckDescription } from "@liquideck/core";
import { build, type Plugin } from "esbuild";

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

/**
 * Give each bundled CommonJS file its own `__dirname` and `__filename`.
 *
 * The bundle is ESM, where those names do not exist, so a dependency that
 * finds its own files through them (a native helper beside its wrapper, a
 * data file) would throw once bundled. Each such file gets the directory and
 * path it was read from, so it finds the same files it finds unbundled; the
 * files stay where the package manager put them, which is where the live
 * build already runs, on the machine that packed it. A file that declares
 * either name itself is left alone, and a missing file fails in the
 * dependency's own read with the real path in the error.
 */
function moduleLocation(): Plugin {
  return {
    name: "module-location",
    setup(builder) {
      builder.onLoad({ filter: /\.c?js$/ }, async (args) => {
        const source = await readFile(args.path, "utf8");
        if (!/\b__(?:dirname|filename)\b/.test(source) || /\b(?:const|let|var|function)\s+__(?:dirname|filename)\b/.test(source)) return undefined;
        const location = `var __filename = ${JSON.stringify(args.path)}, __dirname = ${JSON.stringify(dirname(args.path))};\n`;
        return { contents: location + source, loader: "js", resolveDir: dirname(args.path) };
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
