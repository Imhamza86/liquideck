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
import { execFile } from "node:child_process";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";
import { fileURLToPath, pathToFileURL } from "node:url";

import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { buildDeck } from "../src/live/build-deck.js";

const execFileAsync = promisify(execFile);

const fixture = (name: string): string => fileURLToPath(new URL(`./dirname-deck/${name}`, import.meta.url));

/**
 * Build a deck whose only job is to import one fixture dependency, and
 * return the `value` that dependency exports once the built deck is loaded.
 * The deck sits in the fixture tree so it resolves core as a user's deck does.
 */
async function valueFrom(dependency: string, outDir: string): Promise<unknown> {
  const dir = await mkdtemp(join(fixture(""), ".probe-"));
  try {
    const deckModule = join(dir, "deck.ts");
    await writeFile(deckModule, `import { STREAM_DECK_PLUS_XL, at, defineDeck, key, page } from "@liquideck/core";
// @ts-expect-error The fixture dependency has no types.
import * as dependency from ${JSON.stringify(fixture(dependency))};
export const marker = dependency as unknown as { value: unknown };
const label = key({ read: () => "x", show: (text: string) => ({ type: "text", x: 72, y: 72, children: [text] }) });
export default defineDeck({ device: STREAM_DECK_PLUS_XL, pages: [page("p", [at(0, 0, label)])] });
`);
    const built = await buildDeck({ deckModule, outDir, profileName: "x" });
    try {
      // A real Node process: the test runner injects its own __dirname into modules it imports.
      const program = `import(${JSON.stringify(pathToFileURL(join(built.folder, built.id, "deck.js")).href)}).then((m) => { console.log(JSON.stringify(m.marker.value)); });`;
      const { stdout } = await execFileAsync(process.execPath, ["--input-type=module", "-e", program]);
      return JSON.parse(stdout) as unknown;
    } finally { await built.release(); }
  } finally { await rm(dir, { recursive: true, force: true }); }
}

describe("a bundled CommonJS dependency using __dirname", () => {
  let outDir: string;
  beforeEach(async () => { outDir = await mkdtemp(join(tmpdir(), "liquideck-dirname-")); });
  afterEach(async () => { await rm(outDir, { recursive: true, force: true }); });

  it("reads the file beside its own source, and sees its own __filename", async () => {
    const built = await buildDeck({ deckModule: fixture("deck.ts"), outDir, profileName: "x" });
    try {
      const loaded = (await import(pathToFileURL(join(built.folder, built.id, "deck.js")).href)) as { marker: { beside: string; ownPath: string } };
      expect(loaded.marker.beside).toBe("sentinel-beside-the-dependency");
      expect(loaded.marker.ownPath).toBe(fixture("vendor/reader.cjs"));
    } finally { await built.release(); }
  });

  it("gives a hashbang dependency its __dirname without moving the hashbang off line 1", async () => {
    expect(await valueFrom("vendor-hashbang/reader.cjs", outDir)).toBe(fixture("vendor-hashbang"));
  });

  it("keeps a leading \"use strict\" a directive, so the module stays strict", async () => {
    expect(await valueFrom("vendor-strict/reader.cjs", outDir)).toBe("undefined");
  });

  it("leaves a CommonJS file that binds the names itself with its own bindings", async () => {
    expect(await valueFrom("vendor-own-binding/reader.cjs", outDir)).toBe("own-dirname,own-filename,x");
  });

  it("builds an ESM dependency that imports a binding named __dirname, using that binding", async () => {
    expect(await valueFrom("vendor-esm-import/reader.js", outDir)).toBe("from-the-paths-module");
  });

  it("leaves __dirname undefined for ESM, as Node does", async () => {
    expect(await valueFrom("vendor-esm-typeof/reader.js", outDir)).toBe("undefined");
  });

  it("treats a .js file in a package with no type as CommonJS", async () => {
    expect(await valueFrom("vendor-js-cjs/reader.js", outDir)).toBe(fixture("vendor-js-cjs/reader.js"));
  });

  it("fails naming the missing file when the file beside the dependency is absent", async () => {
    // The describing worker evaluates the deck, so the failure surfaces from the build.
    await expect(buildDeck({ deckModule: fixture("missing-deck.ts"), outDir, profileName: "x" })).rejects.toThrow(/ENOENT.*vendor-missing[\\/]absent\.txt/);
  });
});
