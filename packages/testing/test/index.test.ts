/**
 * Smoke test: the package entry point loads as an ES module.
 */
import { describe, expect, it } from "vitest";

describe("@liquideck/testing entry point", () => {
  it("loads", async () => {
    const entry: unknown = await import("../src/index.js");
    expect(entry).toBeTypeOf("object");
  });
});
