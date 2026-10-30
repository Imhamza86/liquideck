/**
 * Tests for the declaration-rollup rule.
 *
 * @see https://api-extractor.com/pages/setup/configure_rollup/
 */
import { describe, expect, it } from "vitest";

import { findStrayDeclarations } from "./declaration-rollup.ts";

describe("findStrayDeclarations", () => {
  it("accepts a tarball whose only declaration file is the rollup", () => {
    const files = ["package.json", "dist/index.js", "dist/index.d.ts"];
    expect(findStrayDeclarations(files, "dist/index.d.ts")).toEqual([]);
  });

  it("reports declaration files other than the rollup", () => {
    const files = ["dist/index.d.ts", "dist/internal.d.ts", "types/index.d.ts", "dist/other.d.mts"];
    expect(findStrayDeclarations(files, "dist/index.d.ts")).toEqual([
      "dist/internal.d.ts",
      "types/index.d.ts",
      "dist/other.d.mts",
    ]);
  });

  it("does not treat JavaScript or source maps as declarations", () => {
    const files = ["dist/index.js", "dist/index.js.map", "dist/index.d.ts.map"];
    expect(findStrayDeclarations(files, "dist/index.d.ts")).toEqual([]);
  });
});
