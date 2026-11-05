/** Ticket 1 acceptance against an installed emulated profile; expectations come from the design, not recordings. */
import { spawn } from "node:child_process";
import { cp, mkdir, mkdtemp, readFile, rename, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { profileLayout, emulateStreamDeckApp, type EmulatedStreamDeckApp } from "@liquideck/stream-deck-app";
import { afterEach, expect, it } from "vitest";

import { packDeck } from "../../src/pack/pack-deck.js";
import { buildDeck } from "../../src/live/build-deck.js";
import { readCurrent, readStatus, writeCurrent, writeJson, type ProfileKey } from "../../src/live/live-folder.js";
import { startShell } from "../../src/live/shell.js";
import { pushDeck } from "../../src/live/push.js";

const sample = new URL("../../../../examples/sample-deck", import.meta.url).pathname;
const cli = new URL("../../dist/cli.js", import.meta.url).pathname;
const cleanup: (() => Promise<unknown>)[] = [];
afterEach(async () => { for (const stop of cleanup.splice(0).reverse()) await stop(); });

/** Poll for an observable outcome, bounded without assuming worker startup speed. */
async function until(assertion: () => void | Promise<void>): Promise<void> {
  await expect.poll(async () => { await assertion(); return true; }, { timeout: 15_000 }).toBe(true);
}

/** A disposable sample project with its installed dependencies available from any temporary root. */
async function project(beforeShell?: (path: string) => Promise<void>, setup: {
  readonly prepare?: (root: string) => Promise<void>;
  readonly log?: (line: string) => void;
} = {}) {
  const root = await mkdtemp(join(tmpdir(), "live-project-"));
  cleanup.push(() => rm(root, { recursive: true, force: true }));
  await cp(join(sample, "src"), join(root, "src"), { recursive: true });
  // The sample now animates two controls. Keep this copy still so the design's
  // exactly-one-redraw assertion measures the swap rather than later clock frames.
  const attention = join(root, "src/keys/attention.tsx");
  await writeFile(attention, (await readFile(attention, "utf8")).replace('<Breathe period={BREATH_MS}>', '<g>').replace('</Breathe>', '</g>'));
  const rings = join(root, "src/keys/rings.tsx");
  await writeFile(rings, (await readFile(rings, "utf8")).replace('breathe={count ? breathe : undefined}', 'breathe={undefined}'));
  // The copy is a user project with installed dependencies, even when the host
  // puts temporary directories outside the repository. Cleanup unlinks this
  // directory entry and never follows it into the sample's dependencies.
  await symlink(join(sample, "node_modules"), join(root, "node_modules"), "dir");
  await writeFile(join(root, "package.json"), JSON.stringify({ name: "sample-deck", type: "module" }));
  const deckModule = join(root, "src/deck.ts");
  const outDir = join(root, "dist");
  const home = join(root, "home");
  await mkdir(home);
  await setup.prepare?.(root);
  const packed = await packDeck({ deckModule, outDir, profileName: "sample-deck" });
  const options = JSON.parse(await readFile(join(packed.stageDir, "bin/live.json"), "utf8")) as { folder: string; profileKey: ProfileKey };
  const initialId = await readCurrent(options.folder);
  if (initialId !== undefined) await beforeShell?.(join(options.folder, initialId, "worker.js"));
  const app = emulateStreamDeckApp({ profile: profileLayout(packed.deck), collapseInstallWait: true });
  const shell = await startShell(app, { ...options, env: { HOME: home, PATH: "/usr/bin:/bin:/usr/sbin:/sbin" }, log: setup.log ?? (() => undefined) });
  cleanup.push(() => shell.stop());
  app.install();
  await until(() => { expect(app.imageCommands.length).toBe(42); });
  const oldId = await readCurrent(options.folder);
  return { root, deckModule, outDir, home, packed, options, app, oldId, shell };
}

/** Decode the SVG the seam sends, so assertions name the label a user sees. */
function image(app: EmulatedStreamDeckApp, slot: string): string {
  return Buffer.from((app.imageAt(slot) ?? "").split(",")[1] ?? "", "base64").toString("utf8");
}

it("pushes a changed sample label without an install, restart, page request or slot replacement", async () => {
  const p = await project();
  const slot = p.app.slotAt({ kind: "key", row: 0, column: 0 });
  const cache = p.app.installedProfile;
  const before = p.app.imageCommands.length;
  const counter = join(p.root, "src/keys/counter.tsx");
  await writeFile(counter, (await readFile(counter, "utf8")).replace("String(taps)", '"Updated"'));
  const result = await command([cli, "push", p.deckModule, "--out", p.outDir], p.root);
  expect(result.stderr).toBe("");
  expect(result.code).toBe(0);
  expect(image(p.app, slot)).toContain("Updated");
  expect(p.app.imageCommands.length - before).toBe(42);
  expect(p.app.slotAt({ kind: "key", row: 0, column: 0 })).toBe(slot);
  expect(p.app.shownPage()).toBe("Home");
  expect(p.app.pluginOperations).toEqual(["install"]);
  expect(p.app.installedProfile).toEqual(cache);
  expect(p.app.pageRequests).toEqual([]);
  const count = p.app.imageCommands.length;
  expect((await command([cli, "push", p.deckModule, "--out", p.outDir], p.root)).code).toBe(0);
  expect(p.app.imageCommands).toHaveLength(count);
}, 30_000);

it("refuses an added page on both sides, prints the reinstall command and leaves current and every image alone", async () => {
  const p = await project();
  const before = [...p.app.imageCommands];
  await writeFile(p.deckModule, (await readFile(p.deckModule, "utf8")).replace("pages: [home]", 'pages: [home, page("tasks", [])]'));
  const result = await pushDeck({ deckModule: p.deckModule, outDir: p.outDir, profileName: "sample-deck", timeoutMs: 10_000 });
  expect(result.code).toBe(1);
  expect(result.message).toContain('adds the page "tasks"');
  expect(result.message).toContain(`open "${p.packed.pluginFile}"`);
  expect(await readCurrent(p.options.folder)).toBe(p.oldId);
  expect(p.app.imageCommands).toEqual(before);
  expect(p.app.alerts.map((alert) => alert.slot).sort()).toEqual(before.filter((command) => command.kind === "key").map((command) => command.slot).sort());
  expect(p.app.pluginOperations).toEqual(["install"]);
  expect(p.app.pageRequests).toEqual([]);
}, 30_000);

it.each([
  ["profile key", undefined, { pages: ["Changed"] }, /page/],
  ["protocol", undefined, undefined, /protocol/],
  ["throwing module", 'throw new Error("broken module");', undefined, /broken module/],
  ["non-deck export", 'export default {};', undefined, /default-export a deck/],
  ["mount refusal", 'import { defineDeck, STREAM_DECK_PLUS_XL, page } from "@liquideck/core"; export default defineDeck({device: STREAM_DECK_PLUS_XL, pages:[page("Home", []), page("Home", [])]});', undefined, /Two pages are named/],
] as const)("the shell refuses %s without replacing the old deck", async (kind, code, keyChange, reason) => {
  const p = await project();
  const before = [...p.app.imageCommands];
  const candidate = await buildDeck({ deckModule: p.deckModule, outDir: p.outDir, profileName: "sample-deck" });
  const id = "f".repeat(64);
  await cp(join(candidate.folder, candidate.id), join(candidate.folder, id), { recursive: true });
  if (code !== undefined) {
    // Rebuild the deck entry against the same core as the worker, retaining the identity boundary.
    const { build } = await import("esbuild");
    if (kind === "mount refusal") {
      await writeFile(join(p.root, "bad.ts"), code);
      const bad = await buildDeck({ deckModule: join(p.root, "bad.ts"), outDir: p.outDir, profileName: "sample-deck" });
      await cp(join(bad.folder, bad.id), join(candidate.folder, id), { recursive: true, force: true });
    } else {
      await build({ stdin: { contents: code, resolveDir: p.root }, outfile: join(candidate.folder, id, "deck.js"), format: "esm", platform: "node" });
    }
  }
  await writeJson(join(candidate.folder, id, "build.json"), { protocol: kind === "protocol" ? 99 : 1, profileKey: { ...p.options.profileKey, ...keyChange } });
  await writeCurrent(candidate.folder, id);
  await until(async () => { expect((await readStatus(candidate.folder))?.id).toBe(id); expect((await readStatus(candidate.folder))?.state).toBe("refused"); });
  expect((await readStatus(candidate.folder))?.reason).toMatch(reason);
  expect(await readCurrent(candidate.folder)).toBe(p.oldId);
  expect(p.app.imageCommands).toEqual(before);
  expect(p.app.alerts).toHaveLength(36);
  // The previous worker still answers input after every refusal.
  const slot = p.app.slotAt({ kind: "key", row: 0, column: 0 });
  p.app.tap({ row: 0, column: 0 });
  await until(() => { expect(image(p.app, slot)).toContain(">1<"); });
}, 30_000);

it("terminates a leaked timer before acknowledging the replacement", async () => {
  const p = await project();
  const sentinel = join(p.root, "ticks");
  const original = await readFile(p.deckModule, "utf8");
  await writeFile(p.deckModule, `import { appendFileSync } from "node:fs"; setInterval(() => appendFileSync(${JSON.stringify(sentinel)}, "x"), 10);\n${original}`);
  expect((await pushDeck({ deckModule: p.deckModule, outDir: p.outDir, profileName: "sample-deck", timeoutMs: 10_000 })).code).toBe(0);
  await until(async () => { expect((await readFile(sentinel, "utf8")).length).toBeGreaterThan(2); });
  await writeFile(p.deckModule, original);
  expect((await pushDeck({ deckModule: p.deckModule, outDir: p.outDir, profileName: "sample-deck", timeoutMs: 10_000 })).code).toBe(0);
  const stopped = await readFile(sentinel, "utf8");
  await new Promise((resolve) => setTimeout(resolve, 100));
  expect(await readFile(sentinel, "utf8")).toBe(stopped);
}, 30_000);

it("push as a subprocess exits 2 when no shell answers, including a stale running status", async () => {
  const root = await mkdtemp(join(tmpdir(), "push-cli-"));
  cleanup.push(() => rm(root, { recursive: true, force: true }));
  const deckModule = new URL("../../../../fixtures/counter-only/src/deck.ts", import.meta.url).pathname;
  await writeFile(join(root, "package.json"), JSON.stringify({ name: "Counter" }));
  const built = await buildDeck({ deckModule, outDir: root, profileName: "Counter" });
  await writeCurrent(built.folder, built.id);
  await writeJson(join(built.folder, "status.json"), { id: built.id, state: "running", protocol: 1, profileKey: built.profileKey, at: new Date(0).toISOString() });
  const result = await command([cli, "push", deckModule, "--out", root, "--timeout", "0.1"], root);
  expect(result.code).toBe(2);
  expect(result.stderr).toContain("No shell answered");
  expect(result.stdout).not.toContain("open");
}, 30_000);

/** Run only our CLI, with a disposable home and no inherited credentials. */
function command(args: string[], home: string): Promise<{ code: number | null; stdout: string; stderr: string }> {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, args, { timeout: 20_000, cwd: home, env: { HOME: home, PATH: "/usr/bin:/bin:/usr/sbin:/sbin", __CFBundleIdentifier: "com.elgato.StreamDeck", USER: "sentinel", LOGNAME: "sentinel", SHELL: "/bin/zsh", TMPDIR: home } });
    let stdout = "";
    let stderr = "";
    child.stdout.on("data", (data: Buffer) => { stdout += data.toString(); });
    child.stderr.on("data", (data: Buffer) => { stderr += data.toString(); });
    child.on("error", reject);
    child.on("close", (code) => { resolve({ code, stdout, stderr }); });
  });
}

