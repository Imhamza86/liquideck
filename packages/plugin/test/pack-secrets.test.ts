/**
 * A stored secret never ends up in the packed plugin. A deck whose source
 * declares a secret is packed while that secret is stored, in a temporary
 * home folder standing in for the user's; the sentinel value then appears
 * in no file the pack wrote: not in the staged `.sdPlugin` folder, not in
 * any entry of the `.streamDeckPlugin` zip or its bytes, and not in the
 * profile. Needs the workspace built first, like every pack test.
 */
import { mkdtemp, readFile, readdir, rm } from "node:fs/promises";
import { homedir, tmpdir } from "node:os";
import { join } from "node:path";
import { userSecrets } from "@liquideck/secrets";
import { strFromU8, unzipSync } from "fflate";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { pack } from "../src/pack/pack.js";
import type { PackResult } from "../src/pack/pack.js";
import { storeSecret } from "./store-secret.js";

const SECRET_DECK = new URL("./secret-deck/layout.ts", import.meta.url).pathname;

/** A value no real secret looks like, and no file can already hold. */
const SENTINEL = "sentinel-3b6f-not-a-real-key";

describe("pack, with the secret a source declares stored", () => {
  const realHome = process.env["HOME"];
  let home: string;
  let outDir: string;
  let result: PackResult;

  beforeAll(async () => {
    home = await mkdtemp(join(tmpdir(), "liquideck-home-"));
    outDir = await mkdtemp(join(tmpdir(), "liquideck-pack-"));
    process.env["HOME"] = home;
    // Nothing may be stored unless the home folder is the temporary one.
    expect(homedir()).toBe(home);
    await storeSecret(home, "mactsApiKey", SENTINEL);
    await expect(userSecrets.read("mactsApiKey")).resolves.toBe(SENTINEL);
    result = await pack({ layoutModule: SECRET_DECK, outDir, profileName: "Secret deck", build: 1 });
  }, 60_000);

  afterAll(async () => {
    process.env["HOME"] = realHome;
    await rm(home, { recursive: true, force: true });
    await rm(outDir, { recursive: true, force: true });
  });

  it("writes the value into no file it staged or wrote", async () => {
    const entries = await readdir(outDir, { recursive: true, withFileTypes: true });
    const files = entries.filter((entry) => entry.isFile()).map((entry) => join(entry.parentPath, entry.name));
    expect(files).toContain(result.pluginFile);
    expect(files).toContain(result.profileFile);
    for (const file of files) {
      expect((await readFile(file)).includes(SENTINEL), file).toBe(false);
    }
  });

  it("puts the value in no entry of the plugin the app installs", async () => {
    const zipped = unzipSync(new Uint8Array(await readFile(result.pluginFile)));
    expect(Object.keys(zipped)).toContain("com.liquideck.plugin.sdPlugin/bin/layout.js");
    for (const [path, bytes] of Object.entries(zipped)) {
      expect(strFromU8(bytes, true).includes(SENTINEL), path).toBe(false);
    }
  });

  it("bundles the source's declaration, so the plugin knows which secret to read", async () => {
    const layout = await readFile(join(result.stageDir, "bin", "layout.js"), "utf8");
    expect(layout).toContain("mactsApiKey");
  });
});
