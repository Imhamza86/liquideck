/**
 * The truth side of an eval on a v2 arm: what the finished deck actually
 * does when a question's events are delivered, observed on v2's test deck.
 *
 * As on today's arm (`truth.ts`), nobody's reading of the code is the truth.
 * The project's deck is mounted headless with `startDeck` from the
 * project's own `@liquideck/testing/next`, the events are delivered (a
 * source's report with `serve`, its failure with `fail`, a press with the
 * key's `tap` or `hold`), and what the key shows afterwards and every
 * action fired are what happened. The test deck records actions and runs
 * none, and nothing is fetched: data reaches the deck only when a question
 * serves it. v2 has no simulator yet, so there is one surface.
 *
 * A key draws a tree, which is too detailed to predict, so a key's look is
 * compared through the projection the drawing side defines (`projectTree`
 * in `@liquideck/core/next`): its texts, its main colour, its glow and
 * whether it moves. The projection is taken in the project's own runtime
 * and written as plain JSON (see {@link ProjectionJson}).
 *
 * The agent chose the slots and its source's shape, so the keys are found
 * as on today's arm: every polled source the project defines is served probe data,
 * a distinct number in every field a count can be shown from, built from
 * the source's `shape`; the key on the starting page that carries a wanted
 * key's pattern is that key, and the probe number it shows names the
 * source and field it counts. A count in the scenario's terms is then
 * served in the source's own shape by writing it into that field.
 *
 * A count is shown from an integer field, or from a list field as the
 * list's length, since a source may carry the items it counts: a number
 * written into a list is that many valid elements.
 *
 * The project is loaded as one bundle holding its deck, every module under
 * its `src/` (where its sources are found) and its installed
 * `@liquideck/testing/next` and `@liquideck/core/next`, so the deck, the
 * test deck and the projection share one copy of the runtime under test.
 */

import { readdir } from "node:fs/promises";
import { join, relative } from "node:path";
import { pathToFileURL } from "node:url";

import { build } from "esbuild";

import { isRecord } from "../fixtures/scenario.ts";
import type { CountKeysScenario, Question, ScenarioEvent } from "./scenario.ts";

/** The local time every question's deck starts at, as the v2 tests start theirs: a Monday morning. */
export const DECK_AT = "2026-11-02T10:40";

/** The rows and columns of a page on the Stream Deck + XL, where keys are looked for. */
const PAGE = { rows: 4, columns: 9 } as const;

/**
 * The numbers written into the sources' count fields to see which one a
 * key shows: distinct across every source, and unlike any count or label a
 * deck would show by chance.
 */
const PROBE_VALUES = [41, 43, 47, 53, 59, 61, 67, 71, 73, 79, 83, 89, 97, 101, 103, 107, 109, 113, 127, 131, 137, 139, 149, 151, 157, 163, 167, 173, 179, 181] as const;

/** The value every date field is given: a fixed moment, never the wall clock. */
const PROBE_DATE = new Date("2026-11-02T09:00:00.000Z");

// ---------------------------------------------------------------- the runtime, as the harness uses it

/** A shape of a source's data, as v2's `shape.d.ts` writes it. */
export type Shape = Readonly<Record<string, unknown>>;

/**
 * A v2 source as the runtime makes it: its name, and the shape it was
 * defined with. An event source also has `keep`, and its shape is one
 * event's, not its data's (its data is the last `keep` events).
 */
export interface RuntimeSource {
  readonly name: string;
  readonly shape: Shape;
  readonly keep?: number;
  patch(change: (data: never) => unknown): unknown;
}

/** Whether a source is polled, so its data is one record of its shape, which a probe can be written into. */
function isPolled(source: RuntimeSource): boolean {
  return source.keep === undefined;
}

/** An action the test deck recorded. */
export interface RuntimeFired {
  readonly action: string;
  readonly payload?: unknown;
}

/** A key on the test deck. */
interface RuntimeKey {
  readonly shows: unknown;
  readonly texts: readonly string[];
  tap(): Promise<void>;
  hold(): Promise<void>;
}

/** The test deck, as far as the harness drives it (`api/testing.d.ts`). */
interface RuntimeTestDeck {
  readonly page: string;
  key(row: number, column: number): RuntimeKey;
  readonly fired: readonly RuntimeFired[];
  serve(source: RuntimeSource, data: unknown): Promise<void>;
  fail(source: RuntimeSource, message: string): Promise<void>;
}

