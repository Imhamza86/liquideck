/** Push responses belong to one exact request; mounted status cannot answer a different producer attempt. */
import { mkdir, mkdtemp, readdir, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { afterEach, expect, it, vi } from "vitest";

import { buildDeck } from "../../src/live/build-deck.js";
import { PROTOCOL, readJson, writeJson, type PushRequest } from "../../src/live/live-folder.js";
import { pushDeck } from "../../src/live/push.js";
import { useTemporaryHome } from "../temporary-home.js";

// Workers, plugin processes and children started here never see the home folder of whoever runs the tests.
useTemporaryHome();

/** Publish synthetic shell records after request publication, before the producer starts polling. */
const outcomeGate = vi.hoisted<{ publish: (folder: string, request: PushRequest) => Promise<void> }>(() => ({ publish: () => Promise.resolve() }));
vi.mock("node:fs/promises", async importOriginal => {
  const actual = await importOriginal<typeof import("node:fs/promises")>();
  return {
    ...actual,
    async rename(...args: Parameters<typeof actual.rename>) {
      await actual.rename(...args);
      const path = String(args[1]);
      if (path.endsWith("/request.json")) {
        const request = JSON.parse(await actual.readFile(path, "utf8")) as PushRequest;
        await outcomeGate.publish(path.slice(0, -"/request.json".length), request);
      }
    },
  };
});

/** Only disposable projects created by these tests are removed. */
const cleanup: (() => Promise<unknown>)[] = [];
afterEach(async () => {
  outcomeGate.publish = () => Promise.resolve();
  for (const stop of cleanup.splice(0).reverse()) await stop();
});

/** The producer builds real code and recovery artifacts; its shell replies remain controlled data. */
async function project() {
  const temporary = new URL("../../../../temp/", import.meta.url).pathname;
  await mkdir(temporary, { recursive: true });
  const root = await mkdtemp(join(temporary, "request-outcome-"));
  cleanup.push(() => rm(root, { recursive: true, force: true }));
  await writeFile(join(root, "package.json"), JSON.stringify({ name: "Counter", type: "module" }));
  const deckModule = new URL("../../../../fixtures/counter-only/src/deck.ts", import.meta.url).pathname;
  const options = { deckModule, outDir: root, profileName: "Counter", timeoutMs: 100 };
  const built = await buildDeck(options);
  cleanup.push(built.release);
  return { root, built, options };
}

/** A mount may recover after refusal; this deliberately fresh record must never impersonate the request's outcome. */
async function mounted(p: Awaited<ReturnType<typeof project>>, request: PushRequest): Promise<void> {
  await writeJson(join(p.built.folder, "status.json"), { id: request.id, state: "running", protocol: PROTOCOL, profileKey: p.built.profileKey, at: request.at });
}

it.each(["different build", "earlier request", "later request", "stale outcome", "missing outcome", "unsupported outcome"] as const)("does not accept a %s response even when mounted status freshly matches the build", async kind => {
  const p = await project();
  outcomeGate.publish = async (folder, request) => {
    await mounted(p, request);
    if (kind !== "missing outcome") {
      await writeJson(join(folder, "response.json"), {
        id: kind === "different build" ? "f".repeat(64) : request.id,
        requestAt: kind === "earlier request" ? new Date(Date.parse(request.at) - 1).toISOString() : kind === "later request" ? new Date(Date.parse(request.at) + 1).toISOString() : request.at,
        at: kind === "stale outcome" ? new Date(Date.parse(request.at) - 1).toISOString() : request.at,
        state: kind === "unsupported outcome" ? "running" : "refused", reason: "SENTINEL_REQUEST_REFUSAL", protocol: kind === "unsupported outcome" ? 1 : PROTOCOL, profileKey: p.built.profileKey,
      });
    }
  };
  const result = await pushDeck(p.options);
  expect(result.code).toBe(2);
  expect(result.message).toContain("No shell answered");
  expect(result.message).not.toContain('open "');
});

it("returns the exact request's refusal over a later running mount and keeps one bounded response across fresh same-build requests", async () => {
  const p = await project();
  let sequence = 0;
  const requests: PushRequest[] = [];
  outcomeGate.publish = async (folder, request) => {
    requests.push(request);
    sequence += 1;
    await mounted(p, request);
    // The second request sees only its predecessor's response. The third
    // receives fresh success, proving that refusal has no authority over it.
    if (sequence === 2) return;
    await writeJson(join(folder, "response.json"), { id: request.id, requestAt: request.at, at: request.at, state: sequence === 1 ? "refused" : "running", reason: "SENTINEL_REQUEST_REFUSAL", protocol: PROTOCOL, profileKey: p.built.profileKey });
  };
  const refused = await pushDeck(p.options);
  expect(refused.code).toBe(1);
  expect(refused.message).toContain("SENTINEL_REQUEST_REFUSAL");
  expect(refused.message).toContain(`open "${join(p.root, "com.liquideck.plugin.streamDeckPlugin")}"`);
  expect((await pushDeck(p.options)).code).toBe(2);
  expect((await pushDeck(p.options)).code).toBe(0);
  expect(requests).toHaveLength(3);
  expect(new Set(requests.map(request => request.id))).toEqual(new Set([p.built.id]));
  expect((requests[1]?.at ?? "") > (requests[0]?.at ?? "")).toBe(true);
  expect((requests[2]?.at ?? "") > (requests[1]?.at ?? "")).toBe(true);
  expect(await readJson(join(p.built.folder, "response.json"))).toMatchObject({ id: p.built.id, requestAt: requests[2]?.at, at: requests[2]?.at, state: "running" });
  expect((await readdir(p.built.folder)).filter(path => path.startsWith("response"))).toEqual(["response.json"]);
});


it.each(["fresh refusal", "running", "stale", "other build", "current protocol", "not advertised"] as const)("keeps unsupported-peer diagnosis bounded for %s metadata", async kind => {
  const p = await project();
  await writeJson(join(p.built.folder, "status.json"), { id: p.built.id, state: "running", protocol: kind === "not advertised" ? PROTOCOL : 1, profileKey: p.built.profileKey, at: new Date(0).toISOString() });
  outcomeGate.publish = (folder, request) => writeJson(join(folder, "status.json"), {
    id: kind === "other build" ? "f".repeat(64) : request.id,
    state: kind === "running" ? "running" : "refused",
    protocol: kind === "current protocol" ? PROTOCOL : 1,
    profileKey: p.built.profileKey,
    at: kind === "stale" ? new Date(Date.parse(request.at) - 1).toISOString() : request.at,
    reason: "SENTINEL_UNSUPPORTED_PEER",
  });
  const result = await pushDeck(p.options);
  if (kind === "fresh refusal") {
    expect(result.code).toBe(1);
    expect(result.message).toMatch(/protocol.*reinstall/);
    expect(result.message).toContain(`open "${join(p.root, "com.liquideck.plugin.streamDeckPlugin")}"`);
  } else {
    expect(result.code).toBe(2);
    expect(result.message).toContain("No shell answered");
    expect(result.message).not.toContain('open "');
  }
});