it("UAT: a worker draws through the seam under the app's Node flags, argv, environment and bare PATH", async () => {
  const p = await project();
  const harness = join(p.root, "uat.mjs");
  await writeFile(harness, `
    import { Worker } from 'node:worker_threads';
    const worker = new Worker(${JSON.stringify(join(p.options.folder, p.oldId ?? "", "worker.js"))});
    worker.on('error', error => { console.error(error); process.exitCode = 1; });
    worker.on('message', message => {
      if (message.type === 'mounted') worker.postMessage({ type: 'replay', appearances: [{slot:'key',kind:'key',deviceId:'emulated',coordinates:{row:0,column:0},page:'Home'}] });
      if (message.type === 'command') {
        if (message.method === 'setKeyImage') {
          const svg = Buffer.from(message.args[1].split(',')[1], 'base64').toString();
          if (!svg.includes('>0<')) throw new Error('Counter did not draw its initial label');
          console.log('initial counter drawn');
          worker.terminate();
        }
        worker.postMessage({type:'reply',id:message.id});
      }
    });
  `);
  const result = await command(["--no-global-search-paths", "--enable-source-maps", pathToFileURL(harness).pathname, "-port", "28196", "-pluginUUID", "sentinel-plugin", "-registerEvent", "registerPlugin", "-info", JSON.stringify({ application: { version: "7.6.0.23012" }, devicePixelRatio: 2, devices: [{ id: "emulated", type: 13, size: { columns: 9, rows: 4 } }] })], p.home);
  expect(result).toEqual({ code: 0, stdout: "initial counter drawn\n", stderr: "" });
}, 30_000);