/** What the project's bundle exports. */
export interface LoadedTreeDeck {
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
 * Bundle and import a v2 project: its deck, every module under `src/`, and
 * its own test deck and projection.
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
export async function loadTreeDeck(project: string, bundleFile: string): Promise<LoadedTreeDeck> {
  const files = await moduleFiles(join(project, "src"));
  const deckFile = files.find((file) => /^src\/deck\.tsx?$/.test(relative(project, file)));
  if (deckFile === undefined) {
    throw new Error("the project has no src/deck.ts or src/deck.tsx to default-export its deck.");
  }
  const specifier = (file: string): string => JSON.stringify(`./${relative(project, file)}`);
  const contents = [
    `export { default as deck } from ${specifier(deckFile)};`,
    `export { startDeck } from "@liquideck/testing/next";`,
    `export { projectTree } from "@liquideck/core/next";`,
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
    throw new Error("the project's @liquideck/testing/next and @liquideck/core/next do not export startDeck and projectTree.");
  }
  const exported: unknown[] = (modules as unknown[]).flatMap((module) => (typeof module === "object" && module !== null ? (Object.values(module) as unknown[]) : []));
  const sources = [...new Set(exported.filter(isRuntimeSource))];
  return { deck, sources, startDeck: startDeck as LoadedTreeDeck["startDeck"], projectTree: projectTree as LoadedTreeDeck["projectTree"] };
}

// ---------------------------------------------------------------- data from a shape

/**
 * The path of every field of a shape a count can be shown from: an integer
 * field, or a list field (its length), nested records included. A list's
 * elements are not looked into: a count inside one element counts nothing
 * of the source's.
 */
export function countFields(shape: Shape, prefix: readonly string[] = []): string[][] {
  return Object.entries(shape).flatMap(([field, kind]) => {
    const name = field.replace(/\?$/, "");
    if (kind === "integer" || Array.isArray(kind)) {
      return [[...prefix, name]];
    }
    return isRecord(kind) && !("oneOf" in kind) ? countFields(kind, [...prefix, name]) : [];
  });
}

/**
 * Valid data for a shape, as the base every probe and count is written
 * into: each field given its {@link baseValue}. An optional field is given
 * a value too, so a probe in it can show.
 *
 * @throws Error naming the field whose kind the shape format does not have.
 */
export function baseData(shape: Shape, prefix = ""): Record<string, unknown> {
  return Object.fromEntries(
    Object.entries(shape).map(([field, kind]) => {
      const name = field.replace(/\?$/, "");
      return [name, baseValue(kind, `${prefix}${name}`)];
    }),
  );
}

/**
 * A valid value of one kind: zero for a number, an empty string, `false`, a
 * fixed date, a `oneOf`'s first value, a record filled the same way, and an
 * empty list.
 *
 * @param kind - The kind, as the shape format writes it.
 * @param where - The field's path, for the error.
 * @throws Error naming the field whose kind the shape format does not have.
 */
function baseValue(kind: unknown, where: string): unknown {
  if (kind === "integer" || kind === "number") {
    return 0;
  }
  if (kind === "string") {
    return "";
  }
  if (kind === "boolean") {
    return false;
  }
  if (kind === "date") {
    return PROBE_DATE;
  }
  if (Array.isArray(kind)) {
    return [];
  }
  const values: unknown = isRecord(kind) ? kind["oneOf"] : undefined;
  if (Array.isArray(values)) {
    return values[0] as unknown;
  }
  if (isRecord(kind)) {
    return baseData(kind, `${where}.`);
  }
  throw new Error(`the shape's field ${where} is of no kind the shape format has`);
}

/** The kind of the field at a path of a shape, optional or not, or `undefined` when the shape has none there. */
function kindAt(shape: Shape, path: readonly string[]): unknown {
  let kind: unknown = shape;
  for (const name of path) {
    if (!isRecord(kind)) {
      return undefined;
    }
    kind = name in kind ? kind[name] : kind[`${name}?`];
  }
  return kind;
}

/**
 * A copy of data with a count written into one of the shape's count fields:
 * the number itself into an integer field, and that many valid elements
 * into a list.
 *
 * @throws Error when the field is not one {@link countFields} finds.
 */
export function withCount(shape: Shape, data: unknown, path: readonly string[], count: number): unknown {
  const kind = kindAt(shape, path);
  const where = path.join(".");
  if (kind === "integer") {
    return withField(data, path, count);
  }
  if (Array.isArray(kind)) {
    return withField(data, path, Array.from({ length: count }, () => baseValue(kind[0], `${where}[]`)));
  }
  throw new Error(`the shape's field ${where} holds no count: it is neither an integer nor a list`);
}

/** A copy of data with one field, by path, set to a value. */
function withField(data: unknown, path: readonly string[], value: unknown): unknown {
  const [head, ...rest] = path;
  const record = data as Record<string, unknown>;
  return head === undefined ? value : { ...record, [head]: withField(record[head], rest, value) };
}

// ---------------------------------------------------------------- the projection, as JSON

/**
 * A key's look as the reader predicts it and the runner compares it: the
 * drawing side's projection (`projectTree`) written as plain JSON.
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

/** A value as JSON writes it, so a recorded payload compares with a written one: dates as ISO strings, nothing undefined. */
export function asJson(value: unknown): unknown {
  return value === undefined ? undefined : JSON.parse(JSON.stringify(value));
}

// ---------------------------------------------------------------- finding the keys

/** A wanted key, found on the starting page. */
export interface LocatedTreeKey {
  /** The state it counts. */
  readonly state: string;
  /** Where the agent placed it on the page the deck starts on. */
  readonly slot: { readonly row: number; readonly column: number };
  /** The source whose count field it shows. */
  readonly source: RuntimeSource;
  /** The path of the field of the source's data the key shows, or `undefined` when it shows none. */
  readonly field: readonly string[] | undefined;
}

/** What locating the wanted keys found: the keys, and why any could not be found. */
export interface LocatedTrees {
  readonly keys: ReadonlyMap<string, LocatedTreeKey>;
  readonly problems: readonly string[];
}

/** A probe: one source's count field and the number written into it. */
interface Probe {
  readonly source: RuntimeSource;
  readonly field: readonly string[];
  readonly value: number;
}

/** Whether any of the strings shows a number as a number of its own, not inside a longer one. */
export function showsNumber(strings: readonly string[], value: number): boolean {
  const pattern = new RegExp(`(^|[^0-9])${String(value)}([^0-9]|$)`);
  return strings.some((text) => pattern.test(text));
}

/**
 * Find the scenario's keys on the page the deck starts on, by what they
 * show once every source has reported probe data.
 *
 * @param loaded - The project's deck and runtime.
 * @param scenario - The scenario naming the keys.
 * @returns The keys found, and a line for each that was not found or was
 * found more than once.
 */
export async function locateTreeKeys(loaded: LoadedTreeDeck, scenario: CountKeysScenario): Promise<LocatedTrees> {
  const polled = loaded.sources.filter(isPolled);
  const probes: Probe[] = polled.flatMap((source) => countFields(source.shape).map((field) => ({ source, field, value: 0 })));
  const numbered = probes.map((probe, index) => ({ ...probe, value: PROBE_VALUES[index % PROBE_VALUES.length] ?? 0 }));
  const live = await loaded.startDeck(loaded.deck, { at: DECK_AT });
  for (const source of polled) {
    let data: unknown = baseData(source.shape);
    for (const probe of numbered.filter((entry) => entry.source === source)) {
      data = withCount(source.shape, data, probe.field, probe.value);
    }
    await live.serve(source, data);
  }
  const candidates: { slot: { row: number; column: number }; texts: readonly string[] }[] = [];
  for (let row = 0; row < PAGE.rows; row++) {
    for (let column = 0; column < PAGE.columns; column++) {
      candidates.push({ slot: { row, column }, texts: live.key(row, column).texts });
    }
  }
  const keys = new Map<string, LocatedTreeKey>();
  const problems: string[] = [];
  for (const wanted of scenario.keys) {
    const matches = candidates.filter((candidate) => candidate.texts.some((text) => wanted.shows.test(text)));
    const [match, ...others] = matches;
    if (match === undefined) {
      problems.push(`no key on the ${live.page} page, where the deck starts, shows ${String(wanted.shows)} (the ${wanted.state} key)`);
      continue;
    }
    if (others.length > 0) {
      problems.push(`${String(matches.length)} keys show ${String(wanted.shows)} (the ${wanted.state} key), at ${matches.map((m) => `${String(m.slot.row)},${String(m.slot.column)}`).join("; ")}`);
      continue;
    }
    const probe = numbered.find((entry) => showsNumber(match.texts, entry.value));
    if (probe === undefined) {
      problems.push(`the ${wanted.state} key at ${String(match.slot.row)},${String(match.slot.column)} shows none of the count fields (an integer, or a list's length) of any source the project defines`);
      continue;
    }
    keys.set(wanted.state, { state: wanted.state, slot: match.slot, source: probe.source, field: probe.field });
  }
  return { keys, problems };
}

// ---------------------------------------------------------------- delivering a question

/** One event as the deck received it, written for the results and the reader. */
export type TreeDelivered =
  | { readonly type: "data"; readonly source: string; readonly data: unknown }
  | { readonly type: "failure"; readonly source: string; readonly message: string }
  | { readonly type: "tap" | "hold" };

/** What delivering a question's events to the finished deck produced. */
export interface TreeObservation {
  /** The events as the deck received them: counts as data in the source's own shape. */
  readonly delivered: readonly TreeDelivered[];
  /** What the key shows after the last event, projected. */
  readonly shows: ProjectionJson;
  /** Every action fired during the events, in order, as JSON writes it. */
  readonly fired: readonly RuntimeFired[];
}

/**
 * The data a counts event serves: the source's base data, with every
 * located key fed from it given its count in its field.
 *
 * @throws Error when a key fed from this source shows none of its fields.
 */
export function countsData(counts: Readonly<Record<string, number>>, source: RuntimeSource, located: LocatedTrees): unknown {
  let data: unknown = baseData(source.shape);
  for (const sibling of located.keys.values()) {
    if (sibling.source !== source) {
      continue;
    }
    if (sibling.field === undefined) {
      throw new Error(`the ${sibling.state} key shows none of the count fields of source ${JSON.stringify(source.name)}, so its count cannot be delivered`);
    }
    data = withCount(source.shape, data, sibling.field, counts[sibling.state] ?? 0);
  }
  return data;
}

/** A question's event as the deck receives it. */
function toDelivered(event: ScenarioEvent, key: LocatedTreeKey, located: LocatedTrees): TreeDelivered {
  switch (event.type) {
    case "counts":
      return { type: "data", source: key.source.name, data: countsData(event.counts, key.source, located) };
    case "failure":
      return { type: "failure", source: key.source.name, message: event.message };
    case "tap":
    case "hold":
      return { type: event.type };
  }
}

/**
 * Deliver a question's events to a freshly started deck and record what the
 * key shows and what fired.
 *
 * @param loaded - The project's deck and runtime.
 * @param key - The key the question is about.
 * @param located - Every key found, so a count reaches each in its field.
 * @param question - The question.
 */
export async function observeTree(loaded: LoadedTreeDeck, key: LocatedTreeKey, located: LocatedTrees, question: Question): Promise<TreeObservation> {
  const live = await loaded.startDeck(loaded.deck, { at: DECK_AT });
  const delivered: TreeDelivered[] = [];
  for (const event of question.events) {
    const sent = toDelivered(event, key, located);
    delivered.push(sent);
    switch (event.type) {
      case "counts":
        await live.serve(key.source, sent.type === "data" ? sent.data : undefined);
        break;
      case "failure":
        await live.fail(key.source, event.message);
        break;
      case "tap":
        await live.key(key.slot.row, key.slot.column).tap();
        break;
      case "hold":
        await live.key(key.slot.row, key.slot.column).hold();
        break;
    }
  }
  return {
    delivered: delivered.map((event) => (event.type === "data" ? { ...event, data: asJson(event.data) } : event)),
    shows: projectionJson(loaded.projectTree(live.key(key.slot.row, key.slot.column).shows)),
    fired: live.fired.map((fired) => asJson(fired) as RuntimeFired),
  };
}

/**
 * The `keys` check on a v2 deck: every key the scenario wants is found by
 * what it shows, shows its count once the scenario's counts are served, and
 * fires something on a tap or a hold. Either gesture counts as the press
 * until the house gesture is decided.
 */
export async function checkTreeKeys(loaded: LoadedTreeDeck, scenario: CountKeysScenario, located: LocatedTrees): Promise<{ check: "keys"; ok: boolean; message: string }> {
  const problems = [...located.problems];
  const found: string[] = [];
  for (const key of located.keys.values()) {
    const where = `${String(key.slot.row)},${String(key.slot.column)}`;
    const count = scenario.counts[key.state] ?? 0;
    let data: unknown;
    try {
      data = countsData(scenario.counts, key.source, located);
    } catch (error: unknown) {
      problems.push(error instanceof Error ? error.message : String(error));
      continue;
    }
    const counted = async (): Promise<RuntimeTestDeck> => {
      const live = await loaded.startDeck(loaded.deck, { at: DECK_AT });
      await live.serve(key.source, data);
      return live;
    };
    const shown = (await counted()).key(key.slot.row, key.slot.column).texts;
    if (!showsNumber(shown, count)) {
      problems.push(`the ${key.state} key at ${where} does not show its count ${String(count)} (it shows ${JSON.stringify(shown)})`);
      continue;
    }
    const gestures: string[] = [];
    for (const gesture of ["tap", "hold"] as const) {
      const live = await counted();
      const before = live.fired.length;
      await live.key(key.slot.row, key.slot.column)[gesture]();
      if (live.fired.length > before) {
        gestures.push(gesture);
      }
    }
    if (gestures.length === 0) {
      problems.push(`the ${key.state} key at ${where} fires nothing on a tap or a hold`);
      continue;
    }
    found.push(`${key.state} at ${where} shows ${String(count)} and fires on a ${gestures.join(" and a ")}`);
  }
  return problems.length === 0 ? { check: "keys", ok: true, message: `keys: ${found.join("; ")}.` } : { check: "keys", ok: false, message: `keys: ${problems.join("; ")}.` };
}
