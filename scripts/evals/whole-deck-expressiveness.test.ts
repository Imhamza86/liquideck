/** Admission controls use synthetic source bytes; no fetch, run or study is executed. */
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";

import { afterEach, describe, expect, it, vi } from "vitest";

import { parseSourceInspection } from "../fixtures/source-inspection.ts";
import { loadDeck } from "../fixtures/load-deck.ts";
import { composedId, entries, expressivenessFixture, object, witness } from "./whole-deck-expressiveness-fixture.ts";
import { parseMappedSourceInspection, readWholeDeckMapping, validateWholeDeckMapping } from "./whole-deck-mapping.ts";
import { observeWholeDeckQuestions, WHOLE_DECK_PARTS } from "./whole-deck-observer.ts";
import { parseTranslationPlan, translateReport } from "./whole-deck-translation.ts";
import { decodeValue, encodeValue } from "./wire.ts";
import { deckInstant, inScoringZone } from "./truth.ts";

/** Only the live framework read is replaced; source files and world bodies remain inert. */
vi.mock("node:fs", async (original) => {
  const actual = await original<typeof import("node:fs")>();
  return { ...actual, readFileSync: vi.fn(actual.readFileSync) };
});
afterEach(() => { vi.mocked(readFileSync).mockReset(); });

/** Isolated plans have specified outputs independent of fixture runtime pictures. */
const CLOCK = { start: new Date(0), report: new Date(0) };
const CITE = witness("src/compose.ts", 'const report = `${raw.id}@${start.toISOString()}`;');

/** A single changed mapping is persisted outside the consumer for byte-level admission. */
async function admit(fixture: Awaited<ReturnType<typeof expressivenessFixture>>, raw = fixture.raw) {
  await writeFile(fixture.mappingFile, JSON.stringify(raw));
  const loaded = await loadDeck(fixture.project, join(fixture.dir, "expressiveness.mjs"));
  return { loaded, admitted: await readWholeDeckMapping(fixture.mappingFile, fixture.project, loaded) };
}

