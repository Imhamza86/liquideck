/** Posting must preserve every specialist's results even when the plugin merges findings on one line. */
import { describe, expect, it } from "vitest";

import { preparePosting } from "./review-posting.ts";

/** A finding anchored to the same report line as another reviewer's finding. */
const finding = (reviewer: string, message: string) => ({
  ruleId: "naming",
  level: "warning",
  message: { text: message },
  properties: { reviewer, scope: "line" },
  locations: [
    {
      physicalLocation: {
        artifactLocation: { uri: "report.md" },
        region: { startLine: 12 },
      },
    },
  ],
});
/** The explicit per-reviewer verdict is required even for a review with no substantive findings. */
const verdict = (reviewer: string, clean = true) => ({
  ruleId: reviewer.replace(/-reviewer$/, "") + "-verdict",
  level: clean ? "note" : "warning",
  message: { text: `Verdict: ${clean ? "clean" : "changes requested"}` },
  properties: { reviewer, scope: "pr" },
});
/** The plugin's provenance binds each log to one immutable head. */
const log = (results: readonly unknown[], head = "head") => ({
  version: "2.1.0",
  runs: [
    {
      tool: { driver: { name: "code-review" } },
      versionControlProvenance: [{ revisionId: head }],
      results,
    },
  ],
});

describe("one specialist review post", () => {
  it("compares the sum of all raw findings with the merge before adding posting metadata", () => {
    const api = [
      finding("api-reviewer", "API meaning"),
      verdict("api-reviewer", false),
    ];
    const design = [
      finding("design-reviewer", "Different design concern"),
      verdict("design-reviewer", false),
    ];
    const merged = log([api[0], api[1], design[1]]);
    const prepared = preparePosting(
      { "api-reviewer": log(api), "design-reviewer": log(design) },
      merged,
      "head",
      ["api-reviewer", "design-reviewer"],
    );
    expect(prepared.rawCount).toBe(4);
    expect(prepared.mergedCount).toBe(3);
    expect(prepared.includesRawList).toBe(true);
    const output = JSON.stringify(prepared.log);
    expect(output).toContain("API meaning");
    expect(output).toContain("Different design concern");
    expect(output).toContain("Complete findings before merge");
    expect(merged.runs[0]?.results).toHaveLength(3);
  });

  it("does not duplicate the full list when counts match, and marks the pipeline's body", () => {
    const results = [verdict("api-reviewer")];
    const prepared = preparePosting(
      { "api-reviewer": log(results) },
      log(results),
      "head",
      ["api-reviewer"],
    );
    expect(prepared.rawCount).toBe(1);
    expect(prepared.mergedCount).toBe(1);
    expect(prepared.includesRawList).toBe(false);
    expect(JSON.stringify(prepared.log)).toContain(
      "<!-- code-review:v1 finding:pr-review-pipeline part:1/1 -->",
    );
    expect(prepared.verdicts).toEqual({ "api-reviewer": "clean" });
  });

  it("cannot post until all applicable reviewers have returned an explicit verdict", () => {
    expect(() =>
      preparePosting(
        { "api-reviewer": log([verdict("api-reviewer")]) },
        log([]),
        "head",
        ["api-reviewer", "teaching-reviewer"],
      ),
    ).toThrow(/teaching-reviewer/);
    expect(() =>
      preparePosting(
        { "api-reviewer": log([finding("api-reviewer", "Unfinished review")]) },
        log([]),
        "head",
        ["api-reviewer"],
      ),
    ).toThrow(/verdict/);
  });

  it("refuses stale provenance in a raw or merged log", () => {
    expect(() =>
      preparePosting(
        { "api-reviewer": log([verdict("api-reviewer")], "old") },
        log([]),
        "head",
        ["api-reviewer"],
      ),
    ).toThrow(/head/);
    expect(() =>
      preparePosting(
        { "api-reviewer": log([verdict("api-reviewer")]) },
        log([], "old"),
        "head",
        ["api-reviewer"],
      ),
    ).toThrow(/head/);
  });

  it("keeps a changes-requested verdict visible instead of inferring clean from a pending draft", () => {
    const results = [verdict("design-reviewer", false)];
    expect(
      preparePosting(
        { "design-reviewer": log(results) },
        log(results),
        "head",
        ["design-reviewer"],
      ).verdicts,
    ).toEqual({ "design-reviewer": "changes requested" });
  });

  it("rejects malformed logs and contradictory clean verdicts", () => {
    expect(() =>
      preparePosting({ "api-reviewer": {} }, log([]), "head", ["api-reviewer"]),
    ).toThrow();
    const results = [
      finding("api-reviewer", "Important gap"),
      verdict("api-reviewer"),
    ];
    expect(() =>
      preparePosting({ "api-reviewer": log(results) }, log(results), "head", [
        "api-reviewer",
      ]),
    ).toThrow(/clean/);
  });
});
