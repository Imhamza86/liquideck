/**
 * The dev server keeps a secret's value off the network and off the disk.
 * Started as the `liquideck-simulator` command starts it, for a layout in a
 * temporary project and with a store written for the test, it listens on
 * the loopback interface only. The page, its bootstrap and the layout are
 * served and the page's request for the secret is answered, and then
 * neither anything the server served but that answer nor any file it
 * wrote holds the value: not under the temporary project, the page's
 * directory or Vite's cache. The value is a sentinel made for this run.
 *
 * @see https://vite.dev/guide/api-javascript#createserver
 */
import { randomUUID } from "node:crypto";
import { mkdtemp, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { AddressInfo } from "node:net";
import type { SecretStore } from "@liquideck/core";
import { describe, expect, it } from "vitest";

import { startDevServer } from "../src/dev-server.js";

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

describe("the dev server", () => {
  it("listens on loopback only and writes no secret's value into anything it serves or stores", async () => {
    const project = await mkdtemp(join(tmpdir(), "liquideck-dev-"));
    const layoutModule = join(project, "layout.ts");
    await writeFile(layoutModule, "export default { device: 13, keys: [] };\n");
    const server = await startDevServer({ layoutModule, secrets: store, open: false, port: 0 });
    const served: string[] = [];
    try {
      const address = server.httpServer?.address() as AddressInfo;
      expect(["127.0.0.1", "::1"]).toContain(address.address);
      const origin = `http://localhost:${String(address.port)}`;

      for (const path of ["/", "/main.js", "/@id/liquideck:layout"]) {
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
    const holding: string[] = [];
    for (const file of written) {
      if ((await readFile(file, "utf8")).includes(SENTINEL)) {
        holding.push(file);
      }
    }
    await rm(project, { recursive: true, force: true });
    expect(served.join("\n")).not.toContain(SENTINEL);
    expect(holding).toEqual([]);
  });
});
