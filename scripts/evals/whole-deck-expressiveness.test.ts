/** Admission controls use synthetic source bytes; no fetch, run or study is executed. */
import { createHash } from "node:crypto";
import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

import { parseSourceInspection } from "../fixtures/source-inspection.ts";
import { loadDeck } from "../fixtures/load-deck.ts";
import { composedId, entries, expressivenessFixture, object, witness } from "./whole-deck-expressiveness-fixture.ts";
import { readWholeDeckMapping, validateWholeDeckMapping } from "./whole-deck-mapping.ts";
import { observeWholeDeckQuestions, WHOLE_DECK_PARTS } from "./whole-deck-observer.ts";
import { parseTranslationPlan, translateReport } from "./whole-deck-translation.ts";
import { decodeValue } from "./wire.ts";
import { deckInstant, inScoringZone } from "./truth.ts";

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
  it.each(["unread-field", "unconverted-instant", "expression", "forged-text", "forged-whole-literal"])("rejects %s before translation", (negative) => {
    let value = composedId(CITE);
    // Establish the positive control before planting one unsupported meaning.
    expect(() => parseTranslationPlan({ value, omitted: [], counts: [] }, "calendar")).not.toThrow();
    if (negative === "unread-field") value["parts"] = [{ field: "missing" }];
    if (negative === "unconverted-instant") object(value["bindings"])["start"] = { op: "read", path: ["start"] };
    if (negative === "expression") object(value["bindings"])["id"] = { op: "eval", code: "raw.id" };
    if (negative === "forged-text") value["parts"] = [{ text: "forged", citation: CITE }];
    if (negative === "forged-whole-literal") value = { op: "literal", value: "synthetic@1970-01-01T00:00:00.000Z", citation: CITE };
    expect(() => parseTranslationPlan({ value, omitted: [], counts: [] }, "calendar")).toThrow();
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
  it("admits only stable kept initial evidence without deliveries or retention", () => {
    const valid = { purpose: "whole-deck-source-admission", at: "2026-11-02T10:40", clock: deckInstant(), kind: "kept", retained: null, delivered: 0, before: { count: 0 }, after: { count: 0 } };
    expect(parseSourceInspection(valid)).toEqual(valid);
    for (const mutation of [{ before: undefined }, { after: { count: 1 } }, { delivered: 1 }, { retained: 1 }, { extra: true }]) {
      expect(() => parseSourceInspection({ ...valid, ...mutation })).toThrow();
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
    const { loaded } = await admit(fixture);
    const raw = structuredClone(fixture.raw);
    const kept = entries(raw).find((entry) => entry["name"] === "memory");
    if (kept === undefined) throw new Error("Synthetic kept source missing.");
    if (negative === "app-purpose") kept["purpose"] = "app";
    if (negative === "app-variant") object(kept["variants"])["Recovers"] = object(kept["variants"])["Normal"];
    if (negative === "failure") object(kept["variants"])["Failure"] = { message: "cannot save" };
    if (negative === "different-initial") object(object(kept["variants"])["Normal"])["value"] = { count: 1, label: "ready" };
    if (negative === "unwritten-reading") object(kept["variants"])["After press"] = { value: { count: 9, label: "forged" }, citations: [kept["declaration"]] };
    if (negative === "polling-cadence") { kept["cadenceMs"] = 30_000; kept["cadence"] = kept["declaration"]; }
    if (negative === "wrong-kind") { delete kept["kind"]; kept["purpose"] = "focus"; }
    expect(() => validateWholeDeckMapping(raw, loaded.sources)).toThrow();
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
      expect(() => validateWholeDeckMapping(fixture.raw, loaded.sources, inspections as typeof admitted.inspections)).toThrow();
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

/** Immutable inputs and process code are pinned independently of the vocabulary under test. */
it("pins subject instructions, reader input/role/argv, questions and the 70/4/27 partitions", async () => {
  const pins: Readonly<Record<string, string>> = {
    // These input identities are independent of observer expressiveness.
    "scripts/evals/whole-deck.ts": "8b4a10aa7238e0a556c19093dd19816b3511d06b56ed24bc3eda0a837f6d1776",
    "deck-kit/agents/designer.md": "3d9830e1b2953833c9b7fd95adec792b0021ef46d83c02325126b30e3a1bc36b",
    "deck-kit/agents/curator.md": "d970d079b5eb2311161dea231db04234d2c501d497c006ee145d7ff218e47848",
    "deck-kit/agents/reader.md": "f366e97198e22ff5e0ca0a3ae935a049cf5004cf271ee946e17b714034043b48",
    "deck-kit/skills/the-model/SKILL.md": "26317b9bd32090c8bebe636d8763e7923316594d02ffcd6db88f106e90d44d9a",
    "deck-kit/skills/build-a-key/SKILL.md": "bdb497edb14c29119eea9f59653ba4c017e8d1230d952c544bafb3c7739f0e89",
    "deck-kit/skills/draw-a-key/SKILL.md": "ca9342e23bf153e3056dc6ac9b507106ab823144f7e042a28a892668e90f6f34",
    "deck-kit/skills/start-a-project/SKILL.md": "c521ec14633d59d378634113324563f231a7a774e10ea87ba188c7fbcaffdbd5",
    "deck-kit/skills/before-any-code/SKILL.md": "b6b447c1bc442a0a5b4e771846d2ae9b45e7b104f05f040462ad1186eb7e370c",
    "deck-kit/skills/tell-the-user/SKILL.md": "6b4204d28b5071f8efed8fafcc92fdb9ae48327b45db42e510152b472017119f",
    "deck-kit/skills/research-before-proposing/SKILL.md": "64e6338d6e17ef61603cd2b9caa08129ec6b97a133c68beff1ecab810edd6316",
    "deck-kit/skills/arc/SKILL.md": "c42237073f71ceefc7dcc20f0d75a5df7a73ed3d0c0e6d7a9c3d26037634fabc",
    "deck-kit/README.md": "d21c598b3b8209ef7fae056a3c030602f5c08701277451d6adef1f0a3f940173",
    "deck-kit/.claude-plugin/plugin.json": "9f3ea87ea8fb1bfeafede45376b5c7c4a9d73263841c6888853c774ecf0326eb",
    "scenarios/whole-deck/scenario.json": "01da77bf47b9d9b760d2f68c5717cc16e8f5c9c18ce8c6f9b96aa371851aee92",
    "scenarios/whole-deck/ask.md": "863049ff206b248446b7ce90346096bfcc8b1d7b4afeec34fc89be7b9cf1757a",
    "scenarios/whole-deck/grading/reading-test.json": "21a6a9a678896bd462e6636f17eab7945b38fcfe1bfff439f0d2f4185a8705c6",
    "scenarios/whole-deck/grading/reader.md": "1d0cbdf9a55b99e6b787af00e78af66df57f6e1a2b65345ab0aac607951805d8",
    "scripts/evals/whole-deck-reader.ts": "e38e119043083e8c5d8d69d486d35d07bb3b495bdd8b4eda5a2ab265318125d7",
    "scripts/evals/reader-context.ts": "1b6fc2b4296484b4e716087bf9d50f7fb4e61695118b92ee8cf406354f744bd1",
    "scripts/evals/claude.ts": "1c3a10c68a7b2da7a4331e8e319076db226247c6c1ea5fc39ee1c40413e36b73"
  };
  for (const [file, hash] of Object.entries(pins)) expect(createHash("sha256").update(await readFile(new URL(`../../${file}`, import.meta.url))).digest("hex"), file).toBe(hash);
  expect(WHOLE_DECK_PARTS.filter((part) => part.question !== "RT23")).toHaveLength(70);
  expect(WHOLE_DECK_PARTS.filter((part) => part.question === "RT23")).toHaveLength(4);
  expect(WHOLE_DECK_PARTS.filter((part) => part.cross)).toHaveLength(27);
});
