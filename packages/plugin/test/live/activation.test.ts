/** Activation must validate the slot cache at its asynchronous handoff boundaries, before acknowledging a replacement. */
import { spawn } from "node:child_process";
import { cp, mkdir, mkdtemp, readFile, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { AppListeners, SlotAppearance, StreamDeckApp } from "@liquideck/stream-deck-app";
import { afterEach, expect, it, vi } from "vitest";

import { readCurrent, readStatus } from "../../src/live/live-folder.js";
import { startShell } from "../../src/live/shell.js";

/** Delay only an explicitly selected metadata write, never SDK behavior or hardware timing. */
const fileGate = vi.hoisted<{ beforeWrite: (path: unknown, data: unknown) => Promise<void> }>(() => ({ beforeWrite: () => Promise.resolve() }));
vi.mock("node:fs/promises", async importOriginal => {
  const actual = await importOriginal<typeof import("node:fs/promises")>();
  return {
    ...actual,
    async writeFile(...args: Parameters<typeof actual.writeFile>) {
      await fileGate.beforeWrite(args[0], args[1]);
      return actual.writeFile(...args);
    },
  };
});

const fixture = new URL("../../../../fixtures/counter-only", import.meta.url).pathname;
const cli = new URL("../../dist/cli.js", import.meta.url).pathname;
const cleanup: (() => Promise<unknown>)[] = [];
afterEach(async () => { fileGate.beforeWrite = () => Promise.resolve(); for (const stop of cleanup.splice(0).reverse()) await stop(); });

/** Await an externally observable outcome, without assuming worker or filesystem timing. */
async function until(assertion: () => void | Promise<void>): Promise<void> {
  await expect.poll(async () => { await assertion(); return true; }, { timeout: 15_000 }).toBe(true);
}

/** A manually released barrier makes the ordering independent of machine load. */
function barrier() {
  let release = (): void => { throw new Error("Barrier not initialized"); };
  const ready = new Promise<void>(resolve => { release = resolve; });
  return { ready, release };
}

/** Run the consumed CLI with a sentinel home and no inherited credentials. */
function command(root: string, args: string[]): Promise<{ code: number | null; stdout: string; stderr: string }> {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [cli, ...args], { cwd: root, env: { HOME: join(root, "home"), PATH: "/usr/bin:/bin:/usr/sbin:/sbin" }, timeout: 20_000 });
    let stdout = "";
    let stderr = "";
    child.stdout.on("data", (data: Buffer) => { stdout += data.toString(); });
    child.stderr.on("data", (data: Buffer) => { stderr += data.toString(); });
    child.once("error", reject);
    child.once("close", code => { resolve({ code, stdout, stderr }); });
  });
}

/** The recording seam has no SDK, hardware, app installation or source access. */
async function installed(beforeShell?: (path: string, root: string) => Promise<void>) {
  const root = await mkdtemp(join(tmpdir(), "activation-"));
  cleanup.push(() => rm(root, { recursive: true, force: true }));
  await mkdir(join(root, "home"));
  await cp(join(fixture, "src"), join(root, "src"), { recursive: true });
  await symlink(join(fixture, "node_modules"), join(root, "node_modules"), "dir");
  await writeFile(join(root, "package.json"), JSON.stringify({ name: "Sentinel", type: "module" }));
  const module = join(root, "src/deck.ts");
  const out = join(root, "out");
  expect((await command(root, ["pack", module, "--out", out])).code).toBe(0);
  const config = JSON.parse(await readFile(join(out, "com.liquideck.plugin.sdPlugin/bin/live.json"), "utf8")) as { folder: string; profileKey: { deviceType: number; pageCount: number; name: string } };
  const oldId = await readCurrent(config.folder);
  if (oldId === undefined) throw new Error("Pack must select its first build.");
  await beforeShell?.(join(config.folder, oldId, "worker.js"), root);
  const images: { slot: string; image: string }[] = [];
  const alerts: string[] = [];
  const logs: string[] = [];
  let listeners: AppListeners | undefined;
  let onLog: (line: string) => void = () => undefined;
  let onAlert = (): Promise<void> => Promise.resolve();
  let onImage: (image: string) => Promise<void> = () => Promise.resolve();
  const app: StreamDeckApp = {
    listen(next) { listeners = next; },
    setKeyImage(slot, image) { images.push({ slot, image }); return onImage(image); },
    setSliceImage() { return Promise.resolve(); },
    showDevicePage() { throw new Error("Activation must not navigate the device."); },
    alertSlot(slot) { alerts.push(slot); return onAlert(); },
  };
  const shell = await startShell(app, { ...config, env: { HOME: join(root, "home") }, log(line) { logs.push(line); onLog(line); } });
  cleanup.push(() => shell.stop());
  const events = listeners;
  if (events === undefined) throw new Error("Shell must listen before mounting.");
  const slot: SlotAppearance = { slot: "owned-key", kind: "key", deviceId: "sentinel", coordinates: { row: 0, column: 0 }, pageIndex: 0 };
  events.slotAppeared(slot);
  await until(() => { expect(images).toHaveLength(1); });
  events.keyDown(slot.slot);
  events.keyUp(slot.slot);
  await until(() => { expect(svg(images.at(-1)?.image)).toContain(">1<"); });
  return {
    root, module, out, config, oldId, images, alerts, logs, events, slot, shell,
    onLog(callback: (line: string) => void) { onLog = callback; },
    onAlert(callback: () => Promise<void>) { onAlert = callback; },
    onImage(callback: (image: string) => Promise<void>) { onImage = callback; },
  };
}