it("replays the page currently shown rather than resetting to the first page", async () => {
  const p = await project();
  await writeFile(p.deckModule, (await readFile(p.deckModule, "utf8")).replace('pages: [home]', 'pages: [home, page("Work", [at(0, 0, counter())])]'));
  // A changed profile is installed by a new emulation, never updated by a swap.
  const packed = await packDeck({ deckModule: p.deckModule, outDir: join(p.root, "two-pages"), profileName: "sample-deck" });
  const config = JSON.parse(await readFile(join(packed.stageDir, "bin/live.json"), "utf8")) as { folder: string; profileKey: ProfileKey };
  const app = emulateStreamDeckApp({ profile: profileLayout(packed.deck), collapseInstallWait: true });
  const shell = await startShell(app, { ...config, env: { HOME: p.home, PATH: "/usr/bin:/bin:/usr/sbin:/sbin" }, log: () => undefined });
  cleanup.push(() => shell.stop());
  app.install();
  await until(() => { expect(app.imageCommands.length).toBe(42); });
  app.swipe("next");
  const slot = app.slotAt({ kind: "key", row: 0, column: 0 });
  await until(() => { expect(image(app, slot)).toContain(">0<"); });
  const counter = join(p.root, "src/keys/counter.tsx");
  await writeFile(counter, (await readFile(counter, "utf8")).replace('String(taps)', '"Work label"'));
  expect((await pushDeck({ deckModule: p.deckModule, outDir: join(p.root, "two-pages"), profileName: "sample-deck", timeoutMs: 10_000 })).code).toBe(0);
  expect(app.shownPage()).toBe("Work");
  expect(app.slotAt({ kind: "key", row: 0, column: 0 })).toBe(slot);
  expect(image(app, slot).replace(/<[^>]*>/g, " ")).toMatch(/Work\s+label/);
  expect(app.pageRequests).toEqual([]);
}, 30_000);

