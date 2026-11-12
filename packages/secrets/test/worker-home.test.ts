/**
 * The secret store takes its folder from the `HOME` of the environment it
 * runs in. A worker thread started with its own environment is such a
 * place: `os.homedir()` ignores that environment and names the process's
 * real home folder, so a store built on it would reach the user's own
 * secrets from a test that believes it has a temporary home. An empty or
 * missing `HOME` names no folder; the store does not guess one, least of
 * all one relative to the working directory.
 *
 * Every test uses a temporary home folder and a sentinel value. The worker
 * reads a secret only once it has resolved the store's folder under the
 * temporary home, so a store that resolves elsewhere fails on the path and
 * no file outside the temporary folder is ever opened.
 */
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { Worker } from "node:worker_threads";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { secretsFolder } from "../src/user-secrets.js";

/** A value no real secret looks like. */
const SENTINEL = "SENTINEL_SECRET_302";

/** The built store, which a worker loads as a deck's worker does. */
const STORE = fileURLToPath(new URL("../dist/user-secrets.js", import.meta.url));

/** What the worker found: the store's folder, and the secret only when that folder is under its `HOME`. */
interface Found {
  folder?: string;
  value?: string | null;
  error?: string;
}

/** Run the built store in a worker whose environment is exactly `env`. */
function inWorker(env: Record<string, string>, cwd: string): Promise<Found> {
  const code = `
    const { parentPort, workerData } = require("node:worker_threads");
    import(workerData.store).then(async (store) => {
      try {
        const folder = store.secretsFolder();
        const home = process.env.HOME;
        const under = home !== undefined && home !== "" && folder.startsWith(home + "/");
        const value = under ? (await store.userSecrets.read("sentinelKey")) ?? null : undefined;
        parentPort.postMessage({ folder, value });
      } catch (error) {
        parentPort.postMessage({ error: String(error) });
      }
    });`;
  return new Promise((resolve, reject) => {
    const worker = new Worker(code, { eval: true, env, workerData: { store: STORE, cwd } });
    worker.once("message", (found: Found) => { resolve(found); void worker.terminate(); });
    worker.once("error", reject);
  });
}

let home: string;
const realHome = process.env["HOME"];

beforeEach(async () => {
  home = await mkdtemp(join(tmpdir(), "liquideck-worker-home-"));
});

afterEach(async () => {
  process.env["HOME"] = realHome;
  await rm(home, { recursive: true, force: true });
});

describe("the secret store in a worker started with its own environment", () => {
  it("resolves its folder under that environment's HOME, and reads the sentinel stored there (a worker's os.homedir() is the process's, not its HOME)", async () => {
    await mkdir(join(home, ".config", "liquideck", "secrets"), { recursive: true });
    await writeFile(join(home, ".config", "liquideck", "secrets", "sentinelKey"), `${SENTINEL}\n`);

    const found = await inWorker({ HOME: home }, home);

    expect(found.folder).toBe(join(home, ".config", "liquideck", "secrets"));
    expect(found.value).toBe(SENTINEL);
  });
});

describe("a HOME that names no folder", () => {
  it.each([
    ["empty", ""],
    ["relative", "relative/home"],
  ])("refuses an %s HOME, never resolving a folder relative to the working directory", (_label, value) => {
    process.env["HOME"] = value;
    expect(() => secretsFolder()).toThrow(/HOME/);
  });

  it("refuses a missing HOME rather than falling back to the process's real home folder", () => {
    delete process.env["HOME"];
    expect(() => secretsFolder()).toThrow(/HOME/);
  });

  it("refuses in a worker whose environment has an empty HOME", async () => {
    const found = await inWorker({ HOME: "" }, home);

    expect(found.error).toMatch(/HOME/);
    expect(found.folder).toBeUndefined();
  });
});
