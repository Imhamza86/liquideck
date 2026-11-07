/**
 * Retirement through native workers and the real folder watcher: a committed
 * successor stays usable while old action executions settle. Controlled worker
 * messages supply deferred outcomes; worker exit proves disposal. A fake shell
 * clock fixes the grace deadline without replacing worker execution or the SDK
 * seam's outcome barriers.
 */
import { mkdir, mkdtemp, rm, symlink, writeFile } from "node:fs/promises";
import { join } from "node:path";
import type { Worker, WorkerOptions } from "node:worker_threads";
import type { AppListeners, SlotAppearance, StreamDeckApp } from "@liquideck/stream-deck-app";
import { afterEach, expect, it, vi } from "vitest";

import { buildDeck } from "../../src/live/build-deck.js";
import { PROTOCOL, readCurrent, readStatus, writeCurrent, writeJson } from "../../src/live/live-folder.js";
import { startShell } from "../../src/live/shell.js";

/** Captured port traffic is diagnostic data; lifecycle assertions also await the native exit event. */
interface Observation {
  readonly worker: Worker;
  readonly received: unknown[];
  readonly sent: { readonly value: unknown; readonly at: number }[];
  readonly exit: Promise<number>;
  exited: boolean;
  terminatedAt: number | undefined;
}

/** Observe, rather than replace, native workers. Describing workers retain their normal ownership in buildDeck. */
const observations = vi.hoisted<{ readonly workers: Observation[] }>(() => ({ workers: [] }));
vi.mock("node:worker_threads", async importOriginal => {
  const native = await importOriginal<typeof import("node:worker_threads")>();
  return {
    ...native,
    Worker: class extends native.Worker {
      /** Only deck runtime workers are observed; the constructor still starts the native thread. */
      private readonly observation: Observation | undefined;
      constructor(path: string | URL, options?: WorkerOptions) {
        super(path, options);
        if (!String(path).endsWith("worker.js")) return;
        const closed = Promise.withResolvers<number>();
        const observation: Observation = { worker: this, received: [], sent: [], exit: closed.promise, exited: false, terminatedAt: undefined };
        this.observation = observation;
        observations.workers.push(observation);
        this.on("message", (value: unknown) => { observation.received.push(value); });
        this.once("exit", code => { observation.exited = true; closed.resolve(code); });
      }
      /** FIFO delivery remains native; timestamps name the shell's controlled clock. */
      override postMessage(value: unknown): void {
        this.observation?.sent.push({ value, at: Date.now() });
        super.postMessage(value);
      }
      /** Native termination and its exit event prove resource reclamation, including leaked timers. */
      override terminate(): Promise<number> {
        if (this.observation !== undefined) this.observation.terminatedAt = Date.now();
        return super.terminate();
      }
    },
  };
});

/** Outcome polling keeps its native timer even while the shell's grace clock is frozen. */
const nativeTimer = setTimeout;
const cleanup: (() => Promise<unknown>)[] = [];
afterEach(async () => {
  vi.useRealTimers();
  // A failed test may still have a deliberately blocked native thread and a
  // discarded fake stop timer. Exit first releases every owned shell barrier;
  // the assertions above have already required normal lifecycle disposal.
  for (const observed of observations.workers) await observed.worker.terminate();
  for (const dispose of cleanup.splice(0).reverse()) await dispose();
  observations.workers.splice(0);
});

/** Poll only for observable I/O completion, with a real upper bound independent of the fake grace clock. */
async function until(assertion: () => void | Promise<void>): Promise<void> {
  const deadline = performance.now() + 2_000;
  for (;;) {
    try { await assertion(); return; }
    catch (error) {
      if (performance.now() >= deadline) throw error;
      await new Promise<void>(resolve => { nativeTimer(resolve, 1); });
    }
  }
}

/** Wire records are treated as untrusted data, including deliberate stale and malformed reports. */
function record(value: unknown): value is { readonly type?: unknown; readonly line?: unknown } {
  return typeof value === "object" && value !== null;
}

/** Logs are side effects of the real action, not predictions from the count implementation. */
function lines(observed: Observation): string[] {
  return observed.received.filter(record).filter(value => value.type === "log" && typeof value.line === "string").map(value => String(value.line));
}