it("draws the missing-project message when the watched live folder is removed", async () => {
  const p = await project();
  const slot = p.app.slotAt({ kind: "key", row: 0, column: 0 });
  await rm(p.options.folder, { recursive: true });
  await until(() => { expect(image(p.app, slot).replace(/<[^>]*>/g, " ").replace(/\s+/g, " ")).toContain("LiquiDeck can't find its deck at"); });
}, 30_000);


it("a stale incompatible status still cannot stand in for a shell answering", async () => {
  const root = await mkdtemp(join(tmpdir(), "push-stale-"));
  cleanup.push(() => rm(root, { recursive: true, force: true }));
  const deckModule = new URL("../../../../fixtures/counter-only/src/deck.ts", import.meta.url).pathname;
  const built = await buildDeck({ deckModule, outDir: root, profileName: "Counter" });
  await writeJson(join(built.folder, "status.json"), { id: built.id, state: "running", protocol: 99, profileKey: built.profileKey, at: new Date(0).toISOString() });
  expect((await pushDeck({ deckModule, outDir: root, profileName: "Counter", timeoutMs: 100 })).code).toBe(2);
}, 30_000);

it("the refused push's installable can start its intended build after a reinstall", async () => {
  const p = await project();
  await writeFile(p.deckModule, (await readFile(p.deckModule, "utf8")).replace('pages: [home]', 'pages: [home, page("tasks", [])]'));
  expect((await pushDeck({ deckModule: p.deckModule, outDir: p.outDir, profileName: "sample-deck", timeoutMs: 10_000 })).code).toBe(1);
  await p.shell.stop();
  const config = JSON.parse(await readFile(join(p.packed.stageDir, "bin/live.json"), "utf8")) as { folder: string; profileKey: ProfileKey };
  const installedDeck = await buildDeck({ deckModule: p.deckModule, outDir: p.outDir, profileName: "sample-deck" });
  const app = emulateStreamDeckApp({ profile: profileLayout(installedDeck.deck), collapseInstallWait: true });
  const shell = await startShell(app, { ...config, env: { HOME: p.home }, log: () => undefined });
  cleanup.push(() => shell.stop());
  app.install();
  await until(() => { expect(app.imageCommands.length).toBe(42); });
  expect(await readCurrent(config.folder)).toBe(installedDeck.id);
  expect((await readStatus(config.folder))?.state).toBe("running");
}, 30_000);

