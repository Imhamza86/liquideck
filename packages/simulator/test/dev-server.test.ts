/**
 * The dev server keeps a secret's value off the network and off the disk.
 * Started as the `liquideck-simulator` command starts it, for a deck in a
 * temporary project and with a store written for the test, it listens on
 * the loopback interface only. The page, its bootstrap and the deck are
 * served and the page's request for the secret is answered, and then
 * neither anything the server served but that answer nor any file it
 * wrote holds the value: not under the temporary project, the page's
 * directory or Vite's cache. A page on another host name that resolves
 * to this machine (DNS rebinding) is same-origin to the browser, so its
 * request carries `Sec-Fetch-Site: same-origin`; the server refuses it by
 * its `Host` before the secrets route sees it. The value is a sentinel made
 * for this run.
 *
 * @see https://vite.dev/guide/api-javascript#createserver
 * @see https://vite.dev/config/server-options#server-allowedhosts
 */
import { randomUUID } from "node:crypto";
import { get } from "node:http";
import { mkdtemp, readFile, readdir, rm, unlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { AddressInfo } from "node:net";
import type { SecretStore } from "@liquideck/core";
import { describe, expect, it } from "vitest";

import { startDevServer } from "../src/dev-server.js";
import { withTemporaryProject } from "./temporary-project.js";

/** A value no file can already hold. */
const SENTINEL = `sentinel-${randomUUID()}`;

/** A store written for the test, holding the sentinel under `mactsApiKey`. */
const store: SecretStore = {
  read: (name) => Promise.resolve(name === "mactsApiKey" ? SENTINEL : undefined),
  howToStore: () => "",
};

/** Every file under a directory, if it exists. */
async function filesUnder(dir: string): Promise<string[]> {
  try {
    const entries = await readdir(dir, { recursive: true, withFileTypes: true });
    return entries.filter((entry) => entry.isFile()).map((entry) => join(entry.parentPath, entry.name));
  } catch {
    return [];
  }
}

/** Finds files holding the sentinel, so every surviving file is checked. */
async function filesHoldingSentinel(files: string[], read: (file: string, encoding: "utf8") => Promise<string> = readFile): Promise<string[]> {
  const holding: string[] = [];
  for (const file of files) {
    let contents: string;
    try {
      contents = await read(file, "utf8");
    } catch (error) {
      // Vite may replace a cache file after it was listed; only an absent file needs no check.
      if ((error as NodeJS.ErrnoException).code === "ENOENT") continue;
      throw error;
    }
    if (contents.includes(SENTINEL)) {
      holding.push(file);
    }
  }
  return holding;
}

/**
 * A GET sent with headers a browser sets itself, `Host` among them, which
 * `fetch` will not let a caller choose.
 */
function getAs(address: AddressInfo, path: string, headers: Readonly<Record<string, string>>): Promise<{ status: number | undefined; body: string }> {
  return new Promise((resolve, reject) => {
    const request = get({ host: address.address, port: address.port, path, headers }, (response) => {
      let body = "";
      response.on("data", (chunk: Buffer) => (body += chunk.toString()));
      response.on("end", () => {
        resolve({ status: response.statusCode, body });
      });
    });
    request.on("error", reject);
  });
}

describe("the written-file secret check", () => {
  it("ignores a file removed after listing and checks a surviving file", async () => {
    const dir = await mkdtemp(join(tmpdir(), "liquideck-scan-"));
    try {
      const removed = join(dir, "removed");
      const survivor = join(dir, "survivor");
      await writeFile(removed, "ordinary");
      await writeFile(survivor, "ordinary");
      const listed = await filesUnder(dir);
      await unlink(removed);
      expect(await filesHoldingSentinel([removed, ...listed.filter((file) => file !== removed)])).toEqual([]);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });

  it("still finds a sentinel in a surviving file after a listed file disappears", async () => {
    const dir = await mkdtemp(join(tmpdir(), "liquideck-scan-"));
    try {
      const removed = join(dir, "removed");
      const survivor = join(dir, "survivor");
      await writeFile(removed, "ordinary");
      await writeFile(survivor, SENTINEL);
      const listed = await filesUnder(dir);
      await unlink(removed);
      expect(await filesHoldingSentinel([removed, ...listed.filter((file) => file !== removed)])).toEqual([survivor]);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });

  it("propagates other read errors after a listed file disappears", async () => {
    const dir = await mkdtemp(join(tmpdir(), "liquideck-scan-"));
    try {
      const removed = join(dir, "removed");
      const survivor = join(dir, "survivor");
      await writeFile(removed, "ordinary");
      await writeFile(survivor, "ordinary");
      const listed = await filesUnder(dir);
      await unlink(removed);
      const denied = Object.assign(new Error("read denied"), { code: "EACCES" });
      const read = async (file: string, encoding: "utf8"): Promise<string> => {
        if (file === survivor) throw denied;
        return readFile(file, encoding);
      };
      await expect(filesHoldingSentinel([removed, ...listed.filter((file) => file !== removed)], read)).rejects.toBe(denied);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });
});

describe("the dev server", () => {
  it("listens on loopback only and writes no secret's value into anything it serves or stores", async () => {
    await withTemporaryProject(async (project) => {
      const deckModule = join(project, "deck.ts");
      await writeFile(deckModule, "export default { kind: \"deck\" };\n");
      const server = await startDevServer({ deckModule, secretStore: store, open: false, port: 0 });
      const served: string[] = [];
      try {
        const address = server.httpServer?.address() as AddressInfo;
        expect(["127.0.0.1", "::1"]).toContain(address.address);
        const origin = `http://localhost:${String(address.port)}`;

        for (const path of ["/", "/main.js", "/@id/liquideck:deck"]) {
          const response = await fetch(`${origin}${path}`);
          expect(response.status, path).toBe(200);
          served.push(await response.text());
        }
        const secret = await fetch(`${origin}/__liquideck/secrets/mactsApiKey`, { headers: { "Sec-Fetch-Site": "same-origin" } });
        expect(await secret.text()).toBe(SENTINEL);
      } finally {
        await server.close();
      }

      const written = [...(await filesUnder(project)), ...(await filesUnder(server.config.root)), ...(await filesUnder(server.config.cacheDir))];
      const holding = await filesHoldingSentinel(written);
      expect(served.join("\n")).not.toContain(SENTINEL);
      expect(holding).toEqual([]);
    });
  });

  it("refuses a request for a secret from a page on another host name, though the browser marks it same-origin", async () => {
    await withTemporaryProject(async (project) => {
      const deckModule = join(project, "deck.ts");
      await writeFile(deckModule, "export default { kind: \"deck\" };\n");
      const server = await startDevServer({ deckModule, secretStore: store, open: false, port: 0 });
      try {
        const address = server.httpServer?.address() as AddressInfo;
        const port = String(address.port);
        const rebound = await getAs(address, "/__liquideck/secrets/mactsApiKey", {
          Host: `attacker.example:${port}`,
          "Sec-Fetch-Site": "same-origin",
        });
        expect(rebound.status).toBe(403);
        expect(rebound.body).not.toContain(SENTINEL);

        const page = await getAs(address, "/__liquideck/secrets/mactsApiKey", { Host: `localhost:${port}`, "Sec-Fetch-Site": "same-origin" });
        expect(page).toEqual({ status: 200, body: SENTINEL });
      } finally {
        await server.close();
      }
    });
  });
});
