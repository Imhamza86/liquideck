/**
 * Loading a user project's deck into the process that calls: bundle the
 * project's `src/` and import the bundle.
 *
 * Importing the bundle runs the project's code here: every module's
 * top-level code, and whatever it imports from the project's
 * `node_modules`, runs with this process's files, network and environment.
 * So this is called only on code this repository wrote (a fixture, a
 * recorded scenario's change, a test's project), or inside the sealed
 * child that scores a run (`../evals/scoring-child.ts`). Scoring an
 * agent's project goes through `../evals/sealed-runner.ts`, and a
 * dependency-cruiser rule keeps the rest of `scripts/evals/` from
 * importing this module.
 */
import { readdir } from "node:fs/promises";
import { join, relative } from "node:path";
import { pathToFileURL } from "node:url";

import { build } from "esbuild";

import { isRuntimeSource } from "./deck.ts";
import type { LoadedDeck } from "./deck.ts";

/** Every module file under a directory, `.ts` and `.tsx`, declarations and tests left out. */
async function moduleFiles(dir: string): Promise<string[]> {
  const entries = await readdir(dir, { withFileTypes: true, recursive: true });
  return entries
    .filter((entry) => entry.isFile() && /\.tsx?$/.test(entry.name) && !/\.d\.ts$|\.test\.tsx?$/.test(entry.name))
    .map((entry) => join(entry.parentPath, entry.name))
    .sort();
}

/**
 * Bundle and import a user project: its deck, every module under `src/`,
 * and its own test deck and projection.
 *
 * The entry is written as text and resolved from the project, so the
 * framework comes from the project's `node_modules`, and esbuild reads the
 * project's `tsconfig.json`, so JSX goes through the project's own
 * `jsxImportSource`. esbuild works from the project, so a bundling error
 * names the project's files from it wherever the caller runs. The bundle is
 * imported with a fresh query string, so a re-run in the same process never
 * sees a cached module.
 *
 * @param project - The project, with `src/deck.ts` or `src/deck.tsx`.
 * @param bundleFile - Where to write the bundle.
 * @returns The deck, the sources and the runtime.
 * @throws Error when bundling fails, there is no deck module, or the bundle
 * lacks what the harness needs.
 */
export async function loadDeck(project: string, bundleFile: string): Promise<LoadedDeck> {
  const files = await moduleFiles(join(project, "src"));
  const deckFile = files.find((file) => /^src\/deck\.tsx?$/.test(relative(project, file)));
  if (deckFile === undefined) {
    throw new Error("the project has no src/deck.ts or src/deck.tsx to default-export its deck.");
  }
  const specifier = (file: string): string => JSON.stringify(`./${relative(project, file)}`);
  const contents = [
    `export { default as deck } from ${specifier(deckFile)};`,
    `export { startDeck } from "@liquideck/testing";`,
    `export { projectTree } from "@liquideck/core";`,
    ...files.map((file, index) => `import * as m${String(index)} from ${specifier(file)};`),
    `export const modules = [${files.map((_, index) => `m${String(index)}`).join(", ")}];`,
  ].join("\n");
  await build({
    stdin: { contents, resolveDir: project, sourcefile: "eval-entry.ts", loader: "ts" },
    absWorkingDir: project,
    tsconfig: join(project, "tsconfig.json"),
    outfile: bundleFile,
    bundle: true,
    platform: "node",
    format: "esm",
    target: "node24",
    logLevel: "silent",
  });
  const url = pathToFileURL(bundleFile);
  url.searchParams.set("t", String(Date.now()) + String(Math.random()));
  const loaded = (await import(url.href)) as Record<string, unknown>;
  const { deck, startDeck, projectTree, modules } = loaded;
  if (deck === undefined) {
    throw new Error(`${relative(project, deckFile)} has no default export, so there is no deck to mount.`);
  }
  if (typeof startDeck !== "function" || typeof projectTree !== "function" || !Array.isArray(modules)) {
    throw new Error("the project's @liquideck/testing and @liquideck/core do not export startDeck and projectTree.");
  }
  const exported: unknown[] = (modules as unknown[]).flatMap((module) => (typeof module === "object" && module !== null ? (Object.values(module) as unknown[]) : []));
  const sources = [...new Set(exported.filter(isRuntimeSource))];
  return {
    deck,
    sources,
    startDeck: startDeck as LoadedDeck["startDeck"],
    projectTree: projectTree as LoadedDeck["projectTree"],
  };
}