it("drops commands from a detached old worker, even those sent during stop", async () => {
  const p = await project(async (path) => {
    const original = await readFile(path, "utf8");
    // This deliberately disobedient worker emits an SDK command before its
    // graceful-stop handler answers; the attachment boundary must reject it.
    await writeFile(path, `import { parentPort as oldPort } from 'node:worker_threads';
      oldPort.on('message', message => {
        if (message.type === 'stop') oldPort.postMessage({ type:'command', id:999999, method:'showDevicePage', args:['emulated',0] });
      });\n${original}`);
  });
  const counter = join(p.root, "src/keys/counter.tsx");
  await writeFile(counter, (await readFile(counter, "utf8")).replace('String(taps)', '"Updated"'));
  expect((await pushDeck({ deckModule: p.deckModule, outDir: p.outDir, profileName: "sample-deck", timeoutMs: 10_000 })).code).toBe(0);
  expect(p.app.pageRequests).toEqual([]);
  expect(p.app.alerts).toEqual([]);
  expect((await readStatus(p.options.folder))?.state).toBe("running");
}, 30_000);

it("shows the missing-project picture even when the folder was gone before startup", async () => {
  const p = await project();
  await p.shell.stop();
  await rm(p.options.folder, { recursive: true });
  const app = emulateStreamDeckApp({ profile: profileLayout(p.packed.deck), collapseInstallWait: true });
  const shell = await startShell(app, { ...p.options, log: () => undefined });
  cleanup.push(() => shell.stop());
  app.install();
  await until(() => { expect(app.imageCommands.length).toBe(36); });
  expect(image(app, app.slotAt({ kind: "key", row: 0, column: 0 })).replace(/<[^>]*>/g, " ").replace(/\s+/g, " ")).toContain("LiquiDeck can't find its deck at");
}, 30_000);