/** One fresh report request is the ordered barrier behind all previously forwarded inputs. */
function queries(observed: Observation): readonly { readonly value: unknown; readonly at: number }[] {
  return observed.sent.filter(({ value }) => record(value) && value.type === "openRuns");
}

/** Decode what the SDK seam actually received, without snapshots or hardware. */
function text(image: string | undefined): string {
  return Buffer.from(image?.split(",")[1] ?? "", "base64").toString("utf8");
}

/** Each generated project has explicit, controllable actions and no app or credential access. */
function deckSource(label: string, kind: "gated" | "serial" | "exclusive" | "idle" | "expected" = "gated", report: "normal" | "missing" | "malformed" | "stale" = "normal"): string {
  return `
    import { parentPort } from 'node:worker_threads';
    import { action, at, defineActions, defineDeck, defineFeed, defineSource, key, page, state } from '@liquideck/core';
    const label = ${JSON.stringify(label)};
    const gates = new Map();
    const source = defineSource({ name: 'sentinel-source', shape: { n: 'integer' }, fetch: () => new Promise(() => {}) });
    const feed = defineFeed({ name: 'sentinel-feed', shape: { n: 'integer' }, keep: 1, connect: ({signal}) => new Promise(resolve => {
      signal.addEventListener('abort', () => { console.info('FEED_CLOSED'); resolve(); }, {once:true});
    }) });
    ${report === "normal" ? "" : `
      const originalPost = parentPort.postMessage.bind(parentPort);
      parentPort.postMessage = message => {
        if (message.type !== 'openRuns') return originalPost(message);
        ${report === "missing" ? "return;" : report === "malformed" ? "return originalPost({...message, count: undefined});" : "return originalPost({...message, id: message.id - 1, count: 0});"}
      };
    `}
    parentPort.on('message', message => {
      if (message.test === 'finish') gates.get(message.id)?.(message.outcome);
      if (message.test === 'crash') process.exit(17);
      if (message.test === 'block') { console.info('BLOCKED'); Atomics.wait(new Int32Array(message.buffer), 0, 0); }
      if (message.test === 'leak') { setInterval(() => console.info('LEAK_TICK'), 10); }
      if (message.test === 'output') {
        parentPort.postMessage({type:'command',id:987654,method:'setKeyImage',args:['key','OBSOLETE_OLD_IMAGE']});
        parentPort.postMessage({type:'command',id:987655,method:'showDevicePage',args:['sentinel',0]});
      }
      if (message.type === 'reply' && (message.id === 987654 || message.id === 987655)) console.info('OLD_OUTPUT_ACK:' + message.id);
    });
    const count = state({initial:0, on:{add:n => n + 1}});
    let nextId = 0;
    const { write } = defineActions(${kind === "exclusive" ? "{exclusive:true}," : ""} {
      write: action(async (id, {signal}) => {
        console.info('START:' + id);
        signal.addEventListener('abort', () => console.info('ABORT:' + id), {once:true});
        ${kind === "expected" ? "console.info('DONE:' + id); return;" : `
          const outcome = await new Promise(resolve => gates.set(id, resolve));
          console.info('DONE:' + id + ':' + outcome);
          if (outcome === 'reject') throw new Error('SENTINEL_REJECTION');
          ${kind === "serial" ? "if (id === 0) return write(1);" : ""}
          return count.add();
        `}
      }${kind === "expected" ? ", {expect: () => source.patch(() => ({n:1}))}" : ""})
    });
    export default defineDeck({device:13, pages:[page('Home', [at(0,0,key({
      read:view => ({n:view.state(count), source:view.data(source), feed:view.data(feed)}),
      show:({n}) => ({type:'text',x:20,y:20,children:[label + n]}),
      tap:() => [count.add()${kind === "idle" ? "" : ", write(nextId++)"}]
    }))])]});
  `;
}