/** Inspect what the seam actually drew, without snapshots or screenshot expectations. */
function svg(image: string | undefined): string {
  return Buffer.from(image?.split(",")[1] ?? "", "base64").toString("utf8");
}

/** Hold one worker lifecycle notification while the real worker runs its ordinary code. */
async function holdWorker(path: string, phase: "mounted" | "replayed" | "stopped", gate: string): Promise<void> {
  const code = await readFile(path, "utf8");
  await writeFile(path, `
    import { parentPort as gatePort } from 'node:worker_threads';
    import { access as gateAccess } from 'node:fs/promises';
    import { setTimeout as gateWait } from 'node:timers/promises';
    const originalPost = gatePort.postMessage.bind(gatePort);
    gatePort.postMessage = message => {
      if (message.type === ${JSON.stringify(phase)}) {
        originalPost({type:'log',level:'info',line:'LIFECYCLE_HELD'});
        if (${JSON.stringify(phase)} === 'stopped') originalPost({type:'command',id:900001,method:'setKeyImage',args:['owned-key','retired-image']});
        void (async () => {
          while (!(await gateAccess(${JSON.stringify(gate)}).then(() => true, () => false))) await gateWait(1);
          originalPost(message);
        })();
      } else originalPost(message);
    };
    ${code}`);
}

it.each(["mounted", "replayed"] as const)("refuses an invalid appearance received while %s is pending, without a false CLI acknowledgement or replacing the old deck", async phase => {
  const p = await installed();
  const before = [...p.images];
  const counter = join(p.root, "src/keys/counter.tsx");
  await writeFile(counter, (await readFile(counter, "utf8")).replace("String(taps)", '"CANDIDATE"'));
  const candidateOut = join(p.root, "candidate");
  expect((await command(p.root, ["pack", p.module, "--out", candidateOut])).code).toBe(0);
  const candidateId = await readCurrent(join(candidateOut, "live"));
  if (candidateId === undefined) throw new Error("Pack must select its build.");
  const candidate = join(p.config.folder, candidateId);
  await cp(join(candidateOut, "live", candidateId), candidate, { recursive: true });
  const gate = join(p.root, "release");
  await holdWorker(join(candidate, "worker.js"), phase, gate);
  const held = barrier();
  p.onLog(line => { if (line.includes("LIFECYCLE_HELD")) held.release(); });
  const alerted = barrier();
  const releaseAlerts = barrier();
  cleanup.push(() => { releaseAlerts.release(); return Promise.resolve(); });
  p.onAlert(() => { alerted.release(); return releaseAlerts.ready; });
  const pushed = command(p.root, ["push", p.module, "--out", p.out, "--timeout", "10"]);
  await held.ready;
  p.events.slotAppeared({ ...p.slot, slot: "legacy-key", coordinates: { row: 0, column: 1 }, pageIndex: undefined });
  await writeFile(gate, "release");
  await alerted.ready;
  // The refusal must not be hidden behind an earlier fresh success record.
  expect((await readStatus(p.config.folder))?.id).not.toBe(candidateId);
  expect(p.images).toEqual(before);
  releaseAlerts.release();
  const result = await pushed;
  expect(result.code).toBe(1);
  expect(result.stderr).toMatch(/page index.*reinstall/);
  expect(result.stderr).toContain('open "');
  expect(result.stdout).not.toContain("Running deck");
  expect(await readCurrent(p.config.folder)).toBe(p.oldId);
  expect((await readStatus(p.config.folder))?.state).toBe("refused");
  p.events.slotDisappeared("legacy-key");
  p.events.keyDown(p.slot.slot);
  p.events.keyUp(p.slot.slot);
  await until(() => { expect(svg(p.images.at(-1)?.image)).toContain(">2<"); });
}, 30_000);