describe("framework default cadence admission", () => {
  it("admits an omitted cadence with an exact framework constant witness", async () => {
    const fixture = await expressivenessFixture("default");
    const { admitted } = await admit(fixture);
    expect(admitted.mapping.sources.find((entry) => entry.family === "settings")?.cadenceMs).toBe(30_000);
  });
  it.each(["truncated-quote", "commented-copy", "dead-code-copy", "parse-diagnostic"])("rejects a whole-file omission forgery: %s", async (negative) => {
    const fixture = await expressivenessFixture("default");
    const { loaded } = await admit(fixture);
    const raw = structuredClone(fixture.raw);
    const settings = entries(raw).find((entry) => entry["family"] === "settings");
    if (settings === undefined) throw new Error("Synthetic source missing.");
    const cite = object(settings["declaration"]);
    const old = String(cite["quote"]);
    const file = join(fixture.project, "src/sources.ts");
    let text = await readFile(file, "utf8");
    if (negative === "truncated-quote") {
      const prefix = `export const settings = defineSource({\n  name: "fixture-settings", shape: ${JSON.stringify(settings["shape"])},\n  fetch: () => { throw new Error("SYNTHETIC FETCH MUST NEVER RUN"); },`;
      text = text.replace(old, `${prefix}\n  cadenceMs: 60_000,\n});`);
      cite["quote"] = prefix;
    } else if (negative === "commented-copy" || negative === "dead-code-copy") {
      text = text.replace(old, old.replace("fetch:", "cadenceMs: 60_000, fetch:"));
      const prefix = `${text}${negative === "commented-copy" ? "/*" : "if (false) {"}\n`;
      const quote = negative === "commented-copy" ? old : old.replace("export const settings", "const unused");
      cite["firstLine"] = prefix.split("\n").length;
      cite["quote"] = quote;
      text = `${prefix}${quote}\n${negative === "commented-copy" ? "*/" : "}"}\n`;
    } else text += "const malformed = ;\n";
    const hash = createHash("sha256").update(text).digest("hex");
    for (const entry of entries(raw)) {
      object(entry["declaration"])["sha256"] = hash;
      if (entry["cadence"] !== null && object(entry["cadence"])["file"] === "src/sources.ts") object(entry["cadence"])["sha256"] = hash;
    }
    await writeFile(file, text);
    await writeFile(fixture.mappingFile, JSON.stringify(raw));
    // Already loaded handles isolate admission parsing from the bundler's own syntax checks.
    await expect(readWholeDeckMapping(fixture.mappingFile, fixture.project, loaded)).rejects.toThrow(negative === "parse-diagnostic" ? /parse diagnostics/i : negative === "truncated-quote" ? /explicit authored cadence/i : /unique.*direct.*source|direct.*source.*cited line/i);
  });
  it("retains whole-file omission evidence and the exact framework witness", async () => {
    const fixture = await expressivenessFixture("default");
    const { admitted } = await admit(fixture);
    const settings = entries(fixture.raw).find((entry) => entry["family"] === "settings");
    if (settings === undefined) throw new Error("Synthetic source missing.");
    expect(admitted.inspections.find((entry) => entry.name === "fixture-settings")?.defaultCadence).toEqual({ framework: settings["cadence"], sourceText: await readFile(join(fixture.project, "src/sources.ts"), "utf8") });
  });
  it("revalidates a retained admission after the live source-client.ts bytes change", async () => {
    const fixture = await expressivenessFixture("default");
    const { loaded, admitted } = await admit(fixture);
    const packet = object(decodeValue(JSON.parse(JSON.stringify(encodeValue({ bytes: admitted.bytes, inspections: admitted.inspections })))));
    const bytes = packet["bytes"]; const rawInspections = packet["inspections"];
    if (typeof bytes !== "string" || !Array.isArray(rawInspections)) throw new Error("Retained synthetic packet missing.");
    const inspections = rawInspections.map((entry: unknown) => parseMappedSourceInspection(entry));
    const expected = validateWholeDeckMapping(JSON.parse(bytes), loaded.sources, inspections);
    vi.mocked(readFileSync).mockClear();
    vi.mocked(readFileSync).mockReturnValue("changed source-client.ts bytes after admission");
    expect(validateWholeDeckMapping(JSON.parse(bytes), loaded.sources, inspections)).toEqual(expected);
    expect(readFileSync).not.toHaveBeenCalled();
  });
  it.each(["missing-proof", "changed-source-proof", "changed-framework-witness"])("rejects a retained provenance mutation: %s", async (negative) => {
    const fixture = await expressivenessFixture("default");
    const { loaded, admitted } = await admit(fixture);
    const inspections = structuredClone(admitted.inspections);
    const changed = object(inspections.find((entry) => entry.name === "fixture-settings"));
    if (negative === "missing-proof") delete changed["defaultCadence"];
    else if (negative === "changed-source-proof") object(changed["defaultCadence"])["sourceText"] = "changed retained source bytes";
    else object(object(changed["defaultCadence"])["framework"])["sha256"] = "0".repeat(64);
    expect(() => validateWholeDeckMapping(JSON.parse(admitted.bytes), loaded.sources, inspections)).toThrow(negative === "missing-proof" ? /requires retained scoring-time provenance/ : negative === "changed-source-proof" ? /citation differs/ : /differs from its retained witness/);
  });
  it.each(["explicit-override", "explicit-default", "hidden-spread", "wrong-value", "forged-quote", "wrong-hash", "wrong-line"])("rejects %s", async (negative) => {
    const fixture = await expressivenessFixture("default");
    await admit(fixture);
    const raw = structuredClone(fixture.raw);
    const settings = entries(raw).find((entry) => entry["family"] === "settings");
    if (settings === undefined) throw new Error("Synthetic source missing.");
    if (negative === "wrong-value") settings["cadenceMs"] = 99_000;
    if (negative === "forged-quote") object(settings["cadence"])["quote"] = "export const DEFAULT_CADENCE_MS = 99_000;";
    if (negative === "wrong-hash") object(settings["cadence"])["sha256"] = "0".repeat(64);
    if (negative === "wrong-line") object(settings["cadence"])["firstLine"] = 1;
    if (negative === "explicit-override" || negative === "explicit-default" || negative === "hidden-spread") {
      const file = join(fixture.project, "src/sources.ts");
      const quote = String(object(settings["declaration"])["quote"]);
      const property = negative === "explicit-default" ? "cadenceMs: 30_000, " : negative === "hidden-spread" ? "...{ cadenceMs: 60_000 }, " : "cadenceMs: 60_000, ";
      const changedQuote = quote.replace("fetch:", `${property}fetch:`);
      const text = (await readFile(file, "utf8")).replace(quote, changedQuote);
      await writeFile(file, text);
      const hash = createHash("sha256").update(text).digest("hex");
      for (const entry of entries(raw)) {
        object(entry["declaration"])["sha256"] = hash;
        if (entry === settings) object(entry["declaration"])["quote"] = changedQuote;
        if (entry["cadence"] !== null && object(entry["cadence"])["file"] === "src/sources.ts") object(entry["cadence"])["sha256"] = hash;
      }
    }
    await expect(admit(fixture, raw)).rejects.toThrow(/cadence|citation|default|specification/i);
  });
});

