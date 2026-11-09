/**
 * Checked post-subject translations belong to the observer, outside the
 * study project and reader material. They bind actual exported source
 * identities/shapes and literal authored reports to the ask's data. No
 * source fetch, action body or subject-authored observer hook is invoked.
 */
import { createHash } from "node:crypto";
import { lstat, readFile, realpath } from "node:fs/promises";
import { isAbsolute, join, relative } from "node:path";
import { isDeepStrictEqual } from "node:util";

import type { LoadedDeck, RuntimeSource, Shape } from "../fixtures/deck.ts";
import { isRecord } from "../fixtures/scenario.ts";
import { parseSourceInspection } from "../fixtures/source-inspection.ts";
import type { SourceInspection } from "../fixtures/source-inspection.ts";
import { WHOLE_DECK_FAMILIES, wholeDeckDeclaredReports } from "./whole-deck-data.ts";
import type { WholeDeckFamily } from "./whole-deck-data.ts";
import { WHOLE_DECK_CONTRACT } from "./whole-deck-protocol.ts";
import { deckInstant, inScoringZone } from "./truth.ts";
import { decodeValue } from "./wire.ts";

/** A field path is data, never executable JavaScript or a module export request. */
export type DataPath = readonly (string | number)[];
/** Every semantic datum is checked against a field in a report actually delivered. */
interface Binding {
  readonly declared: DataPath;
  readonly delivered: DataPath;
  readonly format: "value" | "instant";
}
/** Quotes locate source declarations and authored fixtures without making them prediction truth. */
export interface MappingCitation {
  readonly file: string;
  readonly firstLine: number;
  readonly quote: string;
  readonly sha256: string;
}
/** One actual source report in the author's representation. */
interface Report {
  readonly value: unknown;
  readonly bindings: readonly Binding[];
  readonly citations: readonly MappingCitation[];
}
/** A source may share an app family with another source; every loaded source is accounted for once. */
export interface MappedSource {
  readonly family: WholeDeckFamily;
  readonly name: string;
  readonly shape: Shape;
  /** Manually checked against the frozen source declaration; the public source face hides cadence. */
  readonly cadenceMs: number;
  /** Null for polling, otherwise the exact public feed retention bound. */
  readonly keep: number | null;
  readonly declaration: MappingCitation;
  readonly variants: Readonly<Record<string, Report>>;
}
/** Admitted immutable meaning of the post-subject mapping. */
export interface WholeDeckMapping {
  readonly contract: typeof WHOLE_DECK_CONTRACT;
  readonly sources: readonly MappedSource[];
}

/** Actual public recording evidence belongs to an exported handle, never a naming convention. */
export interface MappedSourceInspection {
  readonly name: string;
  readonly reading: SourceInspection;
}
/** Shape/data translation plus independently recorded source-kind/retention admission. */
export interface WholeDeckMappingAdmission {
  readonly mapping: WholeDeckMapping;
  readonly bytes: string;
  readonly sha256: string;
  readonly inspections: readonly MappedSourceInspection[];
}