it("an attached worker crash must alert and an identical push must mount and redraw a fresh worker", async () => {
  const logs: string[] = [];
  const p = await project(undefined, {
    log: (line) => { logs.push(line); },
    async prepare(root) {
      const deck = join(root, "src/deck.ts");
      const trigger = join(root, "timer-trigger");
      await writeFile(trigger, "calm");
      const code = await readFile(deck, "utf8");
      await writeFile(deck, `import { readFileSync } from "node:fs";
        setInterval(() => {
          if (readFileSync(${JSON.stringify(trigger)}, "utf8") === "crash") throw new Error("sentinel timer crash");
        }, 10);\n${code}`);
    },
  });
  const slot = p.app.slotAt({ kind: "key", row: 0, column: 0 });
  p.app.tap({ row: 0, column: 0 });
  await until(() => { expect(image(p.app, slot)).toContain(">1<"); });
  await writeFile(join(p.root, "timer-trigger"), "crash");
  await until(async () => {
    expect(logs.some((line) => line.includes("sentinel timer crash"))).toBe(true);
    expect(p.app.alerts).toHaveLength(36);
    expect((await readStatus(p.options.folder))?.state).toBe("refused");
  });
  const before = p.app.imageCommands.length;
  await writeFile(join(p.root, "timer-trigger"), "calm");
  const result = await pushDeck({ deckModule: p.deckModule, outDir: p.outDir, profileName: "sample-deck", timeoutMs: 10_000 });
  expect(result.code).toBe(0);
  expect(await readCurrent(p.options.folder)).toBe(p.oldId);
  expect((await readStatus(p.options.folder))?.state).toBe("running");
  expect(p.app.imageCommands.length - before).toBe(42);
  expect(image(p.app, slot)).toContain(">0<");
  expect(p.app.alerts).toHaveLength(36);
}, 30_000);

it("a stale push request must not replace the newer build selected by pack", async () => {
  const p = await project();
  const counter = join(p.root, "src/keys/counter.tsx");
  const original = await readFile(counter, "utf8");
  await writeFile(counter, original.replace('String(taps)', '"Build A"'));
  expect((await pushDeck({ deckModule: p.deckModule, outDir: p.outDir, profileName: "sample-deck", timeoutMs: 10_000 })).code).toBe(0);
  const pushedId = await readCurrent(p.options.folder);
  await p.shell.stop();
  await writeFile(counter, original.replace('String(taps)', '"Build B"'));
  const packed = await packDeck({ deckModule: p.deckModule, outDir: p.outDir, profileName: "sample-deck" });
  const selectedId = await readCurrent(p.options.folder);
  expect(selectedId).not.toBe(pushedId);
  const app = emulateStreamDeckApp({ profile: profileLayout(packed.deck), collapseInstallWait: true });
  const shell = await startShell(app, { ...p.options, env: { HOME: p.home }, log: () => undefined });
  cleanup.push(() => shell.stop());
  app.install();
  await until(() => { expect(app.imageCommands.length).toBe(42); });
  expect(await readCurrent(p.options.folder)).toBe(selectedId);
  expect((await readStatus(p.options.folder))?.id).toBe(selectedId);
  expect(image(app, app.slotAt({ kind: "key", row: 0, column: 0 })).replace(/<[^>]*>/g, " ")).toMatch(/Build\s+B/);
}, 30_000);


it.each(["removed while running", "absent at startup"] as const)("a missing live folder %s must recover when restored", async (order) => {
  const p = await project();
  const parked = join(p.root, "parked-live");
  let app = p.app;
  if (order === "absent at startup") {
    await p.shell.stop();
    await rename(p.options.folder, parked);
    app = emulateStreamDeckApp({ profile: profileLayout(p.packed.deck), collapseInstallWait: true });
    const shell = await startShell(app, { ...p.options, env: { HOME: p.home }, log: () => undefined });
    cleanup.push(() => shell.stop());
    app.install();
    await until(() => { expect(app.imageCommands).toHaveLength(36); });
  } else {
    await rename(p.options.folder, parked);
  }
  const slot = app.slotAt({ kind: "key", row: 0, column: 0 });
  await until(() => { expect(image(app, slot).replace(/<[^>]*>/g, " ").replace(/\s+/g, " ")).toContain("LiquiDeck can't find its deck at"); });
  const before = app.imageCommands.length;
  await rename(parked, p.options.folder);
  await until(() => { expect(image(app, slot)).toContain(">0<"); });
  expect(app.imageCommands.length - before).toBe(42);
  expect(app.slotAt({ kind: "key", row: 0, column: 0 })).toBe(slot);
  expect(app.pageRequests).toEqual([]);
  expect(app.alerts).toEqual([]);
  expect(await readCurrent(p.options.folder)).toBe(p.oldId);
  expect((await readStatus(p.options.folder))?.state).toBe("running");
}, 30_000);