/** Install only on a recording seam; build and watcher execution remain the real consumed implementation. */
async function installed(kind: Parameters<typeof deckSource>[1] = "gated", report: Parameters<typeof deckSource>[2] = "normal") {
  const temporary = new URL("../../../../temp/", import.meta.url).pathname;
  await mkdir(temporary, { recursive: true });
  const root = await mkdtemp(join(temporary, "settling-"));
  cleanup.push(() => rm(root, { recursive: true, force: true }));
  await mkdir(join(root, "home"));
  const fixture = new URL("../../../../fixtures/counter-only/node_modules", import.meta.url).pathname;
  await symlink(fixture, join(root, "node_modules"), "dir");
  await writeFile(join(root, "package.json"), JSON.stringify({ name: "Sentinel", type: "module" }));
  const module = join(root, "deck.ts");
  const outDir = join(root, "out");
  await writeFile(module, deckSource("OLD", kind, report));
  const original = await buildDeck({ deckModule: module, outDir, profileName: "Sentinel" });
  await writeCurrent(original.folder, original.id);
  const images: string[] = [];
  const logs: string[] = [];
  const pages: number[] = [];
  const alerts: string[] = [];
  let events: AppListeners | undefined;
  let onImage: (image: string) => Promise<void> = () => Promise.resolve();
  const app: StreamDeckApp = {
    listen(next) { events = next; },
    setKeyImage(_slot, image) { images.push(image); return onImage(image); },
    setSliceImage() { return Promise.resolve(); },
    showDevicePage(_device, index) { pages.push(index); return Promise.resolve(); },
    alertSlot(slot) { alerts.push(slot); return Promise.resolve(); },
  };
  const shell = await startShell(app, { folder: original.folder, profileKey: original.profileKey, env: { HOME: join(root, "home"), PATH: "/usr/bin:/bin:/usr/sbin:/sbin" }, log: line => { logs.push(line); } });
  cleanup.push(() => shell.stop());
  const listeners = events;
  const old = observations.workers.at(-1);
  if (listeners === undefined || old === undefined) throw new Error("The installed shell must own its worker and listeners.");
  const slot: SlotAppearance = { slot: "key", kind: "key", deviceId: "sentinel", coordinates: { row: 0, column: 0 }, pageIndex: 0 };
  listeners.slotAppeared(slot);
  await until(() => { expect(text(images.at(-1))).toContain("OLD0"); });
  return {
    root, module, outDir, original, old, shell, listeners, slot, images, logs, pages, alerts,
    tap() { listeners.keyDown(slot.slot); listeners.keyUp(slot.slot); },
    onImage(callback: (image: string) => Promise<void>) { onImage = callback; },
    async candidate(label = "NEW") {
      await writeFile(module, deckSource(label, "idle"));
      return buildDeck({ deckModule: module, outDir, profileName: "Sentinel" });
    },
    async select(id: string) {
      await writeCurrent(original.folder, id);
      await until(async () => { const status = await readStatus(original.folder); expect(status?.id).toBe(id); expect(status?.state).toBe("running"); });
    },
  };
}

it.each(["resolve", "reject"] as const)("lets a detached execution %s naturally, keeps the successor usable, and disposes the real old worker", async outcome => {
  const p = await installed();
  p.tap();
  await until(() => { expect(lines(p.old)).toContain("START:0"); });
  const candidate = await p.candidate();
  await p.select(candidate.id);
  p.tap();
  await until(() => { expect(text(p.images.at(-1))).toContain("NEW1"); });
  const currentImages = [...p.images];
  p.old.worker.postMessage({ test: "output" });
  await until(() => { expect(lines(p.old)).toContain("OLD_OUTPUT_ACK:987654"); expect(lines(p.old)).toContain("OLD_OUTPUT_ACK:987655"); });
  expect(p.images).toEqual(currentImages);
  expect(lines(p.old)).not.toContain("ABORT:0");
  expect(lines(p.old).filter(line => line.startsWith("START:"))).toEqual(["START:0"]);
  p.old.worker.postMessage({ test: "finish", id: 0, outcome });
  await p.old.exit;
  expect(lines(p.old)).toContain(`DONE:0:${outcome}`);
  expect(lines(p.old)).not.toContain("ABORT:0");
  expect(p.old.worker.threadId).toBe(-1);
  expect(p.images.filter(image => text(image).includes("OLD"))).toHaveLength(2);
  expect(p.pages).toEqual([]);
  const later = await p.candidate("LATER");
  await p.select(later.id);
  expect(text(p.images.at(-1))).toContain("LATER0");
});