describe("closed string composition admission", () => {
  it("joins only witnessed text, read fields and converted instants", async () => {
    const value = composedId(CITE);
    const plan = parseTranslationPlan({ value, omitted: [], counts: [] }, "calendar");
    expect(translateReport(plan, { id: "synthetic", start: new Date(0) }, CLOCK).value).toBe("synthetic@1970-01-01T00:00:00.000Z");
    const fixture = await expressivenessFixture("composition");
    const { admitted } = await admit(fixture);
    expect(admitted.mapping.sources.find((entry) => entry.family === "calendar")).toBeDefined();
  });
  it.each([new Date(0), {}, [], undefined])("refuses an unconverted or nonscalar field at translation %#", (id) => {
    const value = composedId(CITE);
    const plan = parseTranslationPlan({ value, omitted: [], counts: [] }, "calendar");
    expect(() => translateReport(plan, { id, start: new Date(0) }, CLOCK)).toThrow(/scalar|converted/);
  });
  it.each(["unread-field", "unconverted-instant", "expression", "forged-text", "forged-scalar-literal", "text-only-compose", "unused-binding"])("rejects %s before translation", (negative) => {
    let value = composedId(CITE);
    // Establish the positive control before planting one unsupported meaning.
    expect(() => parseTranslationPlan({ value, omitted: [], counts: [] }, "calendar")).not.toThrow();
    if (negative === "unread-field") value["parts"] = [{ field: "missing" }];
    if (negative === "unconverted-instant") object(value["bindings"])["start"] = { op: "read", path: ["start"] };
    if (negative === "expression") object(value["bindings"])["id"] = { op: "eval", code: "raw.id" };
    if (negative === "forged-text") value["parts"] = [{ text: "forged", citation: CITE }];
    if (negative === "forged-scalar-literal") value = { op: "literal", value: "synthetic@1970-01-01T00:00:00.000Z", citation: CITE };
    if (negative === "text-only-compose") value = { op: "compose", bindings: {}, parts: [{ text: "@", citation: CITE }] };
    if (negative === "unused-binding") object(value["bindings"])["unused"] = { op: "read", path: ["other"] };
    const reason = negative === "unread-field" || negative === "unconverted-instant" ? /unread field or unconverted instant/ : negative === "expression" ? /bindings must read fields or convert instants/ : negative === "forged-text" ? /text lacks an authored segment witness/ : negative === "forged-scalar-literal" ? /Scalar witness differs/ : negative === "text-only-compose" ? /needs a dynamic.*whole literal/ : /unused.*binding/;
    expect(() => parseTranslationPlan({ value, omitted: [], counts: [] }, "calendar")).toThrow(reason);
  });
});

