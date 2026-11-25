/** Push responses belong to one exact request; mounted status cannot answer a different producer attempt. */
import { mkdir, mkdtemp, readdir, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { afterEach, expect, it, vi } from "vitest";

import { buildDeck } from "../../src/live/build-deck.js";
import { PROTOCOL, readCurrent, readJson, writeJson, type PushRequest } from "../../src/live/live-folder.js";
import { pushDeck } from "../../src/live/push.js";
import { useTemporaryHome } from "../temporary-home.js";

// Workers, plugin processes and children started here never see the home folder of whoever runs the tests.
useTemporaryHome();

/** Publish synthetic shell records after request publication, before the producer starts polling. */
const outcomeGate = vi.hoisted<{ publish: (folder: string, request: PushRequest) => Promise<void>; selected?: (folder: string) => Promise<void>; read?: () => void }>(() => ({ publish: () => Promise.resolve() }));
vi.mock("node:fs/promises", async importOriginal => {
  const actual = await importOriginal<typeof import("node:fs/promises")>();
  return {
    ...actual,
    async readFile(...args: Parameters<typeof actual.readFile>) {
      if (typeof args[0] === "string" && args[0].endsWith("/response.json")) outcomeGate.read?.();
      return actual.readFile(...args);
    },
    async rename(...args: Parameters<typeof actual.rename>) {
      await actual.rename(...args);
      const path = String(args[1]);
      if (path.endsWith("/request.json")) {
        const request = JSON.parse(await actual.readFile(path, "utf8")) as PushRequest;
        await outcomeGate.publish(path.slice(0, -"/request.json".length), request);
      }
      if (path.endsWith("/current")) await outcomeGate.selected?.(path.slice(0, -"/current".length));
    },
  };
});

/** Only disposable projects created by these tests are removed. */
const cleanup: (() => Promise<unknown>)[] = [];
afterEach(async () => {
  vi.restoreAllMocks();
  outcomeGate.publish = () => Promise.resolve();
  delete outcomeGate.read;
  delete outcomeGate.selected;
  for (const stop of cleanup.splice(0).reverse()) await stop();
});

it("reports an overlapping push as busy while the first producer has not read its answer", async () => {
  const p = await project();
  let release!: () => void;
  let published!: () => void;
  const held = new Promise<void>(resolve => { release = resolve; });
  const ready = new Promise<void>(resolve => { published = resolve; });
  outcomeGate.selected = async folder => {
    const request = await readJson<PushRequest>(join(folder, "request.json"));
    if (request === undefined) throw new Error("Selection must have a request.");
    await writeJson(join(folder, "response.json"), { id: request.id, requestId: request.requestId, at: request.at, state: "running", protocol: PROTOCOL, profileKey: p.built.profileKey });
    published(); await held;
  };
  const first = pushDeck({ ...p.options, timeoutMs: 500 });
  try {
    await ready;
    const second = await pushDeck(p.options);
    expect(second.code).toBe(1);
    expect(second.message).toMatch(/busy/i);
  } finally { release(); }
  expect((await first).code).toBe(0);
});

it("honours the timeout when the wall clock moves backwards during polling", async () => {
  const p = await project();
  const realNow = Date.now.bind(Date);
  let rollback = false;
  vi.spyOn(Date, "now").mockImplementation(() => realNow() - (rollback ? 60_000 : 0));
  let restore: ReturnType<typeof setTimeout> | undefined;
  let started = 0;
  outcomeGate.read = () => {
    if (restore !== undefined) return;
    started = performance.now();
    rollback = true;
    restore = setTimeout(() => { rollback = false; }, 400);
  };
  try {
    expect((await pushDeck(p.options)).code).toBe(2);
    expect(performance.now() - started).toBeLessThan(350);
  } finally { clearTimeout(restore); }
});

it("accepts its matching response when the shell's wall clock moves backwards", async () => {
  const p = await project();
  outcomeGate.publish = (folder, request) => writeJson(join(folder, "response.json"), {
    id: request.id, requestId: request.requestId, at: new Date(0).toISOString(),
    state: "running", protocol: PROTOCOL, profileKey: p.built.profileKey,
  });
  expect((await pushDeck(p.options)).code).toBe(0);
});

it("waits for an answer while its controlled monotonic clock is paused", async () => {
  const p = await project();
  const ready = Promise.withResolvers<PushRequest>();
  vi.useFakeTimers({ toFake: ["performance"] });
  outcomeGate.selected = async folder => {
    const request = await readJson<PushRequest>(join(folder, "request.json"));
    if (request === undefined) throw new Error("Selection must have a request.");
    ready.resolve(request);
  };
  try {
    const pushing = pushDeck(p.options);
    const request = await ready.promise;
    await new Promise(resolve => setTimeout(resolve, 250));
    await writeJson(join(p.built.folder, "response.json"), {
      id: request.id, requestId: request.requestId, at: request.at,
      state: "running", protocol: PROTOCOL, profileKey: p.built.profileKey,
    });
    expect((await pushing).code).toBe(0);
  } finally { vi.useRealTimers(); }
});

it("makes the request visible before selecting a new build", async () => {
  const p = await project();
  let selectedAtRequest: string | undefined;
  outcomeGate.publish = async (folder, request) => {
    selectedAtRequest = await readCurrent(folder);
    await writeJson(join(folder, "response.json"), { id: request.id, requestId: request.requestId, at: request.at, state: "running", protocol: PROTOCOL, profileKey: p.built.profileKey });
  };
  expect((await pushDeck(p.options)).code).toBe(0);
  expect(selectedAtRequest).toBeUndefined();
  expect(await readCurrent(p.built.folder)).toBe(p.built.id);
});

it("returns an already published response when selection finishes after the budget", async () => {
  const p = await project();
  outcomeGate.selected = async folder => {
    const request = await readJson<PushRequest>(join(folder, "request.json"));
    if (request === undefined) throw new Error("Selection must have a request.");
    await writeJson(join(folder, "response.json"), { id: request.id, requestId: request.requestId, at: request.at, state: "running", protocol: PROTOCOL, profileKey: p.built.profileKey });
    await new Promise(resolve => setTimeout(resolve, 150));
  };
  expect((await pushDeck(p.options)).code).toBe(0);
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

it.each(["different build", "different request", "missing outcome", "unsupported outcome"] as const)("does not accept a %s response even when mounted status freshly matches the build", async kind => {
  const p = await project();
  outcomeGate.publish = async (folder, request) => {
    await mounted(p, request);
    if (kind !== "missing outcome") {
      await writeJson(join(folder, "response.json"), {
        id: kind === "different build" ? "f".repeat(64) : request.id,
        requestId: kind === "different request" ? "another-request" : request.requestId,
        at: request.at,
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
    await writeJson(join(folder, "response.json"), { id: request.id, requestId: request.requestId, at: request.at, state: sequence === 1 ? "refused" : "running", reason: "SENTINEL_REQUEST_REFUSAL", protocol: PROTOCOL, profileKey: p.built.profileKey });
  };
  const refused = await pushDeck(p.options);
  expect(refused.code).toBe(1);
  expect(refused.message).toContain("SENTINEL_REQUEST_REFUSAL");
  expect(refused.message).toContain(`open "${join(p.root, "com.liquideck.plugin.streamDeckPlugin")}"`);
  expect((await pushDeck(p.options)).code).toBe(2);
  expect((await pushDeck(p.options)).code).toBe(0);
  expect(requests).toHaveLength(3);
  expect(new Set(requests.map(request => request.id))).toEqual(new Set([p.built.id]));
  expect(new Set(requests.map(request => request.requestId)).size).toBe(3);
  expect(await readJson(join(p.built.folder, "response.json"))).toMatchObject({ id: p.built.id, requestId: requests[2]?.requestId, at: requests[2]?.at, state: "running" });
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
