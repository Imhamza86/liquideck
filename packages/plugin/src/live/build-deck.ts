/**
 * Bundle the reloadable unit: the user's deck, core, live world and surface.
 * The describe entry shares the same core so its identity-based deck marker
 * can be read. Describing runs in a disposable worker, never the CLI process.
 */
import { createHash } from "node:crypto";
import { mkdir, mkdtemp, readFile, rename, rm, writeFile } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { Worker } from "node:worker_threads";
import type { DeckDescription } from "@liquideck/core";
import { build, type Plugin } from "esbuild";

import { REQUIRE_SHIM, filesUnder } from "../pack/stage.js";
import { PROTOCOL, writeJson, type ProfileKey } from "./live-folder.js";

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

/** A published immutable build and its plain-data description.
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

/** Publish a deterministic build; an unchanged deck reuses its directory and id.
 *
 * @param options - The user's module, output directory and profile name.
 * @returns The complete immutable build and its profile description.
 * @throws Error when bundling or describing the deck fails.
 *
 * @internal
 */
export async function buildDeck(options: DeckBuildOptions): Promise<DeckBuild> {
  const folder = resolve(options.outDir, "live");
  await mkdir(folder, { recursive: true });
  const staging = await mkdtemp(join(folder, ".build-"));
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
      plugins: [entries(options.deckModule)],
    });
    const deck = await describe(join(staging, "describe.js"));
    await rm(join(staging, "describe.js"));
    const profileKey: ProfileKey = { deviceType: deck.device.type, pages: deck.pages, dials: deck.stripLayer || deck.dials.length > 0, name: options.profileName };
    await writeJson(join(staging, "build.json"), { protocol: PROTOCOL, profileKey });
    const hash = createHash("sha256");
    for (const file of (await filesUnder(staging)).sort()) { hash.update(file); hash.update(await readFile(join(staging, file))); }
    const id = hash.digest("hex");
    try { await rename(staging, join(folder, id)); }
    catch (error) {
      if (!(error instanceof Error && "code" in error && (error.code === "EEXIST" || error.code === "ENOTEMPTY"))) throw error;
    }
    return { folder, id, deck, profileKey };
  } finally { await rm(staging, { recursive: true, force: true }); }
}