describe("public source inspection preserves existing evidence", () => {
  it("retains exactly the polled unanswered fetch and the feed's ordered saturation payload", async () => {
    const fixture = await expressivenessFixture("combined");
    const loaded = await loadDeck(fixture.project, join(fixture.dir, "inspection.mjs"));
    const settings = loaded.sources.find((source) => source.name === "fixture-settings");
    const feed = loaded.sources.find((source) => source.name === "signal");
    const mapped = entries(fixture.raw).find((entry) => entry["name"] === "signal");
    if (settings === undefined || feed === undefined || mapped === undefined || loaded.inspectSource === undefined) throw new Error("Synthetic inspection missing.");
    const sequence = decodeValue(object(object(mapped["variants"])["Normal"])["value"]);
    if (!Array.isArray(sequence)) throw new Error("Synthetic feed event missing.");
    const event = object(sequence[0]);
    const common = { purpose: "whole-deck-source-admission", at: "2026-11-02T10:40", clock: deckInstant() };
    await inScoringZone(async () => {
      expect(await loaded.inspectSource?.(settings, null, null)).toEqual({ ...common, kind: "polled", retained: null, delivered: 0, before: undefined, after: undefined });
      expect(await loaded.inspectSource?.(feed, 2, event)).toEqual({ ...common, kind: "feed", retained: 2, delivered: 3, before: [], after: [{ ...event, at: deckInstant(), seq: 2 }, { ...event, at: deckInstant(), seq: 3 }] });
    });
  });
  it.each([{ value: [], shape: "array" }, { value: 7, shape: "number" }, { value: "ready", shape: "string" }, { value: null, shape: "null" }])("names a kept source with unsupported $shape initial data", async ({ value, shape }) => {
    const fixture = await expressivenessFixture("kept");
    await writeFile(join(fixture.project, "node_modules/@liquideck/testing/dist/index.js"), `/** Controlled public read: no fetch, action or connection runs. */\nexport async function startDeck() { return { read: async () => ({ value: ${JSON.stringify(value)} }) }; }\n`);
    const loaded = await loadDeck(fixture.project, join(fixture.dir, "unsupported-kept.mjs"));
    const source = loaded.sources.find((entry) => entry.name === "memory");
    if (source === undefined || loaded.inspectSource === undefined) throw new Error("Synthetic kept source missing.");
    await expect(loaded.inspectSource(source, null, null)).rejects.toThrow(`Source "memory" has unsupported initial shape (${shape})`);
  });
  it.each([null, 1, 3])("rejects a feed mapped with wrong retention %s at the kind/retention check", async (keep) => {
    const fixture = await expressivenessFixture("combined");
    await admit(fixture);
    const raw = structuredClone(fixture.raw);
    const feed = entries(raw).find((entry) => entry["name"] === "signal");
    if (feed === undefined) throw new Error("Synthetic feed missing.");
    // The real feed keeps two events. Each mutation preserves valid report
    // shape/translation so rejection must come from its public kind/retention.
    feed["keep"] = keep;
    if (keep === null) {
      const polled = entries(raw).find((entry) => entry["family"] === "omnifocus");
      if (polled === undefined) throw new Error("Synthetic polling witness missing.");
      feed["cadenceMs"] = polled["cadenceMs"]; feed["cadence"] = polled["cadence"];
      feed["plan"] = { value: { op: "read", path: [] }, omitted: [], counts: [] };
      for (const report of Object.values(object(feed["variants"])).map(object)) {
        if (!Array.isArray(report["value"])) throw new Error("Synthetic feed sequence missing.");
        report["value"] = report["value"][0];
      }
    }
    await expect(admit(fixture, raw)).rejects.toThrow(/kind\/retention differs/);
  });
  it("admits only stable kept initial evidence without deliveries or retention", () => {
    const valid = { purpose: "whole-deck-source-admission", at: "2026-11-02T10:40", clock: deckInstant(), kind: "kept", retained: null, delivered: 0, before: { count: 0 }, after: { count: 0 } };
    expect(parseSourceInspection(valid)).toEqual(valid);
    for (const mutation of [{ before: undefined }, { after: { count: 1 } }, { delivered: 1 }, { retained: 1 }, { extra: true }]) {
      expect(() => parseSourceInspection({ ...valid, ...mutation })).toThrow("extra" in mutation ? /malformed public source-inspection evidence/i : "before" in mutation ? /unsupported initial shape/i : /stable initial data, without deliveries/);
    }
  });
});

