/**
 * The dev run's secrets: the page asks the dev server for each secret its
 * sources declare, and the server reads the user's store. Served here by a
 * real HTTP server on a loopback port, the route answers the page's own
 * requests from a store written for the test, says how to store a secret
 * that is missing, and refuses a request from anywhere else. The dev run's
 * deck, handed the page's store, gives a source the value the store holds.
 * Every value is a sentinel; no real store is read.
 *
 * @see https://developer.mozilla.org/en-US/docs/Web/HTTP/Reference/Headers/Sec-Fetch-Site
 */
import { createServer } from "node:http";
import type { Server } from "node:http";
import type { AddressInfo } from "node:net";
import { STREAM_DECK_PLUS_XL, defineDataButton, defineLayout, defineSource } from "@liquideck/core";
import type { SecretStore } from "@liquideck/core";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { devServerSecrets, secretsRoute } from "../src/dev-secrets.js";
import { createDevSimulator } from "../src/simulator.js";

/** The value the test stores; no real secret looks like it. */
const SENTINEL = "sentinel-c41e-not-a-real-key";

/** A store written for the test, holding only the sentinel under `mactsApiKey`. */
const store: SecretStore = {
  read: (name) => Promise.resolve(name === "mactsApiKey" ? SENTINEL : undefined),
  howToStore: (name) => `Run: liquideck-secrets set ${name}`,
};

let server: Server;
let origin: string;

beforeEach(async () => {
  const route = secretsRoute(store);
  server = createServer((request, response) => {
    route(request, response, () => {
      response.statusCode = 418;
      response.end("not the secrets route");
    });
  });
  await new Promise<void>((resolve) => {
    server.listen(0, "127.0.0.1", resolve);
  });
  origin = `http://127.0.0.1:${String((server.address() as AddressInfo).port)}`;
});

afterEach(async () => {
  vi.restoreAllMocks();
  await new Promise<void>((resolve) => {
    server.close(() => {
      resolve();
    });
  });
});

/** The page's store, asking the server as the page's own script would: the browser marks the request same-origin. */
function pageStore(site = "same-origin"): SecretStore {
  return devServerSecrets((path) => fetch(`${origin}${path}`, { headers: { "Sec-Fetch-Site": site } }));
}

describe("the dev server's secrets route", () => {
  it("hands the page a stored value", async () => {
    await expect(pageStore().read("mactsApiKey")).resolves.toBe(SENTINEL);
  });

  it("says a secret is not stored, and passes on the store's sentence on how to store it", async () => {
    const page = pageStore();
    await expect(page.read("weatherKey")).resolves.toBeUndefined();
    expect(page.howToStore("weatherKey")).toBe("Run: liquideck-secrets set weatherKey");
  });

  it("refuses a request that is not the page's own, and a name that is not a secret's", async () => {
    await expect(pageStore("cross-site").read("mactsApiKey")).rejects.toThrow("The simulator's page alone may ask for a secret.");
    await expect(pageStore("same-site").read("mactsApiKey")).rejects.toThrow("The simulator's page alone may ask for a secret.");
    const unmarked = await fetch(`${origin}/__liquideck/secrets/mactsApiKey`);
    expect(unmarked.status).toBe(403);
    expect(await unmarked.text()).not.toContain(SENTINEL);
    await expect(pageStore().read("../../.ssh/id_ed25519")).rejects.toThrow("is not a secret's name");
  });

  it("leaves every other path to the rest of the dev server", async () => {
    expect((await fetch(`${origin}/`)).status).toBe(418);
  });
});

describe("the dev run's deck", () => {
  it("hands a source the value the user's store holds, through the dev server", async () => {
    vi.spyOn(console, "debug").mockImplementation(() => undefined);
    const handed: string[] = [];
    const tasks = defineSource({
      name: "tasks",
      shape: { pastDue: "integer" },
      secrets: ["mactsApiKey"],
      fetch: ({ secrets }) => {
        handed.push(secrets.mactsApiKey);
        return Promise.resolve({ pastDue: 3 });
      },
    });
    const pastDue = defineDataButton({
      accepts: { pastDue: "integer" },
      render: (data) => ({ type: "text", text: data === undefined ? "…" : String(data.pastDue) }),
    });
    const slot = { row: 0, column: 0 };
    const clock = { now: 0 };
    const simulator = createDevSimulator(
      { layout: defineLayout({ device: STREAM_DECK_PLUS_XL, keys: [{ slot, button: pastDue, source: tasks }] }), now: () => clock.now },
      pageStore(),
    );
    simulator.tick();
    await simulator.settled();
    clock.now = 10;
    simulator.tick();

    expect(handed).toEqual([SENTINEL]);
    expect(simulator.displayed(slot)).toEqual({ type: "text", text: "3" });
  });
});
