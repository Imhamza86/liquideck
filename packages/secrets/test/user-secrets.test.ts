/**
 * The user's secret store keeps one file per secret under
 * `~/.config/liquideck/secrets/`, readable by the user alone, and reads it
 * back as stored. A secret not stored, or stored empty, reads as absent;
 * a name that is not a secret's name reaches no file. Every test runs
 * against a temporary home folder and a sentinel value; the real home
 * folder is never read.
 */
import { mkdtemp, readFile, rm, stat, writeFile, mkdir } from "node:fs/promises";
import { homedir, tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { userSecrets } from "../src/index.js";
import { storeSecret } from "../src/user-secrets.js";

/** A value no real secret looks like. */
const SENTINEL = "sentinel-5d0b-not-a-real-key";

let home: string;
const realHome = process.env["HOME"];

beforeEach(async () => {
  home = await mkdtemp(join(tmpdir(), "liquideck-home-"));
  process.env["HOME"] = home;
  // Nothing may be stored or read unless the home folder is the temporary one.
  expect(homedir()).toBe(home);
});

afterEach(async () => {
  process.env["HOME"] = realHome;
  await rm(home, { recursive: true, force: true });
});

/** Where the store keeps the secret `name` under the temporary home folder. */
function fileOf(name: string): string {
  return join(home, ".config", "liquideck", "secrets", name);
}

describe("the user's secret store", () => {
  it("keeps a stored secret in its own file under the home folder, and reads it back", async () => {
    await storeSecret("mactsApiKey", `${SENTINEL}\n`);

    expect(await readFile(fileOf("mactsApiKey"), "utf8")).toBe(`${SENTINEL}\n`);
    await expect(userSecrets.read("mactsApiKey")).resolves.toBe(SENTINEL);
  });

  it("makes the folder and the file readable by the user alone, even over a file that was not", async () => {
    await mkdir(join(home, ".config", "liquideck", "secrets"), { recursive: true, mode: 0o755 });
    await writeFile(fileOf("mactsApiKey"), "old", { mode: 0o644 });

    await storeSecret("mactsApiKey", SENTINEL);

    expect((await stat(join(home, ".config", "liquideck", "secrets"))).mode & 0o777).toBe(0o700);
    expect((await stat(fileOf("mactsApiKey"))).mode & 0o777).toBe(0o600);
    await expect(userSecrets.read("mactsApiKey")).resolves.toBe(SENTINEL);
  });

  it("reads a secret nothing stored, or one stored blank by hand, as absent", async () => {
    await expect(userSecrets.read("mactsApiKey")).resolves.toBeUndefined();
    await mkdir(join(home, ".config", "liquideck", "secrets"), { recursive: true });
    await writeFile(fileOf("mactsApiKey"), "\n");
    await expect(userSecrets.read("mactsApiKey")).resolves.toBeUndefined();
  });

  it("refuses an empty value or one of more than one line, and stores nothing", async () => {
    await expect(storeSecret("mactsApiKey", " \n")).rejects.toThrow(new RangeError("The value for mactsApiKey is empty; nothing was stored."));
    await expect(storeSecret("mactsApiKey", `${SENTINEL}\nsecond`)).rejects.toThrow(
      new RangeError("The value for mactsApiKey is more than one line; nothing was stored."),
    );
    await expect(userSecrets.read("mactsApiKey")).resolves.toBeUndefined();
  });

  it("refuses a name that is not a secret's name, which could reach outside the folder", async () => {
    for (const name of ["../escape", ".hidden", "macts-api-key", ""]) {
      await expect(storeSecret(name, SENTINEL)).rejects.toThrow(RangeError);
      await expect(userSecrets.read(name)).rejects.toThrow(RangeError);
    }
    await expect(stat(join(home, ".config", "liquideck", "escape"))).rejects.toThrow();
  });

  it("rejects when the store cannot be read, rather than reading the secret as absent", async () => {
    await mkdir(fileOf("mactsApiKey"), { recursive: true });
    await expect(userSecrets.read("mactsApiKey")).rejects.toThrow();
  });

  it("says how to store a secret without asking for its value on a command line", () => {
    expect(userSecrets.howToStore("mactsApiKey")).toBe("Copy it, then run `pbpaste | pnpm exec liquideck-secrets set mactsApiKey` in the deck's project.");
  });
});