describe("deck-owned kept source admission", () => {
  it("starts at the declaration once and keeps only the deck's press writes across refreshes", async () => {
    const fixture = await expressivenessFixture("kept");
    await inScoringZone(async () => {
      const { admitted, loaded } = await admit(fixture);
      expect(admitted.inspections.find((entry) => entry.name === "memory")?.reading).toMatchObject({ kind: "kept", before: { count: 0, label: "ready" }, after: { count: 0, label: "ready" }, delivered: 0 });
      const [question] = await observeWholeDeckQuestions(loaded, admitted, ["RT03"]);
      if (question === undefined) throw new Error("Synthetic question missing.");
      expect(question.traces.filter(({ event }) => "source" in event && event.source === "memory")).toEqual([]);
      expect(question.traces.at(-1)?.snapshot.keys[0]?.texts).toEqual(["1"]);
      const live = await loaded.startDeck(loaded.deck, { at: "2026-11-02T10:40" });
      expect(live.key(0, 0).texts).toEqual(["0"]);
      await live.key(0, 0).tap();
      await live.replug();
      await live.advance?.(90_000);
      expect(live.key(0, 0).texts).toEqual(["1"]);
      expect(live.fired).toHaveLength(1);
    });
  });
  it.each(["app-purpose", "app-variant", "failure", "different-initial", "unwritten-reading", "polling-cadence", "wrong-kind"])("rejects %s", async (negative) => {
    const fixture = await expressivenessFixture("kept");
    const { loaded, admitted } = await admit(fixture);
    const raw = structuredClone(fixture.raw);
    const kept = entries(raw).find((entry) => entry["name"] === "memory");
    if (kept === undefined) throw new Error("Synthetic kept source missing.");
    if (negative === "app-purpose") kept["purpose"] = "app";
    if (negative === "app-variant") object(kept["variants"])["Recovers"] = object(kept["variants"])["Normal"];
    if (negative === "failure") object(kept["variants"])["Failure"] = { message: "cannot save" };
    if (negative === "different-initial") object(object(kept["variants"])["Normal"])["value"] = { count: 1, label: "ready" };
    if (negative === "unwritten-reading") object(kept["variants"])["After press"] = { value: { count: 9, label: "forged" }, citations: [kept["declaration"]] };
    if (negative === "polling-cadence") { kept["cadenceMs"] = 30_000; kept["cadence"] = kept["declaration"]; }
    if (negative === "wrong-kind") {
      delete kept["kind"]; kept["purpose"] = "focus";
      const polled = entries(raw).find((entry) => entry["purpose"] === "app");
      if (polled === undefined) throw new Error("Synthetic polling witness missing.");
      kept["cadenceMs"] = polled["cadenceMs"]; kept["cadence"] = polled["cadence"];
    }
    const reason = negative === "app-purpose" || negative === "polling-cadence" ? /Kept sources cannot have app purposes, retention or polling cadence/ : negative === "different-initial" ? /Mapped report differs from its authored translation plan/ : negative === "wrong-kind" ? /Mapping source kind\/retention differs/ : /Mapping must preserve the fixed family variants/;
    expect(() => validateWholeDeckMapping(raw, loaded.sources, admitted.inspections)).toThrow(reason);
  });
  it("rejects a polled source disguised as kept and tampered public initial data", async () => {
    const fixture = await expressivenessFixture("kept");
    const { loaded, admitted } = await admit(fixture);
    for (const reading of [
      { kind: "polled", before: undefined, after: undefined },
      { kind: "kept", before: { count: 7, label: "ready" }, after: { count: 7, label: "ready" } },
      { kind: "kept", before: { count: 0, label: "ready" }, after: { count: 2, label: "ready" } },
    ]) {
      const inspections = admitted.inspections.map((entry) => entry.name === "memory" ? { ...entry, reading: { ...entry.reading, ...reading } } : entry);
      // Raw protocol input is deliberately malformed; the admission boundary must validate it.
      expect(() => validateWholeDeckMapping(fixture.raw, loaded.sources, inspections as typeof admitted.inspections)).toThrow(reading.kind === "kept" && JSON.stringify(reading.before) !== JSON.stringify(reading.after) ? /stable initial data, without deliveries/ : /Kept source kind\/initial data differs/);
    }
  });
  it("composes every source kind without fanout into kept state or wider observation coverage", async () => {
    const fixture = await expressivenessFixture("combined");
    const { loaded, admitted } = await admit(fixture);
    expect(admitted.inspections.map(({ reading }) => reading.kind)).toEqual(expect.arrayContaining(["polled", "feed", "kept"]));
    const questions = await inScoringZone(() => observeWholeDeckQuestions(loaded, admitted, ["RT08", "RT14"]));
    const limited = questions.find((question) => question.id === "RT14");
    expect(limited?.parts.find((part) => part.kind === "fires")).toMatchObject({ status: "unobserved", worldLimited: true });
    expect(questions.find((question) => question.id === "RT08")?.traces.some(({ event }) => event.op === "fail")).toBe(true);
    expect(questions.flatMap((question) => question.traces).filter(({ event }) => "source" in event && event.source === "memory")).toEqual([]);
  });
});

/** Corpus partitions are stable; legitimate changes to teaching and reader material need no observer-test edit. */
it("pins the original 70, RT23 four and cross 27 partitions", () => {
  expect(WHOLE_DECK_PARTS.filter((part) => part.question !== "RT23")).toHaveLength(70);
  expect(WHOLE_DECK_PARTS.filter((part) => part.question === "RT23")).toHaveLength(4);
  expect(WHOLE_DECK_PARTS.filter((part) => part.cross)).toHaveLength(27);
});