it("refuses an invalid appearance during an outstanding image acknowledgement and restores the old deck before reporting refusal", async () => {
  const p = await installed();
  const oldImage = p.images.at(-1)?.image;
  const counter = join(p.root, "src/keys/counter.tsx");
  await writeFile(counter, (await readFile(counter, "utf8")).replace("String(taps)", '"CANDIDATE"'));
  const sending = barrier();
  const releaseImage = barrier();
  cleanup.push(() => { releaseImage.release(); return Promise.resolve(); });
  p.onImage(image => {
    if (!svg(image).includes("CANDIDATE")) return Promise.resolve();
    sending.release();
    return releaseImage.ready;
  });
  const pushed = command(p.root, ["push", p.module, "--out", p.out, "--timeout", "10"]);
  await sending.ready;
  p.events.slotAppeared({ ...p.slot, slot: "invalid-key", coordinates: { row: 0, column: 1 }, pageIndex: 9 });
  releaseImage.release();
  const result = await pushed;
  expect(result.code).toBe(1);
  expect(result.stderr).toMatch(/page index.*reinstall/);
  expect(result.stdout).not.toContain("Running deck");
  expect(await readCurrent(p.config.folder)).toBe(p.oldId);
  expect((await readStatus(p.config.folder))?.state).toBe("refused");
  expect(p.images.at(-1)?.image).toBe(oldImage);
  p.events.slotDisappeared("invalid-key");
  p.events.keyDown(p.slot.slot);
  p.events.keyUp(p.slot.slot);
  await until(() => { expect(svg(p.images.at(-1)?.image)).toContain(">2<"); });
}, 30_000);


it("commits before bounded retirement; a later invalid appearance cannot restore the old worker or block future pushes and shutdown", async () => {
  const p = await installed((worker, root) => holdWorker(worker, "stopped", join(root, "never-release-retirement")));
  const retiring = barrier();
  p.onLog(line => { if (line.includes("LIFECYCLE_HELD")) retiring.release(); });
  const releaseAlerts = barrier();
  const alerted = barrier();
  cleanup.push(() => { releaseAlerts.release(); return Promise.resolve(); });
  p.onAlert(() => { alerted.release(); return releaseAlerts.ready; });
  const counter = join(p.root, "src/keys/counter.tsx");
  const original = await readFile(counter, "utf8");
  await writeFile(counter, original.replace("String(taps)", '"COMMITTED"'));
  const pushed = command(p.root, ["push", p.module, "--out", p.out, "--timeout", "10"]);
  await retiring.ready;
  const committed = await readStatus(p.config.folder);
  expect(committed?.state).toBe("running");
  expect(committed?.id).not.toBe(p.oldId);
  expect(svg(p.images.at(-1)?.image)).toContain("COMMITTED");
  p.events.slotAppeared({ ...p.slot, slot: "later-fault", coordinates: { row: 0, column: 1 }, pageIndex: undefined });
  expect((await pushed).code).toBe(0);
  await alerted.ready;
  expect(await readCurrent(p.config.folder)).toBe(committed?.id);
  expect(p.images.some(output => output.image === "retired-image")).toBe(false);
  releaseAlerts.release();
  await until(async () => { expect((await readStatus(p.config.folder))?.state).toBe("refused"); });
  // Repairing the later slot fault permits another ordinary push. Its progress
  // also proves the withheld old stop acknowledgement was bounded and reclaimed.
  p.events.slotDisappeared("later-fault");
  await writeFile(counter, original.replace("String(taps)", '"NEXT"'));
  expect((await command(p.root, ["push", p.module, "--out", p.out, "--timeout", "10"])).code).toBe(0);
  expect(svg(p.images.at(-1)?.image)).toContain("NEXT");
  expect(p.images.some(output => output.image === "retired-image")).toBe(false);
  await p.shell.stop();
}, 30_000);