it.each(["serial", "gated", "exclusive"] as const)("waits for real %s executions, including superseded abort-ignoring work, until actual settlement", async kind => {
  const p = await installed(kind);
  p.tap();
  await until(() => { expect(lines(p.old)).toContain("START:0"); });
  if (kind !== "serial") {
    p.tap();
    await until(() => { expect(lines(p.old)).toContain("START:1"); });
  }
  if (kind === "exclusive") {
    expect(lines(p.old)).toContain("ABORT:0");
    p.old.worker.postMessage({ test: "finish", id: 1, outcome: "resolve" });
    await until(() => { expect(lines(p.old)).toContain("DONE:1:resolve"); });
  }
  const candidate = await p.candidate();
  await p.select(candidate.id);
  await until(() => { expect(queries(p.old).length).toBeGreaterThan(0); });
  expect(p.old.exited).toBe(false);
  p.old.worker.postMessage({ test: "finish", id: 0, outcome: "resolve" });
  if (kind === "serial") await until(() => { expect(lines(p.old)).toContain("START:1"); });
  if (kind !== "exclusive") {
    await until(() => { expect(lines(p.old)).toContain("DONE:0:resolve"); });
    expect(p.old.exited).toBe(false);
    p.old.worker.postMessage({ test: "finish", id: 1, outcome: "reject" });
  }
  await p.old.exit;
  expect(p.old.worker.threadId).toBe(-1);
  expect(lines(p.old)).toContain("DONE:0:resolve");
  expect(lines(p.old)).not.toContain("ABORT:1");
  expect(text(p.images.at(-1))).toContain("NEW0");
});

it.each(["responsive", "unresponsive"] as const)("keeps %s hung work until exactly the one-second grace bound, then owns stop and native termination", async response => {
  const p = await installed();
  p.tap();
  await until(() => { expect(lines(p.old)).toContain("START:0"); });
  const candidate = await p.candidate();
  if (response === "unresponsive") {
    p.old.worker.postMessage({ test: "block", buffer: new SharedArrayBuffer(4) });
    await until(() => { expect(lines(p.old)).toContain("BLOCKED"); });
  }
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "Date"] });
  await p.select(candidate.id);
  await until(() => { expect(queries(p.old).length).toBeGreaterThan(0); });
  const start = queries(p.old)[0]?.at;
  if (start === undefined) throw new Error("Retirement must obtain a fresh report.");
  await vi.advanceTimersByTimeAsync(999);
  expect(p.old.exited).toBe(false);
  expect(p.old.sent.filter(({ value }) => record(value) && value.type === "stop")).toEqual([]);
  await vi.advanceTimersByTimeAsync(1);
  await until(() => { expect(p.old.sent.filter(({ value }) => record(value) && value.type === "stop")).toHaveLength(1); });
  const stop = p.old.sent.find(({ value }) => record(value) && value.type === "stop");
  expect(stop?.at).toBe(start + 1_000);
  if (response === "unresponsive") await vi.advanceTimersByTimeAsync(250);
  await p.old.exit;
  expect(p.old.terminatedAt).toBe(start + (response === "unresponsive" ? 1_250 : 1_000));
  expect(p.old.worker.threadId).toBe(-1);
  expect(lines(p.old).some(line => line.startsWith("DONE:"))).toBe(false);
  vi.useRealTimers();
});

it.each(["idle", "expected"] as const)("adds no grace delay for an %s predecessor with pending sources, a feed and a leaked timer", async kind => {
  const p = await installed(kind);
  if (kind === "expected") { p.tap(); await until(() => { expect(lines(p.old)).toContain("DONE:0"); }); }
  p.old.worker.postMessage({ test: "leak" });
  await until(() => { expect(lines(p.old)).toContain("LEAK_TICK"); });
  const candidate = await p.candidate();
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "Date"] });
  const at = Date.now();
  await p.select(candidate.id);
  await p.old.exit;
  expect(p.old.terminatedAt).toBe(at);
  expect(p.old.worker.threadId).toBe(-1);
  expect(lines(p.old)).toContain("FEED_CLOSED");
  expect(queries(p.old).length).toBeGreaterThan(0);
  vi.useRealTimers();
});

