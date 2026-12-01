/** Package source maps must let a debugger read sources from the archive alone. */
import { describe, expect, it } from "vitest";

import { findUnresolvableSources } from "./source-map.ts";

describe("findUnresolvableSources", () => {
  it("rejects the source reference emitted for the published plugin before embedding", () => {
    const mapPath = "dist/live/build-deck.js.map";
    const source = "../../src/live/build-deck.ts";

    expect(findUnresolvableSources(mapPath, { sources: [source] }, new Set([mapPath]))).toEqual([source]);
  });

  it("uses embedded content at the matching source index, including an empty source", () => {
    const mapPath = "dist/index.js.map";
    const map = {
      sources: ["../src/embedded.ts", "../src/missing.ts", "../src/empty.ts"],
      sourcesContent: ["export {};", null, ""],
    };

    expect(findUnresolvableSources(mapPath, map, new Set([mapPath]))).toEqual(["../src/missing.ts"]);
  });

  it("accepts a declaration map whose relative source root resolves to a packed file", () => {
    const mapPath = "dist/types/index.d.ts.map";
    const map = { sourceRoot: "../../src", sources: ["index.ts"] };

    expect(findUnresolvableSources(mapPath, map, new Set([mapPath, "src/index.ts"]))).toEqual([]);
  });

  it("rejects unembedded sources outside the package and in absolute source roots", () => {
    const mapPath = "dist/index.js.map";
    const files = new Set([mapPath, "src/index.ts"]);

    expect(findUnresolvableSources(mapPath, { sources: ["../../src/index.ts", "/src/index.ts", "https://example.com/index.ts"] }, files))
      .toEqual(["../../src/index.ts", "/src/index.ts", "https://example.com/index.ts"]);
    expect(findUnresolvableSources(mapPath, { sourceRoot: "https://example.com/src", sources: ["index.ts"] }, files))
      .toEqual(["index.ts"]);
  });

  it("rejects a map without a usable source list", () => {
    expect(() => findUnresolvableSources("dist/index.js.map", {}, new Set())).toThrow("has no valid sources list");
  });
});
