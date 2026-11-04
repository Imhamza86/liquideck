/**
 * A user project's deck, loaded to be driven on its own test deck.
 *
 * A runner never reads a project's code to judge it: it bundles the
 * project's `src/deck.ts` with every module under `src/`, imports the bundle,
 * and starts the deck headless with the project's own `startDeck` (from
 * `@liquideck/testing`), so the framework that runs is the one the
 * project installed. The test deck serves data only when told to, records
 * every action and runs none, so nothing real is touched.
 *
 * What a key shows is a drawing tree, too detailed to compare whole, so a
 * runner compares it through the drawing side's projection (`projectTree`),
 * the one a project's own tests assert through: its texts, its main colour,
 * its glow and whether it moves, written as plain JSON
 * ({@link ProjectionJson}). The projection's `textOpacity` is left out, because
 * neither a reader's prediction nor a scenario's expected look states it.
 *
 * The recorded scenarios (`./checks.ts`) and the evals (`../evals/`) both
 * drive a deck through this module.
 */
import { readdir } from "node:fs/promises";
import { join, relative } from "node:path";
import { pathToFileURL } from "node:url";

import { build } from "esbuild";

import { isRecord } from "./scenario.ts";

/** The local time every runner starts a deck at, as the project's own tests start theirs: a Monday morning. */
export const DECK_AT = "2026-11-02T10:40";

/** The rows and columns of a page on the Stream Deck + XL. */
export const PAGE = { rows: 4, columns: 9 } as const;

/** A shape of a source's data, as `defineSource` takes it. */
export type Shape = Readonly<Record<string, unknown>>;

/**
 * A source as the runtime makes it: its name, and the shape it was
 * defined with. A feed also has `keep`, and its shape is one
 * event's, not its data's (its data is the last `keep` events).
 */
export interface RuntimeSource {
  readonly name: string;
  readonly shape: Shape;
  readonly keep?: number;
  patch(change: (data: never) => unknown): unknown;
}

/** Whether a source is polled, so its data is one record of its shape, which a probe can be written into. */
export function isPolled(source: RuntimeSource): boolean {
  return source.keep === undefined;
}

/** An action the test deck recorded. */
export interface RuntimeFired {
  readonly action: string;
  readonly payload?: unknown;
}

/** A key on the test deck. */
export interface RuntimeKey {
  readonly shows: unknown;
  readonly texts: readonly string[];
  tap(): Promise<void>;
  hold(): Promise<void>;
}

/** The test deck, as far as a runner drives it (`startDeck` from `@liquideck/testing`). */
export interface RuntimeTestDeck {
  readonly page: string;
  key(row: number, column: number): RuntimeKey;
  readonly fired: readonly RuntimeFired[];
  serve(source: RuntimeSource, data: unknown): Promise<void>;
  fail(source: RuntimeSource, message: string): Promise<void>;
  /** A feed pushes an event, which the deck receives over the feed's connection. */
  emit(feed: RuntimeSource, event: unknown): Promise<void>;
  /** The device was replugged: the deck fetches every polled source now, so it sees what was served or failed since its last fetch. */
  replug(): Promise<void>;
}

/** What the project's bundle exports. */
export interface LoadedDeck {
  /** The project's deck, `src/deck.ts`'s default export. */
  readonly deck: unknown;
  /** Every source the project's modules export, each once. */
  readonly sources: readonly RuntimeSource[];
  /** The project's `startDeck`. */
  startDeck(deck: unknown, options: { readonly at: string }): Promise<RuntimeTestDeck>;
  /** The project's `projectTree`. */
  projectTree(tree: unknown): unknown;
}