it("does not restart the grace when an execution starts its serial successor just before the deadline", async () => {
  const p = await installed("serial");
  p.tap();
  await until(() => { expect(lines(p.old)).toContain("START:0"); });
  const candidate = await p.candidate();
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "Date"] });
  await p.select(candidate.id);
  await until(() => { expect(queries(p.old).length).toBeGreaterThan(0); });
  const at = Date.now();
  await vi.advanceTimersByTimeAsync(999);
  p.old.worker.postMessage({ test: "finish", id: 0, outcome: "resolve" });
  await until(() => { expect(lines(p.old)).toContain("START:1"); });
  expect(p.old.exited).toBe(false);
  expect(lines(p.old)).not.toContain("ABORT:1");
  await vi.advanceTimersByTimeAsync(1);
  await p.old.exit;
  expect(p.old.terminatedAt).toBe(at + 1_000);
  expect(lines(p.old)).toContain("ABORT:1");
  expect(lines(p.old)).not.toContain("ABORT:0");
  expect(p.old.worker.threadId).toBe(-1);
  vi.useRealTimers();
});

it.each(["missing", "malformed", "stale"] as const)("never treats a %s run report as zero", async report => {
  const p = await installed("idle", report);
  const candidate = await p.candidate();
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "Date"] });
  await p.select(candidate.id);
  await until(() => { expect(queries(p.old).length).toBeGreaterThan(0); });
  const at = Date.now();
  await vi.advanceTimersByTimeAsync(999);
  expect(p.old.exited).toBe(false);
  expect(p.old.terminatedAt).toBeUndefined();
  await vi.advanceTimersByTimeAsync(1);
  await p.old.exit;
  expect(p.old.terminatedAt).toBe(at + 1_000);
  vi.useRealTimers();
});

it("ignores unsolicited incomplete run reports while active and after disposal", async () => {
  const p = await installed("idle");
  // An uncorrelated packet cannot authorize retirement or disrupt current
  // input, including when both its id and the pending query are absent.
  expect(() => p.old.worker.emit("message", { type: "openRuns", count: 0 })).not.toThrow();
  p.tap();
  await until(() => { expect(text(p.images.at(-1))).toContain("OLD1"); });
  const candidate = await p.candidate();
  await p.select(candidate.id);
  await p.old.exit;
  expect(() => p.old.worker.emit("message", { type: "openRuns", count: 0 })).not.toThrow();
  p.tap();
  await until(() => { expect(text(p.images.at(-1))).toContain("NEW1"); });
  expect(p.old.worker.threadId).toBe(-1);
});

it("takes a fresh ordered report behind queued old input, rather than a cached or stale zero", async () => {
  const p = await installed();
  const candidate = await p.candidate();
  const buffer = new SharedArrayBuffer(4);
  const blocking = new Int32Array(buffer);
  p.old.worker.postMessage({ test: "block", buffer });
  await until(() => { expect(lines(p.old)).toContain("BLOCKED"); });
  p.tap();
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "Date"] });
  await p.select(candidate.id);
  await until(() => { expect(queries(p.old).length).toBeGreaterThan(0); });
  // Inject a preceding query's stale reply while native FIFO input is still
  // blocked. Its zero cannot stand in for the retirement query's answer.
  p.old.worker.emit("message", { type: "openRuns", id: 0, count: 0 });
  await vi.advanceTimersByTimeAsync(100);
  expect(p.old.exited).toBe(false);
  Atomics.store(blocking, 0, 1); Atomics.notify(blocking, 0);
  await until(() => { expect(lines(p.old)).toContain("START:0"); });
  expect(lines(p.old)).not.toContain("ABORT:0");
  p.old.worker.postMessage({ test: "finish", id: 0, outcome: "resolve" });
  await until(() => { expect(lines(p.old)).toContain("DONE:0:resolve"); });
  await vi.advanceTimersByTimeAsync(10);
  await p.old.exit;
  expect(lines(p.old)).not.toContain("ABORT:0");
  expect(text(p.images.at(-1))).toContain("NEW0");
  vi.useRealTimers();
});

