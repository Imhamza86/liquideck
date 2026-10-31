/**
 * Tests for the API review material: report path detection, symbol
 * attribution from a unified diff of API Extractor reports, and TSDoc lookup.
 *
 * @see https://api-extractor.com/pages/overview/demo_api_report/
 * @see https://tsdoc.org/
 * @see https://www.gnu.org/software/diffutils/manual/html_node/Detailed-Unified.html
 */
import { describe, expect, it } from "vitest";

import {
  changedReports,
  closedIssue,
  findSymbolSource,
  findSymbolSources,
  packageOfReport,
  parseReportDiff,
  renderMaterial,
} from "./api-review.ts";

/** The report diff of pull request 28, which added layouts and device facts to core. */
const CORE_DIFF = `diff --git a/packages/core/etc/core.api.md b/packages/core/etc/core.api.md
index 22c536c..36a83e9 100644
--- a/packages/core/etc/core.api.md
+++ b/packages/core/etc/core.api.md
@@ -20,15 +20,62 @@ export interface ButtonDefinition<State> {
 // @public
 export function createButton<State>(definition: ButtonDefinition<State>): Button;
 
+// @public
+export interface DeckLayout {
+    readonly device: DeviceType;
+    readonly keys: readonly KeyPlacement[];
+}
+
 // @public
 export function defineButton<State>(definition: ButtonDefinition<State>): ButtonDefinition<State>;
 
+// @public
+export function defineLayout(layout: DeckLayout): DeckLayout;
+
 // @public
 export type InputEvent = TapEvent;
 
+// @public
+export const STREAM_DECK_PLUS_XL = 13;
+
 // @public
 export interface TapEvent {
     readonly type: "tap";
`;

/** A new report, as a diff from /dev/null. */
const NEW_REPORT_DIFF = `diff --git a/packages/simulator/etc/simulator.api.md b/packages/simulator/etc/simulator.api.md
new file mode 100644
index 0000000..ecc0891
--- /dev/null
+++ b/packages/simulator/etc/simulator.api.md
@@ -0,0 +1,12 @@
+## API Report File for "@liquideck/simulator"
+
+\`\`\`ts
+
+import type { DeckLayout } from '@liquideck/core';
+
+// @public
+export function createSimulator(options: SimulatorOptions): Simulator;
+
+// @public
+export interface SimulatorOptions {
+    readonly layout: DeckLayout;
`;

/** A member edited inside an existing interface, and a symbol removed. */
const EDIT_DIFF = `diff --git a/packages/core/etc/core.api.md b/packages/core/etc/core.api.md
--- a/packages/core/etc/core.api.md
+++ b/packages/core/etc/core.api.md
@@ -40,10 +40,7 @@ export function deviceFacts(type: DeviceType): DeviceFacts;
 // @public
 export interface KeySlot {
     readonly column: number;
-    readonly row: number;
+    readonly row: number | undefined;
 }
 
-// @public
-export type RenderDescription = TextDescription;
-
 // @public
 export const STREAM_DECK_PLUS_XL = 13;
`;

describe("changedReports", () => {
  it("keeps committed API report paths and drops everything else", () => {
    expect(
      changedReports([
        "packages/core/etc/core.api.md",
        "packages/core/src/layout.ts",
        "docs/process.md",
        "packages/simulator/etc/simulator.api.md",
        "examples/sample-deck/etc/sample.api.md",
      ]),
    ).toEqual(["packages/core/etc/core.api.md", "packages/simulator/etc/simulator.api.md"]);
  });

  it("names the package a report belongs to", () => {
    expect(packageOfReport("packages/testing/etc/testing.api.md")).toBe("testing");
    expect(() => packageOfReport("packages/testing/src/index.ts")).toThrow("not an API report path");
  });
});