/** Reject extra fields rather than silently interpreting a newer or untrusted contract. */
function closed(value: unknown, keys: readonly string[], where: string): asserts value is Record<string, unknown> {
  if (!isRecord(value) || !isDeepStrictEqual(Object.keys(value).sort(), [...keys].sort())) throw new Error(`${where}: malformed mapping fields.`);
}
/** Paths can only address own inert data, including list lengths, and never prototypes. */
function path(value: unknown): DataPath {
  if (!Array.isArray(value) || !value.every((part: unknown) => typeof part === "string" && part !== "__proto__" && part !== "prototype" && part !== "constructor" || typeof part === "number" && Number.isSafeInteger(part) && part >= 0)) throw new Error("Mapping paths must be data field/index lists.");
  return value as DataPath;
}
/** Reading a mapping field never invokes a function or follows an inherited member. */
function at(value: unknown, steps: DataPath): unknown {
  let found = value;
  for (const step of steps) {
    if (typeof found !== "object" || found === null || !Object.hasOwn(found, step)) throw new Error(`Mapped report lacks ${JSON.stringify(steps)}.`);
    found = (found as Record<string | number, unknown>)[step];
  }
  return found;
}
/** Canonical leaves include list lengths, so an incomplete or extra task list cannot masquerade as Normal. */
function leaves(value: unknown, prefix: DataPath = []): DataPath[] {
  if (value instanceof Date || value === null || typeof value !== "object") return [prefix];
  if (Array.isArray(value)) return [[...prefix, "length"], ...value.flatMap((item: unknown, index) => leaves(item, [...prefix, index]))];
  return Object.entries(value).flatMap(([key, item]) => leaves(item, [...prefix, key]));
}
/** A date can be represented by the authored schema as a Date, ISO instant or epoch milliseconds. */
function instant(value: unknown): unknown {
  const date = value instanceof Date ? value : typeof value === "number" || typeof value === "string" && /(?:Z|[+-]\d{2}:\d{2})$/.test(value) ? new Date(value) : undefined;
  if (date === undefined || !Number.isFinite(date.getTime())) throw new Error("Mapped instant is not a valid explicit date/time.");
  return date.toISOString();
}
/** Validate only the core's existing data-shape shorthand, including closed objects and required task lists. */
function reportValue(shape: unknown, data: unknown, where: string): void {
  if (typeof shape === "string") {
    const ok = shape === "date" ? data instanceof Date && Number.isFinite(data.getTime()) : shape === "integer" ? typeof data === "number" && Number.isSafeInteger(data) : shape === "number" ? typeof data === "number" && Number.isFinite(data) : ["string", "boolean"].includes(shape) && typeof data === shape;
    if (!ok) throw new Error(`${where}: report does not conform to its loaded source shape.`);
    return;
  }
  if (Array.isArray(shape)) {
    if (shape.length !== 1 || !Array.isArray(data)) throw new Error(`${where}: expected a source list.`);
    data.forEach((item: unknown, index) => { reportValue(shape[0], item, `${where}[${String(index)}]`); });
    return;
  }
  if (!isRecord(shape)) throw new Error(`${where}: invalid source shape.`);
  if (Object.keys(shape).join(",") === "oneOf") {
    if (!Array.isArray(shape["oneOf"]) || !shape["oneOf"].includes(data)) throw new Error(`${where}: report is outside the declared choice.`);
    return;
  }
  if (!isRecord(data)) throw new Error(`${where}: expected a source record.`);
  const allowed = Object.keys(shape).map((key) => key.endsWith("?") ? key.slice(0, -1) : key);
  if (Object.keys(data).some((key) => !allowed.includes(key))) throw new Error(`${where}: report has unknown source fields.`);
  for (const [key, kind] of Object.entries(shape)) {
    const optional = key.endsWith("?");
    const field = optional ? key.slice(0, -1) : key;
    if (optional && data[field] === undefined) continue;
    reportValue(kind, data[field], `${where}.${field}`);
  }
}
/** Citations can only identify frozen authored source/test files, never observer material or links. */
function citation(value: unknown): MappingCitation {
  closed(value, ["file", "firstLine", "quote", "sha256"], "citation");
  if (typeof value["file"] !== "string" || !/^(?:src|test)\//.test(value["file"]) || value["file"].includes("\\") || value["file"].split("/").some((part) => part === "" || part === "." || part === "..") || typeof value["firstLine"] !== "number" || !Number.isSafeInteger(value["firstLine"]) || value["firstLine"] < 1 || typeof value["quote"] !== "string" || value["quote"].trim() === "" || typeof value["sha256"] !== "string" || !/^[a-f0-9]{64}$/.test(value["sha256"])) throw new Error("Malformed mapping citation.");
  return value as unknown as MappingCitation;
}

/**
 * Admission fails on any malformed/mismatched mapping before observing or
 * dispatching a reader. Missing required data is not prediction truth or a
 * paid-reader invitation. All original parts remain eligible after admission.
 */
export function validateWholeDeckMapping(raw: unknown, loaded: readonly RuntimeSource[], inspections?: readonly MappedSourceInspection[]): WholeDeckMapping {
  closed(raw, ["contract", "sources"], "whole-deck");
  if (raw["contract"] !== WHOLE_DECK_CONTRACT || !Array.isArray(raw["sources"]) || raw["sources"].length !== loaded.length || loaded.length === 0) throw new Error("Mapping must name this contract and every loaded source exactly once.");
  const declared = wholeDeckDeclaredReports();
  const seen = new Set<string>();
  const coverage = new Map<string, Set<string>>();
  const sources = raw["sources"].map((entry: unknown): MappedSource => {
    closed(entry, ["family", "name", "shape", "cadenceMs", "keep", "declaration", "variants"], "source");
    const actual = loaded.find((source) => source.name === entry["name"]);
    const keep = entry["keep"];
    if (keep !== null && (typeof keep !== "number" || !Number.isSafeInteger(keep) || keep < 1 || keep >= Number.MAX_SAFE_INTEGER)) throw new Error("Malformed declared source kind/retention.");
    if (actual === undefined || actual.keep !== undefined && keep !== actual.keep || seen.has(actual.name) || !isDeepStrictEqual(entry["shape"], actual.shape)) throw new Error("Mapping source identity/shape does not match a unique loaded source.");
    if (inspections !== undefined) {
      const record = inspections.find((inspection) => inspection.name === actual.name);
      if (record === undefined) throw new Error("Mapping lacks public source-kind admission evidence.");
      const reading = parseSourceInspection(record.reading);
      if (reading.clock.getTime() !== deckInstant().getTime()) throw new Error("Source-inspection clock differs from the fixed declared local setup.");
      if (keep === null ? reading.kind !== "polled" : reading.kind !== "feed" || reading.retained !== keep || reading.delivered !== keep + 1) throw new Error("Mapping source kind/retention differs from its actual public recording Reading.");
    }
    seen.add(actual.name);
    const family = WHOLE_DECK_FAMILIES.find((name) => name === entry["family"]);
    if (family === undefined || typeof entry["cadenceMs"] !== "number" || !Number.isSafeInteger(entry["cadenceMs"]) || entry["cadenceMs"] <= 0 || !isRecord(entry["variants"])) throw new Error("Malformed source family/cadence/variants.");
    const variants: Record<string, Report> = {};
    if (!isDeepStrictEqual(Object.keys(entry["variants"]).sort(), Object.keys(declared[family]).sort())) throw new Error("Mapping must preserve the fixed family variants.");
    for (const [name, report] of Object.entries(entry["variants"])) {
      closed(report, ["value", "bindings", "citations"], "report");
      if (!Array.isArray(report["bindings"]) || !Array.isArray(report["citations"]) || report["citations"].length === 0) throw new Error("A report needs checked data bindings and authored fixture citations.");
      const value = decodeValue(report["value"]);
      if (keep === null) reportValue(actual.shape, value, `${actual.name}.${name}`);
      else {
        if (!Array.isArray(value) || value.length === 0 || value.length > keep) throw new Error("Feed reports must supply an explicit bounded event sequence.");
        value.forEach((event: unknown) => { reportValue(actual.shape, event, `${actual.name}.${name}`); });
      }
      const key = `${family}.${name}`;
      const covered = coverage.get(key) ?? new Set<string>();
      coverage.set(key, covered);
      const wanted = declared[family][name];
      const expectedPaths = new Set(leaves(wanted).map((steps) => JSON.stringify(steps)));
      const ownBindings = new Set<string>();
      const bindings = report["bindings"].map((binding: unknown): Binding => {
        closed(binding, ["declared", "delivered", "format"], "binding");
        const left = path(binding["declared"]);
        const right = path(binding["delivered"]);
        if (binding["format"] !== "value" && binding["format"] !== "instant") throw new Error("Unknown report translation.");
        const identity = JSON.stringify(left);
        if (!expectedPaths.has(identity) || ownBindings.has(identity)) throw new Error("Repeated/unknown declared data binding.");
        const expected = at(wanted, left);
        const delivered = at(value, right);
        const equal = binding["format"] === "instant" ? instant(expected) === instant(delivered) : isDeepStrictEqual(expected, delivered);
        if (!equal) throw new Error(`Mapped report differs from declared ${key} ${identity}.`);
        ownBindings.add(identity);
        covered.add(identity);
        return { declared: left, delivered: right, format: binding["format"] };
      });
      variants[name] = { value, bindings, citations: report["citations"].map(citation) };
    }
    return { family, name: actual.name, shape: actual.shape, cadenceMs: entry["cadenceMs"], keep, declaration: citation(entry["declaration"]), variants };
  });
  for (const family of WHOLE_DECK_FAMILIES) {
    for (const [name, value] of Object.entries(declared[family])) {
      if (coverage.get(`${family}.${name}`)?.size !== leaves(value).length) throw new Error(`Mapping omits declared ${family}.${name} data; task lists cannot be replaced by counts.`);
    }
  }
  if (inspections !== undefined && (inspections.length !== loaded.length || new Set(inspections.map((inspection) => inspection.name)).size !== loaded.length)) throw new Error("Every actual exported source needs exactly one retained public inspection.");
  if (sources.some((source) => source.family === "omnifocus" && source.keep !== null)) throw new Error("RT23 requires an actual OmniFocus fetch whose first failure carries the specified message; a feed cannot stand in for it.");
  return { contract: WHOLE_DECK_CONTRACT, sources };
}

/** Verify exact frozen source/test quotations and return detached, admitted mapping bytes. */
export async function readWholeDeckMapping(file: string, project: string, loaded: LoadedDeck): Promise<WholeDeckMappingAdmission> {
  const inside = relative(await realpath(project), await realpath(file));
  const info = await lstat(file);
  if (!isAbsolute(file) || inside !== ".." && !inside.startsWith("../") && !isAbsolute(inside) || !info.isFile() || info.isSymbolicLink()) throw new Error("The mapping must be a regular observer file outside the study project.");
  const bytes = await readFile(file, "utf8");
  const mapping = validateWholeDeckMapping(JSON.parse(bytes), loaded.sources);
  for (const source of mapping.sources) {
    if (!source.declaration.file.startsWith("src/")) throw new Error("A source declaration must cite src/.");
    for (const cite of [source.declaration, ...Object.values(source.variants).flatMap((report) => report.citations)]) {
      let target = project;
      for (const part of cite.file.split("/")) {
        target = join(target, part);
        if ((await lstat(target)).isSymbolicLink()) throw new Error("Mapping citations must not traverse links.");
      }
      const text = await readFile(target, "utf8");
      if (createHash("sha256").update(text).digest("hex") !== cite.sha256 || text.split("\n").slice(cite.firstLine - 1, cite.firstLine - 1 + cite.quote.split("\n").length).join("\n") !== cite.quote) throw new Error("Mapping citation differs from the frozen authored source/test.");
    }
  }
  if (loaded.inspectSource === undefined) throw new Error("Whole-deck mapping admission requires public recording source inspection support.");
  const inspections: MappedSourceInspection[] = [];
  for (const mapped of mapping.sources) {
    const source = loaded.sources.find((entry) => entry.name === mapped.name);
    if (source === undefined) throw new Error("Mapped source disappeared before public inspection.");
    const normal = mapped.variants["Normal"]?.value;
    const event: unknown = mapped.keep === null ? null : Array.isArray(normal) ? normal[0] : undefined;
    const reading = parseSourceInspection(await inScoringZone(() => {
      if (loaded.inspectSource === undefined) throw new Error("Source inspector disappeared during admission.");
      return loaded.inspectSource(source, mapped.keep, event);
    }));
    if (reading.kind === "feed" && mapped.keep !== null && Array.isArray(reading.after)) {
      for (const received of reading.after) {
        if (!isRecord(received) || !isRecord(event)) throw new Error("Malformed admitted feed event.");
        const withoutStamp = (value: Readonly<Record<string, unknown>>) => Object.fromEntries(Object.entries(value).filter(([key]) => key !== "at" && key !== "seq"));
        if (!isDeepStrictEqual(withoutStamp(received), withoutStamp(event))) throw new Error("Source inspection did not retain the actual mapped feed event.");
      }
    }
    inspections.push({ name: source.name, reading });
  }
  validateWholeDeckMapping(JSON.parse(bytes), loaded.sources, inspections);
  return { mapping, bytes, inspections, sha256: createHash("sha256").update(bytes).digest("hex") };
}

