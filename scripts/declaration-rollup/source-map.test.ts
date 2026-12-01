/** Package source maps must let a debugger read sources from the archive alone. */
import { describe, expect, it } from "vitest";

import { findUnmappedScripts, findUnresolvableSources } from "./source-map.ts";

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

  it("resolves a source reference as a URL before looking for the packed file", () => {
    const mapPath = "dist/index.js.map";
    const map = { sources: ["../src/my%20file.ts"] };

    expect(findUnresolvableSources(mapPath, map, new Set([mapPath, "src/my file.ts"]))).toEqual([]);
    expect(findUnresolvableSources(mapPath, map, new Set([mapPath, "src/my%20file.ts"]))).toEqual(["../src/my%20file.ts"]);
  });

  it("treats the map's own archive path as a literal file name", () => {
    const mapPath = "dist/v%20one/marker.js.map";

    expect(findUnresolvableSources(mapPath, { sources: ["marker.ts"] }, new Set([mapPath, "dist/v%20one/marker.ts"]))).toEqual([]);
  });

  it("rejects a map without a usable source list", () => {
    expect(() => findUnresolvableSources("dist/index.js.map", {}, new Set())).toThrow("has no valid sources list");
  });
});

describe("findUnmappedScripts", () => {
  it("names packed JavaScript whose map was left out", () => {
    const files = new Set(["dist/live/build-deck.js", "dist/index.js", "dist/index.js.map", "dist/bin.mjs", "dist/index.d.ts"]);

    expect(findUnmappedScripts(files)).toEqual(["dist/live/build-deck.js", "dist/bin.mjs"]);
  });
});