describe("parseReportDiff", () => {
  it("attributes added declarations to their symbols with head line numbers", () => {
    // Hunk starts at new line 20; "// @public" of DeckLayout is new line 23, so the declaration is 24.
    expect(parseReportDiff(CORE_DIFF)).toEqual([
      {
        report: "packages/core/etc/core.api.md",
        packageName: "core",
        symbols: [
          { name: "DeckLayout", change: "added", line: 24 },
          { name: "defineLayout", change: "added", line: 33 },
          { name: "STREAM_DECK_PLUS_XL", change: "added", line: 39 },
        ],
      },
    ]);
  });

  it("reads a brand-new report and ignores its prose and import lines", () => {
    const [change] = parseReportDiff(NEW_REPORT_DIFF);
    expect(change?.packageName).toBe("simulator");
    expect(change?.symbols).toEqual([
      { name: "createSimulator", change: "added", line: 8 },
      { name: "SimulatorOptions", change: "added", line: 11 },
    ]);
  });

  it("marks a member edit as a change to the enclosing symbol and a deleted declaration as removed", () => {
    const [change] = parseReportDiff(EDIT_DIFF);
    expect(change?.symbols).toEqual([
      { name: "KeySlot", change: "changed", line: 41 },
      { name: "RenderDescription", change: "removed" },
    ]);
  });

  it("ignores files in the diff that are not API reports", () => {
    const diff = `diff --git a/packages/core/src/slot.ts b/packages/core/src/slot.ts
--- a/packages/core/src/slot.ts
+++ b/packages/core/src/slot.ts
@@ -1,2 +1,3 @@
 export interface KeySlot {
+  readonly row: number;
 }
`;
    expect(parseReportDiff(diff)).toEqual([]);
  });

  it("returns an empty symbol list when only imports changed", () => {
    const diff = `diff --git a/packages/testing/etc/testing.api.md b/packages/testing/etc/testing.api.md
--- a/packages/testing/etc/testing.api.md
+++ b/packages/testing/etc/testing.api.md
@@ -5,3 +5,4 @@
 import type { ButtonDefinition } from '@liquideck/core';
+import type { DeckLayout } from '@liquideck/core';
 import type { InputEvent } from '@liquideck/core';
`;
    expect(parseReportDiff(diff)).toEqual([
      { report: "packages/testing/etc/testing.api.md", packageName: "testing", symbols: [] },
    ]);
  });
});

const SOURCE = `/**
 * Slots: where a surface can host a button.
 */

/**
 * The position of one key on the deck's key grid.
 *
 * @public
 */
export interface KeySlot {
  readonly row: number;
}

export function undocumented(): void {}

/** A one-line doc. */

export const SPACED = 1;
`;

describe("findSymbolSource", () => {
  it("returns the TSDoc block directly above the declaration", () => {
    expect(findSymbolSource(SOURCE, "KeySlot")).toEqual({
      declaration: "export interface KeySlot {",
      tsdoc: "/**\n * The position of one key on the deck's key grid.\n *\n * @public\n */",
    });
  });

  it("reports a declaration without TSDoc and does not borrow the module comment", () => {
    expect(findSymbolSource(SOURCE, "undocumented")).toEqual({ declaration: "export function undocumented(): void {}" });
  });

  it("accepts whitespace between the comment and the declaration", () => {
    expect(findSymbolSource(SOURCE, "SPACED")?.tsdoc).toBe("/** A one-line doc. */");
  });

  it("returns undefined when the file does not export the symbol", () => {
    expect(findSymbolSource(SOURCE, "Missing")).toBeUndefined();
    // A mention inside another declaration is not a declaration.
    expect(findSymbolSource(SOURCE, "row")).toBeUndefined();
  });

  it("searches files in order and reports the file that declares each symbol", () => {
    const sources = new Map([
      ["packages/core/src/index.ts", "export { KeySlot } from './slot.js';"],
      ["packages/core/src/slot.ts", SOURCE],
    ]);
    const found = findSymbolSources(sources, ["KeySlot", "Nowhere"]);
    expect(found.get("KeySlot")?.file).toBe("packages/core/src/slot.ts");
    expect(found.get("Nowhere")).toBeUndefined();
  });
});

describe("closedIssue", () => {
  it("reads the ticket number from a Closes line, case-insensitively", () => {
    expect(closedIssue("Closes #3.\n\n## Outcome")).toBe(3);
    expect(closedIssue("fixes #12")).toBe(12);
    expect(closedIssue("See #3 for context")).toBeUndefined();
  });
});

describe("renderMaterial", () => {
  it("lists each changed symbol with its head line and marks symbols without TSDoc", () => {
    const markdown = renderMaterial({
      pr: 28,
      title: "Ticket 3",
      body: "Closes #3.",
      headSha: "abc",
      reportDiff: CORE_DIFF,
      changes: parseReportDiff(CORE_DIFF),
      sources: new Map([
        ["DeckLayout", { file: "packages/core/src/layout.ts", declaration: "export interface DeckLayout {", tsdoc: "/** x */" }],
        ["defineLayout", { file: "packages/core/src/layout.ts", declaration: "export function defineLayout(" }],
        ["STREAM_DECK_PLUS_XL", undefined],
      ]),
      reportsAtHead: new Map([["packages/core/etc/core.api.md", "## API Report File"]]),
    });
    expect(markdown).toContain("- `DeckLayout`: added at line 24");
    expect(markdown).toContain("// (no TSDoc)\nexport function defineLayout(");
    expect(markdown).toContain("### `STREAM_DECK_PLUS_XL`\n\nNot declared in this package's source");
    expect(markdown).not.toContain("## Ticket");
  });
});
