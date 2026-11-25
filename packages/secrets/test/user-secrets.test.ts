/**
 * The user's secret store keeps one file per secret under
 * `~/.config/liquideck/secrets/`, readable by the user alone, and reads it
 * back as stored. A secret not stored, or stored empty, reads as absent;
 * a name that is not a secret's name reaches no file. Every test runs
 * against a temporary home folder and a sentinel value; the real home
 * folder is never read.
 */
import { constants } from "node:fs";
import { chmod, lstat, mkdtemp, readFile, readdir, readlink, rm, stat, symlink, writeFile, mkdir } from "node:fs/promises";
import { homedir, tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/** Control publication failures and observe the permissions of a newly opened file. */
const filesystem = vi.hoisted(() => ({ failRename: false, failWrite: false, failUnlink: false, createdModes: [] as number[] }));
vi.mock("node:fs/promises", async (importOriginal) => {
  const actual = await importOriginal<typeof import("node:fs/promises")>();
  return {
    ...actual,
    async open(...args: Parameters<typeof actual.open>) {
      const handle = await actual.open(...args);
      if (typeof args[1] === "number" && (args[1] & constants.O_CREAT) !== 0) {
        filesystem.createdModes.push((await handle.stat()).mode & 0o777);
        if (filesystem.failWrite) {
          vi.spyOn(handle, "writeFile").mockRejectedValueOnce(new Error("write failed"));
        }
      }
      return handle;
    },
    async rename(...args: Parameters<typeof actual.rename>) {
      if (filesystem.failRename) {
        throw new Error("publication failed");
      }
      return actual.rename(...args);
    },
    async unlink(...args: Parameters<typeof actual.unlink>) {
      if (filesystem.failUnlink) {
        throw new Error("cleanup failed");
      }
      return actual.unlink(...args);
    },
  };
});

import { userSecrets } from "../src/index.js";
import { storeSecret } from "../src/user-secrets.js";

/** A value no real secret looks like. */
const SENTINEL = "sentinel-5d0b-not-a-real-key";

let home: string;
const realHome = process.env["HOME"];

beforeEach(async () => {
  filesystem.failRename = false;
  filesystem.failWrite = false;
  filesystem.failUnlink = false;
  filesystem.createdModes = [];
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

    for (const directory of [join(home, ".config"), join(home, ".config", "liquideck"), join(home, ".config", "liquideck", "secrets")]) {
      expect((await stat(directory)).mode & 0o777).toBe(0o700);
    }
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

  it("creates a private file before publishing and replaces the complete value", async () => {
    await storeSecret("mactsApiKey", "old-sentinel");
    await storeSecret("mactsApiKey", SENTINEL);
    expect(filesystem.createdModes).toEqual([0o600, 0o600]);
    await expect(userSecrets.read("mactsApiKey")).resolves.toBe(SENTINEL);
  });

  it("preserves the old value and removes the temporary file when publication fails", async () => {
    await storeSecret("mactsApiKey", "old-sentinel");
    filesystem.failRename = true;
    await expect(storeSecret("mactsApiKey", SENTINEL)).rejects.toThrow("publication failed");
    await expect(userSecrets.read("mactsApiKey")).resolves.toBe("old-sentinel");
    expect(await readdir(join(home, ".config", "liquideck", "secrets"))).toEqual(["mactsApiKey"]);
  });

  it("preserves the old value and removes the temporary file when writing fails", async () => {
    await storeSecret("mactsApiKey", "old-sentinel");
    filesystem.failWrite = true;
    await expect(storeSecret("mactsApiKey", SENTINEL)).rejects.toThrow("write failed");
    await expect(userSecrets.read("mactsApiKey")).resolves.toBe("old-sentinel");
    expect(await readdir(join(home, ".config", "liquideck", "secrets"))).toEqual(["mactsApiKey"]);
  });

  it("reports the write failure when cleanup also fails", async () => {
    await storeSecret("mactsApiKey", "old-sentinel");
    filesystem.failWrite = true;
    filesystem.failUnlink = true;
    await expect(storeSecret("mactsApiKey", SENTINEL)).rejects.toThrow("write failed");
    await expect(userSecrets.read("mactsApiKey")).resolves.toBe("old-sentinel");
  });

  it("refuses a linked secret for reads and writes without changing its target", async () => {
    const target = join(home, "target");
    await writeFile(target, "outside-sentinel", { mode: 0o600 });
    await mkdir(join(home, ".config", "liquideck", "secrets"), { recursive: true });
    await symlink(target, fileOf("mactsApiKey"));
    await expect(userSecrets.read("mactsApiKey")).rejects.toThrow();
    await expect(storeSecret("mactsApiKey", SENTINEL)).rejects.toThrow();
    expect(await readFile(target, "utf8")).toBe("outside-sentinel");
  });

  it.each([".config", ".config/liquideck", ".config/liquideck/secrets"])("reads and writes through a linked %s directory", async (path) => {
    const target = join(home, "linked-directory");
    const directory = join(home, path);
    await mkdir(target, { recursive: true });
    await mkdir(join(directory, ".."), { recursive: true });
    await symlink(target, directory);
    await mkdir(join(home, ".config", "liquideck", "secrets"), { recursive: true });
    await writeFile(fileOf("mactsApiKey"), "old-sentinel", { mode: 0o600 });
    await expect(userSecrets.read("mactsApiKey")).resolves.toBe("old-sentinel");
    await storeSecret("mactsApiKey", SENTINEL);
    await expect(userSecrets.read("mactsApiKey")).resolves.toBe(SENTINEL);
    expect((await stat(join(home, ".config", "liquideck", "secrets"))).mode & 0o777).toBe(0o700);
  });

  it("refuses a dangling link at a secret path without replacing it", async () => {
    const target = join(home, "missing-target");
    await mkdir(join(home, ".config", "liquideck", "secrets"), { recursive: true });
    await symlink(target, fileOf("mactsApiKey"));
    await expect(userSecrets.read("mactsApiKey")).rejects.toThrow();
    await expect(storeSecret("mactsApiKey", SENTINEL)).rejects.toThrow();
    expect((await lstat(fileOf("mactsApiKey"))).isSymbolicLink()).toBe(true);
    expect(await readlink(fileOf("mactsApiKey"))).toBe(target);
  });

  it("reads an existing file even when its permissions are not private", async () => {
    await storeSecret("mactsApiKey", SENTINEL);
    await chmod(fileOf("mactsApiKey"), 0o644);
    await expect(userSecrets.read("mactsApiKey")).resolves.toBe(SENTINEL);
  });

  it("only reads complete values while a secret is replaced", async () => {
    await storeSecret("mactsApiKey", "old-sentinel");
    const values = await Promise.all([
      ...Array.from({ length: 40 }, () => userSecrets.read("mactsApiKey")),
      storeSecret("mactsApiKey", SENTINEL).then(() => userSecrets.read("mactsApiKey")),
    ]);
    expect(values.every((value) => value === "old-sentinel" || value === SENTINEL)).toBe(true);
    expect(values).toContain(SENTINEL);
  });

  it("says how to store a secret without asking for its value on a command line", () => {
    expect(userSecrets.howToStore("mactsApiKey")).toBe("Copy it, then run `pbpaste | pnpm exec liquideck-secrets set mactsApiKey` in the deck's project.");
  });
});
