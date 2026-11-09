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
import { closedData as closed, dataLeaves as leaves, mappingCitation as citation, citedScalars, parseTranslationPlan, planCitations, translateReport } from "./whole-deck-translation.ts";
import type { MappingCitation, TranslationClock, TranslationPlan } from "./whole-deck-translation.ts";

/** One actual source report in the author's representation. */
interface Report {
  readonly value: unknown;
  readonly citations: readonly MappingCitation[];
}
/** A source may share an app family with another source; every loaded source is accounted for once. */
export interface MappedSource {
  readonly family: WholeDeckFamily | "record";
  /** App reports receive variants/failures; owned records receive one neutral initialization. */
  readonly purpose: "app" | "focus" | "awake" | "sun" | "lightsTimer";
  /** One reviewed finite plan is the sole authority for every report variant. */
  readonly plan: TranslationPlan;
  readonly name: string;
  readonly shape: Shape;
  /** Manually checked against the frozen source declaration; the public source face hides cadence. */
  readonly cadenceMs: number | null;
  /** Exact numeric syntax supporting the polling interval; null for a feed. */
  readonly cadence: MappingCitation | null;
  /** Null for polling, otherwise the exact public feed retention bound. */
  readonly keep: number | null;
  readonly declaration: MappingCitation;
  readonly variants: Readonly<Record<string, Report>>;
}
/** Admitted immutable meaning of the post-subject mapping. */
export interface WholeDeckMapping {
  readonly contract: typeof WHOLE_DECK_CONTRACT;
  readonly sources: readonly MappedSource[];
  /** Semantic question roles refer to exact authored page identities. */
  readonly pages: { readonly Work: string; readonly Home: string };
  readonly layout: MappingCitation;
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
/** Neutral world records are distinct from app families and never receive app variant/failure fanout. */
const RECORDS = {
  focus: { shape: { "endsAt?": "date", "pausedLeftMs?": "integer" }, value: {} },
  awake: { shape: { on: "boolean", "endsAt?": "date" }, value: { on: false } },
  sun: { shape: { on: "boolean", "tickedAt?": "date" }, value: { on: false } },
  lightsTimer: { shape: { "offAt?": "date" }, value: {} },
} as const;

/** Corpus readers take page roles from the same pinned mapping bytes as the observer. */
export function wholeDeckPageRoles(raw: unknown): { readonly Work: string; readonly Home: string } {
  if (!isRecord(raw)) throw new Error("Missing mapping page roles.");
  closed(raw["pages"], ["Work", "Home"], "page roles");
  const pages = raw["pages"];
  if (typeof pages["Work"] !== "string" || typeof pages["Home"] !== "string" || pages["Work"] === "" || pages["Home"] === "" || pages["Work"] === pages["Home"]) throw new Error("Page roles need distinct authored identities.");
  return { Work: pages["Work"], Home: pages["Home"] };
}

/** The same fixed admission clock checks every literal variant before a question uses its own context. */
export function mappedWholeDeckReport(source: MappedSource, variant: string, clock: TranslationClock): unknown {
  const input = source.purpose === "app" && source.family !== "record" ? wholeDeckDeclaredReports()[source.family][variant] : source.purpose !== "app" ? RECORDS[source.purpose].value : undefined;
  if (input === undefined) throw new Error("Missing declared source variant.");
  return translateReport(source.plan, input, clock).value;
}

/**
 * Admission proves exact output equality to an inert plan and complete raw
 * input accounting. The operator separately reviews the plan/source relation;
 * a hash of a quote alone cannot establish arbitrary transform semantics.
 */
export function validateWholeDeckMapping(raw: unknown, loaded: readonly RuntimeSource[], inspections?: readonly MappedSourceInspection[]): WholeDeckMapping {
  closed(raw, ["contract", "pages", "layout", "sources"], "whole-deck");
  const pageRoles = wholeDeckPageRoles(raw);
  const pages = { Work: pageRoles.Work, Home: pageRoles.Home };
  const layout = citation(raw["layout"]);
  if (!layout.file.startsWith("src/") || ![pages.Work, pages.Home].every((name) => citedScalars(layout).includes(name))) throw new Error("Page identities lack authored literal provenance.");
  if (raw["contract"] !== WHOLE_DECK_CONTRACT || !Array.isArray(raw["sources"]) || raw["sources"].length !== loaded.length || loaded.length === 0) throw new Error("Mapping must name this contract and every loaded source exactly once.");
  const declared = wholeDeckDeclaredReports();
  const seen = new Set<string>();
  const coverage = new Map<string, Set<string>>();
  const taskDelivery = new Map<string, Set<string>>();
  const sources = raw["sources"].map((entry: unknown): MappedSource => {
    closed(entry, ["family", "purpose", "plan", "name", "shape", "cadenceMs", "cadence", "keep", "declaration", "variants"], "source");
    const actual = loaded.find((source) => source.name === entry["name"]);
    const keep = entry["keep"];
    if (keep !== null && (typeof keep !== "number" || !Number.isSafeInteger(keep) || keep < 1 || keep >= Number.MAX_SAFE_INTEGER)) throw new Error("Malformed declared source kind/retention.");
    if (actual === undefined || actual.keep !== undefined && keep !== actual.keep || seen.has(actual.name) || !isDeepStrictEqual(entry["shape"], actual.shape)) throw new Error("Mapping source identity/shape does not match a unique loaded source.");
    const declaration = citation(entry["declaration"]);
    if (!declaration.file.startsWith("src/")) throw new Error("A source declaration must cite src/.");
    let cadence: MappingCitation | null = null;
    if (keep === null) {
      cadence = citation(entry["cadence"]);
      if (!cadence.file.startsWith("src/") || typeof entry["cadenceMs"] !== "number" || !Number.isSafeInteger(entry["cadenceMs"]) || entry["cadenceMs"] <= 0 || !citedScalars(cadence).includes(entry["cadenceMs"])) throw new Error("Source cadence differs from cited authored numeric syntax.");
    } else if (entry["cadenceMs"] !== null || entry["cadence"] !== null) throw new Error("Feeds do not have a polling cadence.");
    if (inspections !== undefined) {
      const record = inspections.find((inspection) => inspection.name === actual.name);
      if (record === undefined) throw new Error("Mapping lacks public source-kind admission evidence.");
      const reading = parseSourceInspection(record.reading);
      if (reading.clock.getTime() !== deckInstant().getTime()) throw new Error("Source-inspection clock differs from the fixed declared local setup.");
      if (keep === null ? reading.kind !== "polled" : reading.kind !== "feed" || reading.retained !== keep || reading.delivered !== keep + 1) throw new Error("Mapping source kind/retention differs from its actual public recording Reading.");
    }
    seen.add(actual.name);
    const purpose = entry["purpose"];
    if (purpose !== "app" && purpose !== "focus" && purpose !== "awake" && purpose !== "sun" && purpose !== "lightsTimer") throw new Error("Unknown source purpose.");
    const app = WHOLE_DECK_FAMILIES.find((name) => name === entry["family"]);
    const family = purpose === "app" ? app : entry["family"] === "record" ? "record" : undefined;
    if (family === undefined || !isRecord(entry["variants"])) throw new Error("Malformed source family/purpose/variants.");
    if (purpose !== "app" && (keep !== null || !isDeepStrictEqual(actual.shape, RECORDS[purpose].shape))) throw new Error("A deck-owned record must match its reviewed neutral record shape.");
    const plan = parseTranslationPlan(entry["plan"], family);
    const inputs = family !== "record" ? declared[family] : purpose !== "app" ? { Normal: RECORDS[purpose].value } : {};
    if (!isDeepStrictEqual(Object.keys(entry["variants"]).sort(), Object.keys(inputs).sort())) throw new Error("Mapping must preserve the fixed family variants.");
    const variants: Record<string, Report> = {};
    for (const [name, report] of Object.entries(entry["variants"])) {
      closed(report, ["value", "citations"], "report");
      if (!Array.isArray(report["citations"]) || report["citations"].length === 0) throw new Error("A report needs authored fixture citations.");
      const value = decodeValue(report["value"]);
      if (keep === null) reportValue(actual.shape, value, `${actual.name}.${name}`);
      else {
        if (!Array.isArray(value) || value.length === 0 || value.length > keep) throw new Error("Feed reports must supply an explicit bounded event sequence.");
        value.forEach((event: unknown) => { reportValue(actual.shape, event, `${actual.name}.${name}`); });
      }
      const input = inputs[name];
      const translated = translateReport(plan, input, { start: deckInstant(), report: deckInstant() });
      if (!isDeepStrictEqual(value, translated.value)) throw new Error(`Mapped report differs from its authored translation plan: ${family}.${name}.`);
      if (purpose === "app" && translated.consumed.size === 0) throw new Error("An app handle cannot disguise an unbound deck-owned record.");
      if (purpose !== "app" && !isDeepStrictEqual(value, RECORDS[purpose].value)) throw new Error("Owned records must begin with the cited neutral initial report.");
      const key = `${family}.${name}`;
      const covered = coverage.get(key) ?? new Set<string>();
      coverage.set(key, covered);
      for (const path of translated.consumed) covered.add(path);
      if (family === "omnifocus") {
        const delivered = taskDelivery.get(name) ?? new Set<string>();
        for (const path of translated.delivered) delivered.add(path);
        for (const path of translated.membership) delivered.add(path);
        taskDelivery.set(name, delivered);
      }
      variants[name] = { value, citations: report["citations"].map(citation) };
    }
    return { family, purpose, plan, name: actual.name, shape: actual.shape, cadenceMs: keep === null ? Number(entry["cadenceMs"]) : null, cadence, keep, declaration, variants };
  });
  for (const family of WHOLE_DECK_FAMILIES) {
    for (const [name, value] of Object.entries(declared[family])) {
      const covered = coverage.get(`${family}.${name}`);
      if (family === "omnifocus" && leaves(value).some((path) => path[0] === "tasks" && typeof path[1] === "number" && !taskDelivery.get(name)?.has(JSON.stringify(path)))) throw new Error("Complete task delivery provenance is required; predicates and other groups' exclusions cannot replace task payloads.");
      if (covered === undefined || leaves(value).some((path) => !covered.has(JSON.stringify(path)))) throw new Error(`Mapping omits declared ${family}.${name} data; task lists cannot be replaced by counts.`);
    }
  }
  if (inspections !== undefined && (inspections.length !== loaded.length || new Set(inspections.map((inspection) => inspection.name)).size !== loaded.length)) throw new Error("Every actual exported source needs exactly one retained public inspection.");
  if (sources.some((source) => source.family === "omnifocus" && source.keep !== null)) throw new Error("RT23 requires an actual OmniFocus fetch whose first failure carries the specified message; a feed cannot stand in for it.");
  return { contract: WHOLE_DECK_CONTRACT, pages: { Work: pages.Work, Home: pages.Home }, layout, sources };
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
    for (const cite of [mapping.layout, source.declaration, ...(source.cadence === null ? [] : [source.cadence]), ...planCitations(source.plan), ...Object.values(source.variants).flatMap((report) => report.citations)]) {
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

