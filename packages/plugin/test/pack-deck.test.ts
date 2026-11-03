/**
 * The pack step, run for real against the whole-deck fixture, which is
 * written in JSX: it writes one installable `.streamDeckPlugin` whose folder
 * holds the manifest, the images it names, the plugin's runtime and the
 * deck bundled beside it sharing one copy of core, and the deck's
 * `.streamDeckProfile` with one page per page of the deck, which the
 * manifest declares so that it installs with the plugin and the plugin can
 * switch its pages (`findings/08-device-checks.md`). Needs the workspace
 * built first, like every test that resolves a workspace package through
 * `dist`.
 *
 * @see https://docs.elgato.com/streamdeck/sdk/references/manifest
 * @see https://docs.elgato.com/streamdeck/sdk/guides/profiles
 */
import { mkdtemp, readdir, readFile, rm, stat } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { strFromU8, unzipSync } from "fflate";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { manifestVersion } from "../src/manifest.js";
import { packDeck } from "../src/pack/pack-deck.js";
import type { PackDeckResult } from "../src/pack/pack-deck.js";

const WHOLE_DECK = new URL("../../../fixtures/acceptance-deck/src/deck.ts", import.meta.url).pathname;

describe("packDeck", () => {
  let outDir: string;
  let result: PackDeckResult;
  /** Whole seconds since the Unix epoch when the pack started, the floor of its default build number. */
  let packedAt: number;

  beforeAll(async () => {
    outDir = await mkdtemp(join(tmpdir(), "liquideck-pack-"));
    packedAt = Math.floor(Date.now() / 1000);
    result = await packDeck({ deckModule: WHOLE_DECK, outDir, profileName: "Whole deck" });
  }, 60_000);

  afterAll(async () => {
    await rm(outDir, { recursive: true, force: true });
  });

  it("writes the plugin into the output directory, and no profile beside it to open on its own", async () => {
    expect(result.pluginFile).toBe(join(outDir, "com.liquideck.plugin.streamDeckPlugin"));
    expect((await stat(result.pluginFile)).size).toBeGreaterThan(0);
    expect((await readdir(outDir)).filter((name) => name.endsWith(".streamDeckProfile"))).toEqual([]);
  });

  it("zips the .sdPlugin folder as the root entry, with every file the manifest names, the runtime, the deck and the chunks they share", async () => {
    const files = Object.keys(unzipSync(new Uint8Array(await readFile(result.pluginFile)))).sort();
    const fixed = [
      "com.liquideck.plugin.sdPlugin/manifest.json",
      "com.liquideck.plugin.sdPlugin/bin/package.json",
      "com.liquideck.plugin.sdPlugin/bin/plugin.js",
      "com.liquideck.plugin.sdPlugin/bin/deck.js",
      "com.liquideck.plugin.sdPlugin/imgs/plugin.png",
      "com.liquideck.plugin.sdPlugin/imgs/plugin@2x.png",
      "com.liquideck.plugin.sdPlugin/imgs/category.svg",
      "com.liquideck.plugin.sdPlugin/imgs/key.svg",
      "com.liquideck.plugin.sdPlugin/layouts/slice.json",
      "com.liquideck.plugin.sdPlugin/profiles/Whole deck.streamDeckProfile",
    ];
    for (const file of fixed) expect(files).toContain(file);
    const chunks = files.filter((file) => !fixed.includes(file));
    expect(chunks.length).toBeGreaterThan(0);
    expect(chunks.every((file) => /^com\.liquideck\.plugin\.sdPlugin\/bin\/chunk-[A-Z0-9]+\.js$/.test(file))).toBe(true);
    expect(files).not.toContain("com.liquideck.plugin.sdPlugin/bin/describe.js");
  });

  it("bundles core once, shared by the runtime and the deck", async () => {
    const zipped = unzipSync(new Uint8Array(await readFile(result.pluginFile)));
    const text = (path: string) => strFromU8(zipped[`com.liquideck.plugin.sdPlugin/bin/${path}`] ?? new Uint8Array(), true);
    // `defineDeck` keeps the decks it made; it is defined in exactly one file of the bundle.
    const holders = Object.keys(zipped)
      .filter((path) => path.endsWith(".js"))
      .filter((path) => strFromU8(zipped[path] ?? new Uint8Array(), true).includes("function defineDeck("));
    expect(holders).toHaveLength(1);
    expect(text("plugin.js")).toContain("./deck.js");
  });

  it("has the runtime read the declared profile from the manifest beside bin/, which the app switches by", async () => {
    const zipped = unzipSync(new Uint8Array(await readFile(result.pluginFile)));
    const runtime = strFromU8(zipped["com.liquideck.plugin.sdPlugin/bin/plugin.js"] ?? new Uint8Array(), true);
    expect(runtime).toContain('new URL("../manifest.json", import.meta.url)');
    expect(Object.keys(zipped)).toContain("com.liquideck.plugin.sdPlugin/manifest.json");
  });

  it("writes a manifest with the package's version and the pack time as its build number, Node 24 and one action for keys and dials", async () => {
    const manifest = JSON.parse(await readFile(join(result.stageDir, "manifest.json"), "utf8")) as Record<string, unknown>;
    const packageJson = JSON.parse(await readFile(new URL("../package.json", import.meta.url), "utf8")) as { version: string };
    const build = Number(String(manifest["Version"]).split(".")[3]);
    expect(build).toBeGreaterThanOrEqual(packedAt);
    expect(build).toBeLessThanOrEqual(Math.floor(Date.now() / 1000));
    expect(manifest["Version"]).toBe(manifestVersion(packageJson.version, build));
    expect(manifest["UUID"]).toBe("com.liquideck.plugin");
    expect(manifest["CodePath"]).toBe("bin/plugin.js");
    expect(manifest["Nodejs"]).toEqual({ Version: "24" });
  });

  it("declares the profile it carries, for the + XL, to install with the plugin and move the device onto it", async () => {
    const manifest = JSON.parse(await readFile(join(result.stageDir, "manifest.json"), "utf8")) as Record<string, unknown>;
    // Name is the profile's path inside the folder without its extension (manifest reference, Profiles).
    expect(result.profilePath).toBe("profiles/Whole deck");
    expect(manifest["Profiles"]).toEqual([{ Name: "profiles/Whole deck", DeviceType: 13, AutoInstall: true, DontAutoSwitchWhenInstalled: false }]);
    expect((await stat(join(result.stageDir, "profiles", "Whole deck.streamDeckProfile"))).size).toBeGreaterThan(0);
  });

  it("describes the deck for the profile: its pages in order, its dials and its strip", () => {
    expect(result.deck.pages).toEqual(["work", "home", "tasks"]);
    expect(result.deck.dials.length).toBeGreaterThan(0);
    expect(result.deck.stripLayer).toBe(true);
  });

  it("writes a profile with one page per page of the deck, every key placed on each", async () => {
    const entries = unzipSync(new Uint8Array(await readFile(join(result.stageDir, `${result.profilePath}.streamDeckProfile`))));
    const manifestPath = Object.keys(entries).find((path) => /^Profiles\/[^/]+\.sdProfile\/manifest\.json$/.test(path)) ?? "";
    const manifest = JSON.parse(strFromU8(entries[manifestPath] ?? new Uint8Array())) as { Name: string; Pages: { Pages: string[] } };
    expect(manifest.Name).toBe("Whole deck");
    expect(manifest.Pages.Pages).toHaveLength(3);
    const first = `${manifestPath.slice(0, -"manifest.json".length)}Profiles/${(manifest.Pages.Pages[0] ?? "").toUpperCase()}/manifest.json`;
    const pageManifest = JSON.parse(strFromU8(entries[first] ?? new Uint8Array())) as { Controllers: { Type: string; Actions: Record<string, { Settings: { page: string } }> | null }[] };
    const keypad = pageManifest.Controllers.find((controller) => controller.Type === "Keypad");
    expect(Object.keys(keypad?.Actions ?? {})).toHaveLength(36);
    expect(keypad?.Actions?.["0,0"]?.Settings).toEqual({ page: "work" });
    const encoder = pageManifest.Controllers.find((controller) => controller.Type === "Encoder");
    expect(Object.keys(encoder?.Actions ?? {})).toHaveLength(6);
  });

  it("refuses a module whose default export is not a deck", async () => {
    const other = await mkdtemp(join(tmpdir(), "liquideck-pack-"));
    try {
      await expect(packDeck({ deckModule: new URL("./secret-deck/not-a-deck.ts", import.meta.url).pathname, outDir: other, profileName: "x" })).rejects.toThrow();
    } finally {
      await rm(other, { recursive: true, force: true });
    }
  });
});