it.each(["shutdown", "crash"] as const)("owns both workers when %s interrupts a drain, and does not wait out the grace", async interruption => {
  const p = await installed();
  p.tap();
  await until(() => { expect(lines(p.old)).toContain("START:0"); });
  const candidate = await p.candidate();
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "Date"] });
  await p.select(candidate.id);
  await until(() => { expect(queries(p.old).length).toBeGreaterThan(0); });
  const current = observations.workers.at(-1);
  if (current === undefined || current === p.old) throw new Error("The replacement must own a fresh native worker.");
  const at = Date.now();
  if (interruption === "shutdown") { await p.shell.stop(); await current.exit; expect(current.worker.threadId).toBe(-1); }
  else { p.old.worker.postMessage({ test: "crash" }); }
  await p.old.exit;
  expect(Date.now()).toBe(at);
  expect(p.old.worker.threadId).toBe(-1);
  vi.useRealTimers();
  if (interruption === "crash") {
    const later = await p.candidate("RECOVERED");
    await p.select(later.id);
    expect(text(p.images.at(-1))).toContain("RECOVERED0");
  }
});

it("refuses an incompatible fixed shell contract without retiring the old execution or changing its images", async () => {
  expect(PROTOCOL).toBe(3);
  const p = await installed();
  p.tap();
  await until(() => { expect(lines(p.old)).toContain("START:0"); });
  await until(() => { expect(text(p.images.at(-1))).toContain("OLD1"); });
  const images = [...p.images];
  const candidate = await p.candidate();
  await writeJson(join(candidate.folder, candidate.id, "build.json"), { protocol: 2, profileKey: candidate.profileKey });
  await writeCurrent(candidate.folder, candidate.id);
  await until(async () => { const status = await readStatus(candidate.folder); expect(status?.id).toBe(candidate.id); expect(status?.state).toBe("refused"); });
  expect(await readCurrent(candidate.folder)).toBe(p.original.id);
  expect(p.images).toEqual(images);
  expect(queries(p.old)).toEqual([]);
  expect(p.old.exited).toBe(false);
  expect(lines(p.old)).not.toContain("ABORT:0");
  p.old.worker.postMessage({ test: "finish", id: 0, outcome: "resolve" });
  await until(() => { expect(lines(p.old)).toContain("DONE:0:resolve"); expect(text(p.images.at(-1))).toContain("OLD2"); });
  p.tap();
  await until(() => { expect(text(p.images.at(-1))).toContain("OLD3"); });
  expect(p.old.exited).toBe(false);
});

it("a replay refusal restores the old execution and state without retiring it", async () => {
  const p = await installed();
  p.tap();
  await until(() => { expect(lines(p.old)).toContain("START:0"); expect(text(p.images.at(-1))).toContain("OLD1"); });
  const candidate = await p.candidate();
  const sdk = Promise.withResolvers<undefined>();
  p.onImage(image => text(image).includes("NEW") ? sdk.promise : Promise.resolve());
  await writeCurrent(candidate.folder, candidate.id);
  await until(() => { expect(text(p.images.at(-1))).toContain("NEW0"); });
  expect(queries(p.old)).toEqual([]);
  expect(lines(p.old)).not.toContain("ABORT:0");
  sdk.reject(new Error("SENTINEL_REPLAY_REFUSAL"));
  await until(async () => { const status = await readStatus(candidate.folder); expect(status?.id).toBe(candidate.id); expect(status?.state).toBe("refused"); });
  expect(await readCurrent(candidate.folder)).toBe(p.original.id);
  expect(text(p.images.at(-1))).toContain("OLD1");
  expect(p.old.exited).toBe(false);
  expect(queries(p.old)).toEqual([]);
  p.old.worker.postMessage({ test: "finish", id: 0, outcome: "resolve" });
  await until(() => { expect(text(p.images.at(-1))).toContain("OLD2"); });
  p.tap();
  await until(() => { expect(text(p.images.at(-1))).toContain("OLD3"); expect(lines(p.old)).toContain("START:1"); });
  expect(p.old.exited).toBe(false);
  expect(lines(p.old)).not.toContain("ABORT:0");
  expect(lines(p.old)).not.toContain("FEED_CLOSED");
});