it("validates an invalid arrival while running-status publication is deferred, before any acknowledgement commits", async () => {
  const p = await installed();
  const oldImage = p.images.at(-1)?.image;
  const preparingStatus = barrier();
  const releaseStatus = barrier();
  cleanup.push(() => { releaseStatus.release(); return Promise.resolve(); });
  fileGate.beforeWrite = (path, data) => {
    if (!String(path).includes("status.json.") || typeof data !== "string") return Promise.resolve();
    const record = JSON.parse(data) as { state?: string; id?: string };
    if (record.state !== "running" || record.id === p.oldId) return Promise.resolve();
    preparingStatus.release();
    return releaseStatus.ready;
  };
  const counter = join(p.root, "src/keys/counter.tsx");
  await writeFile(counter, (await readFile(counter, "utf8")).replace("String(taps)", '"CANDIDATE"'));
  const pushed = command(p.root, ["push", p.module, "--out", p.out, "--timeout", "10"]);
  await preparingStatus.ready;
  p.events.slotAppeared({ ...p.slot, slot: "late-legacy", coordinates: { row: 0, column: 1 }, pageIndex: undefined });
  releaseStatus.release();
  const result = await pushed;
  expect(result.code).toBe(1);
  expect(result.stdout).not.toContain("Running deck");
  expect(result.stderr).toMatch(/page index.*reinstall/);
  expect(await readCurrent(p.config.folder)).toBe(p.oldId);
  expect((await readStatus(p.config.folder))?.state).toBe("refused");
  expect(p.images.at(-1)?.image).toBe(oldImage);
  p.events.slotDisappeared("late-legacy");
  p.events.keyDown(p.slot.slot);
  p.events.keyUp(p.slot.slot);
  await until(() => { expect(svg(p.images.at(-1)?.image)).toContain(">2<"); });
}, 30_000);

it("replays a valid appearance received during status preparation and waits for its image acknowledgement", async () => {
  const p = await installed();
  const preparingStatus = barrier();
  const releaseStatus = barrier();
  const drawingNewSlot = barrier();
  const releaseImage = barrier();
  cleanup.push(() => { releaseStatus.release(); releaseImage.release(); return Promise.resolve(); });
  fileGate.beforeWrite = (path, data) => {
    if (!String(path).includes("status.json.") || typeof data !== "string") return Promise.resolve();
    const record = JSON.parse(data) as { state?: string; id?: string };
    if (record.state !== "running" || record.id === p.oldId) return Promise.resolve();
    preparingStatus.release();
    return releaseStatus.ready;
  };
  const counter = join(p.root, "src/keys/counter.tsx");
  await writeFile(counter, (await readFile(counter, "utf8")).replace("String(taps)", '"CURRENT"'));
  const pushed = command(p.root, ["push", p.module, "--out", p.out, "--timeout", "10"]);
  await preparingStatus.ready;
  p.onImage(() => {
    if (p.images.at(-1)?.slot !== "late-valid") return Promise.resolve();
    drawingNewSlot.release();
    return releaseImage.ready;
  });
  p.events.slotAppeared({ ...p.slot, slot: "late-valid", coordinates: { row: 0, column: 1 } });
  releaseStatus.release();
  await drawingNewSlot.ready;
  expect((await readStatus(p.config.folder))?.id).toBe(p.oldId);
  releaseImage.release();
  expect((await pushed).code).toBe(0);
  expect((await readStatus(p.config.folder))?.state).toBe("running");
  expect(p.images.some(output => output.slot === "late-valid")).toBe(true);
  expect(svg(p.images.findLast(output => output.slot === p.slot.slot)?.image)).toContain("CURRENT");
}, 30_000);

it("does not freshly acknowledge an unchanged worker if an invalid slot arrives during status preparation", async () => {
  const p = await installed();
  const prior = await readStatus(p.config.folder);
  const preparingStatus = barrier();
  const releaseStatus = barrier();
  const alerted = barrier();
  const releaseAlerts = barrier();
  cleanup.push(() => { releaseStatus.release(); releaseAlerts.release(); return Promise.resolve(); });
  fileGate.beforeWrite = (path, data) => {
    if (!String(path).includes("status.json.") || typeof data !== "string") return Promise.resolve();
    if ((JSON.parse(data) as { state?: string }).state !== "running") return Promise.resolve();
    preparingStatus.release();
    return releaseStatus.ready;
  };
  p.onAlert(() => { alerted.release(); return releaseAlerts.ready; });
  const pushed = command(p.root, ["push", p.module, "--out", p.out, "--timeout", "10"]);
  await preparingStatus.ready;
  p.events.slotAppeared({ ...p.slot, slot: "late-invalid", coordinates: { row: 0, column: 1 }, pageIndex: undefined });
  releaseStatus.release();
  await alerted.ready;
  expect((await readStatus(p.config.folder))?.at).toBe(prior?.at);
  releaseAlerts.release();
  expect((await pushed).code).toBe(1);
  expect(await readCurrent(p.config.folder)).toBe(p.oldId);
  p.events.slotDisappeared("late-invalid");
  p.events.keyDown(p.slot.slot);
  p.events.keyUp(p.slot.slot);
  await until(() => { expect(svg(p.images.at(-1)?.image)).toContain(">2<"); });
}, 30_000);