/** Whether a value is a source the runtime made: a name, a shape and `patch`. */
export function isRuntimeSource(value: unknown): value is RuntimeSource {
  if (typeof value !== "object" || value === null) {
    return false;
  }
  const { name, shape, patch } = value as Record<string, unknown>;
  return typeof name === "string" && typeof patch === "function" && typeof shape === "object" && shape !== null && !Array.isArray(shape);
}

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
 * `jsxImportSource`. The bundle is imported with a fresh query string, so a
 * re-run in the same process never sees a cached module.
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
  return { deck, sources, startDeck: startDeck as LoadedDeck["startDeck"], projectTree: projectTree as LoadedDeck["projectTree"] };
}

// ---------------------------------------------------------------- the projection, as JSON

/**
 * A key's look as the reader predicts it and the runner compares it: four
 * fields of the drawing side's projection (`projectTree`) written as plain
 * JSON. Its `textOpacity` is not among them.
 *
 * - `texts`: the text of every `text` element, in document order.
 * - `color`: the first paint that is not black, `none` or a gradient, or
 *   `null` when there is none.
 * - `glow`: the halo's opacity times its ancestors', 0 with no halo,
 *   rounded to two places so a product of opacities compares exactly.
 * - `moves`: the outermost animation's `period`, `start` (an ISO date) and
 *   `duration` as declared, each `null` when not declared; or `null` when
 *   nothing moves.
 */
export interface ProjectionJson {
  readonly texts: readonly string[];
  readonly color: string | null;
  readonly glow: number;
  readonly moves: { readonly period: number | null; readonly start: string | null; readonly duration: number | null } | null;
}

/** A number of the projection, or `null` when it is not one. */
function numberOrNull(value: unknown): number | null {
  return typeof value === "number" ? value : null;
}

/**
 * Write a projection the runtime returned as {@link ProjectionJson}.
 *
 * @throws Error when the value is not a projection.
 */
export function projectionJson(projection: unknown): ProjectionJson {
  if (!isRecord(projection) || !Array.isArray(projection["texts"]) || typeof projection["glow"] !== "number") {
    throw new Error(`projectTree returned ${JSON.stringify(projection)}, which is not a projection.`);
  }
  const { texts, color, glow, moves } = projection;
  const start = isRecord(moves) ? moves["start"] : undefined;
  return {
    texts: texts.map(String),
    color: typeof color === "string" ? color : null,
    glow: Math.round(glow * 100) / 100,
    moves: isRecord(moves)
      ? {
          period: numberOrNull(moves["period"]),
          start: start instanceof Date ? start.toISOString() : typeof start === "string" ? start : null,
          duration: numberOrNull(moves["duration"]),
        }
      : null,
  };
}

/**
 * A source's data as JSON writes it, so recorded data compares with written
 * data: dates as ISO strings, nothing undefined. A date stays readable as
 * one because the source's published schema says which fields are dates
 * (`"date"` is published as an RFC 3339 date-time string). An action's
 * payload has no such schema, so it is written by {@link firedJson}.
 */
export function asJson(value: unknown): unknown {
  return value === undefined ? undefined : JSON.parse(JSON.stringify(value));
}

/**
 * An action the deck fired, as JSON, so a recorded action compares with one
 * a scenario or a reader wrote. As {@link asJson}, but a `Date` anywhere in
 * the payload is written `{ "$date": "<ISO 8601 in UTC>" }` (MongoDB's
 * relaxed Extended JSON), or `{ "$date": null }` when it names no moment:
 * a payload has no schema saying which strings are dates, so without the
 * tag a fired `Date` would read as the string of the same moment. Already
 * JSON, as a written action is, it comes back as it is.
 */
export function firedJson(fired: RuntimeFired): RuntimeFired {
  return JSON.parse(
    JSON.stringify(fired, function (this: unknown, key: string, written: unknown) {
      // JSON.stringify hands the replacer a Date already turned into its string by toJSON, so the original is read from its holder.
      const original = (this as Record<string, unknown>)[key];
      return original instanceof Date ? { $date: Number.isNaN(original.getTime()) ? null : original.toISOString() } : written;
    }),
  ) as RuntimeFired;
}
