/**
 * A bundled CommonJS dependency finds the files beside it through
 * `__dirname` and `__filename`, as it does unbundled. The bundle is ESM, where
 * those names do not exist, so the packer must supply each module's own.
 *
 * Regression: a dependency that located its files through `__dirname` threw
 * `ReferenceError: __dirname is not defined` once packed.
 *
 * @see https://nodejs.org/api/modules.html#__dirname
 * @see https://esbuild.github.io/api/#platform
 */
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { buildDeck } from "../src/live/build-deck.js";

const fixture = (name: string): string => new URL(`./dirname-deck/${name}`, import.meta.url).pathname;

describe("a bundled CommonJS dependency using __dirname", () => {
  let outDir: string;
  beforeEach(async () => { outDir = await mkdtemp(join(tmpdir(), "liquideck-dirname-")); });
  afterEach(async () => { await rm(outDir, { recursive: true, force: true }); });

  it("reads the file beside its own source, and sees its own __filename", async () => {
    const built = await buildDeck({ deckModule: fixture("deck.ts"), outDir, profileName: "x" });
    try {
      const loaded = (await import(pathToFileURL(join(built.folder, built.id, "deck.js")).href)) as { marker: { beside: string; ownName: string } };
      expect(loaded.marker.beside).toBe("sentinel-beside-the-dependency");
      expect(loaded.marker.ownName).toBe("reader.cjs");
    } finally { await built.release(); }
  });

  it("fails naming the missing file when the file beside the dependency is absent", async () => {
    // The describing worker evaluates the deck, so the failure surfaces from the build.
    await expect(buildDeck({ deckModule: fixture("missing-deck.ts"), outDir, profileName: "x" })).rejects.toThrow(/ENOENT.*vendor-missing[\\/]absent\.txt/);
  });
});
