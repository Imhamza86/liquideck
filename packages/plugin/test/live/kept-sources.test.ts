/**
 * Kept sources through the real plugin shell and the emulated Stream Deck
 * app, with a temporary home folder. Every expectation comes from
 * `docs/research/kept-sources.md`:
 *
 * - §3: one JSON file per kept source at
 *   `~/.local/state/liquideck/<profile name>/<name>.json`, holding the data
 *   and only the data; what survives a restart, a replug, a push and a
 *   reinstall; a renamed profile starts fresh and leaves the old folder on
 *   disk; the push hand-over, in which the predecessor's writes after
 *   commitment are dropped and logged and the successor shows what the
 *   predecessor last kept.
 * - §6: data outside the shape starts from `initial`, is logged, and is set
 *   aside as `<name>.set-aside.json` at the first write.
 *
 * @see ../../../../docs/research/kept-sources.md
 */
import { mkdir, mkdtemp, readFile, rm, symlink, writeFile } from "node:fs/promises";
import { existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { emulateStreamDeckApp, profileLayout, type EmulatedStreamDeckApp } from "@liquideck/stream-deck-app";
import { afterEach, expect, it } from "vitest";

import { packDeck } from "../../src/pack/pack-deck.js";
import type { ProfileKey } from "../../src/live/live-folder.js";
import { pushDeck } from "../../src/live/push.js";
import { startShell } from "../../src/live/shell.js";

const sample = new URL("../../../../examples/sample-deck", import.meta.url).pathname;
const PATH = "/usr/bin:/bin:/usr/sbin:/sbin";
const cleanup: (() => Promise<unknown>)[] = [];
afterEach(async () => { for (const stop of cleanup.splice(0).reverse()) await stop(); });

const ts = String.raw;

/** Poll for an observable outcome, bounded without assuming worker startup speed. */
async function until(assertion: () => void | Promise<void>): Promise<void> {
  await expect.poll(async () => { await assertion(); return true; }, { timeout: 15_000 }).toBe(true);
}

/** The kept source: one count, starting at zero. */
const SOURCE = ts`
import { defineKeptSource } from "@liquideck/core";

export const count = defineKeptSource({ name: "count", shape: { n: "integer" }, initial: { n: 0 } });
`;

/**
 * A deck of two keys. The key at (0, 0) shows the count after a label and
 * adds one when tapped. The key at (0, 1) starts a run that writes 100, then
 * waits for the file at `release` to exist and writes 200.
 */
function deckSource(label: string, release: string): string {
  return ts`
import { existsSync } from "node:fs";
import { STREAM_DECK_PLUS_XL, action, at, defineActions, defineDeck, key, page } from "@liquideck/core";

import { count } from "./sources/count.js";

const { bump, handOver } = defineActions({
  bump: action((_: undefined) => undefined, { expect: () => count.patch(({ n }) => ({ n: n + 1 })) }),
  handOver: action(async (_: undefined, { write, signal }) => {
    await write(count, () => ({ n: 100 }));
    while (!existsSync(${JSON.stringify(release)}) && !signal.aborted) await new Promise((resolve) => setTimeout(resolve, 10));
    await write(count, () => ({ n: 200 }));
  }),
});

const counter = key({
  read: (view) => view.data(count),
  show: ({ value }) => ({ type: "text", x: 72, y: 72, children: [${JSON.stringify(label)} + " " + (value === undefined ? "loading" : String(value.n))] }),
  tap: bump(),
});

const handing = key({ show: () => ({ type: "text", x: 72, y: 72, children: ["hand over"] }), tap: handOver() });

export default defineDeck({ device: STREAM_DECK_PLUS_XL, pages: [page("Home", [at(0, 0, counter), at(0, 1, handing)])] });
`;
}

/** A disposable project for the deck above, with the sample's installed dependencies and its own home folder. */
async function keptProject() {
  const root = await mkdtemp(join(tmpdir(), "kept-project-"));
  cleanup.push(() => rm(root, { recursive: true, force: true }));
  await symlink(join(sample, "node_modules"), join(root, "node_modules"), "dir");
  await writeFile(join(root, "package.json"), JSON.stringify({ name: "kept-deck", type: "module" }));
  await mkdir(join(root, "src/sources"), { recursive: true });
  await writeFile(join(root, "src/sources/count.ts"), SOURCE);
  const deckModule = join(root, "src/deck.ts");
  const release = join(root, "release");
  await writeFile(deckModule, deckSource("count", release));
  const home = join(root, "home");
  await mkdir(home);
  const outDir = join(root, "dist");
  return { root, deckModule, release, home, outDir, state: join(home, ".local/state/liquideck") };
}

type Project = Awaited<ReturnType<typeof keptProject>>;

/** Pack the project as `profileName`, then start a shell on an emulated app that installs it: a fresh plugin process. */
async function install(p: Project, profileName = "kept-deck") {
  const packed = await packDeck({ deckModule: p.deckModule, outDir: p.outDir, profileName });
  return start(p, packed.stageDir, packed.deck);
}

/** Start a shell from a packed stage, as the app starting the plugin does. */
async function start(p: Project, stageDir: string, deck: Parameters<typeof profileLayout>[0]) {
  const options = JSON.parse(await readFile(join(stageDir, "bin/live.json"), "utf8")) as { folder: string; profileKey: ProfileKey };
  const app = emulateStreamDeckApp({ profile: profileLayout(deck), collapseInstallWait: true });
  const logs: string[] = [];
  const shell = await startShell(app, { ...options, env: { HOME: p.home, PATH }, log: (line) => { logs.push(line); } });
  cleanup.push(() => shell.stop());
  app.install();
  await until(() => { expect(image(app, 1)).toContain(">hand over<"); });
  return { app, shell, logs, stageDir, deck };
}

/** Decode the SVG the seam sends for a key, so assertions name the label a user sees. */
function image(app: EmulatedStreamDeckApp, column: number): string {
  return Buffer.from((app.imageAt(app.slotAt({ kind: "key", row: 0, column })) ?? "").split(",")[1] ?? "", "base64").toString("utf8");
}

/** Wait until the counter key shows `text`. */
async function shows(app: EmulatedStreamDeckApp, text: string): Promise<void> {
  await until(() => { expect(image(app, 0)).toContain(`>${text}<`); });
}

/** Read a file's text, or `undefined` when there is none. */
async function text(path: string): Promise<string | undefined> {
  return existsSync(path) ? readFile(path, "utf8") : undefined;
}

it("keeps the data, and only the data, as JSON in ~/.local/state/liquideck/<profile name>/<name>.json, written at the press", async () => {
  const p = await keptProject();
  const running = await install(p);
  await shows(running.app, "count 0");
  expect(await text(join(p.state, "kept-deck/count.json"))).toBeUndefined();
  running.app.tap({ row: 0, column: 0 });
  running.app.tap({ row: 0, column: 0 });
  await shows(running.app, "count 2");
  await until(async () => { expect(await text(join(p.state, "kept-deck/count.json"))).toBe('{"n":2}'); });
}, 30_000);

it("survives a plugin restart: the new process loads what was kept", async () => {
  const p = await keptProject();
  const first = await install(p);
  first.app.tap({ row: 0, column: 0 });
  first.app.tap({ row: 0, column: 0 });
  await until(async () => { expect(await text(join(p.state, "kept-deck/count.json"))).toBe('{"n":2}'); });
  await first.shell.stop();
  const second = await start(p, first.stageDir, first.deck);
  await shows(second.app, "count 2");
}, 30_000);

it("holds kept data in memory across a replug, without reading the file again", async () => {
  const p = await keptProject();
  const running = await install(p);
  running.app.tap({ row: 0, column: 0 });
  await until(async () => { expect(await text(join(p.state, "kept-deck/count.json"))).toBe('{"n":1}'); });
  // Another tool writes the file. The deck reads it only when it mounts, so a
  // replug ignores it, and the deck's next save overwrites it.
  await writeFile(join(p.state, "kept-deck/count.json"), '{"n":50}');
  running.app.replug();
  await shows(running.app, "count 1");
  running.app.tap({ row: 0, column: 0 });
  await shows(running.app, "count 2");
  await until(async () => { expect(await text(join(p.state, "kept-deck/count.json"))).toBe('{"n":2}'); });
}, 30_000);

it("survives a push: the new build shows what the old one kept", async () => {
  const p = await keptProject();
  const running = await install(p);
  for (let tap = 0; tap < 3; tap += 1) running.app.tap({ row: 0, column: 0 });
  await shows(running.app, "count 3");
  await writeFile(p.deckModule, deckSource("pushed", p.release));
  expect((await pushDeck({ deckModule: p.deckModule, outDir: p.outDir, profileName: "kept-deck", timeoutMs: 10_000 })).code).toBe(0);
  await shows(running.app, "pushed 3");
  running.app.tap({ row: 0, column: 0 });
  await shows(running.app, "pushed 4");
  await until(async () => { expect(await text(join(p.state, "kept-deck/count.json"))).toBe('{"n":4}'); });
}, 30_000);

it("survives a reinstall, even after dist/ is removed and packed again", async () => {
  const p = await keptProject();
  const first = await install(p);
  first.app.tap({ row: 0, column: 0 });
  await until(async () => { expect(await text(join(p.state, "kept-deck/count.json"))).toBe('{"n":1}'); });
  await first.shell.stop();
  await rm(p.outDir, { recursive: true, force: true });
  const second = await install(p);
  await shows(second.app, "count 1");
}, 30_000);

it("starts a renamed profile from initial in a new folder, and leaves the old folder on disk", async () => {
  const p = await keptProject();
  const first = await install(p);
  first.app.tap({ row: 0, column: 0 });
  await until(async () => { expect(await text(join(p.state, "kept-deck/count.json"))).toBe('{"n":1}'); });
  await first.shell.stop();
  const renamed = await install(p, "renamed-deck");
  await shows(renamed.app, "count 0");
  renamed.app.tap({ row: 0, column: 0 });
  await until(async () => { expect(await text(join(p.state, "renamed-deck/count.json"))).toBe('{"n":1}'); });
  expect(await text(join(p.state, "kept-deck/count.json"))).toBe('{"n":1}');
}, 30_000);

it("reports kept data outside the shape, starts from initial, and sets the old text aside at the first write", async () => {
  const p = await keptProject();
  await mkdir(join(p.state, "kept-deck"), { recursive: true });
  await writeFile(join(p.state, "kept-deck/count.json"), '{"n":"three"}');
  const running = await install(p);
  await shows(running.app, "count 0");
  expect(running.logs).toContain('[warn] count: what was kept does not fit its shape ($.n: expected an integer, got "three"); starting from its initial value');
  // Nothing on disk changes until the deck writes.
  expect(await text(join(p.state, "kept-deck/count.set-aside.json"))).toBeUndefined();
  expect(await text(join(p.state, "kept-deck/count.json"))).toBe('{"n":"three"}');
  running.app.tap({ row: 0, column: 0 });
  await until(async () => { expect(await text(join(p.state, "kept-deck/count.json"))).toBe('{"n":1}'); });
  expect(await text(join(p.state, "kept-deck/count.set-aside.json"))).toBe('{"n":"three"}');
}, 30_000);

it("hands kept data over at a push: a write in the predecessor after commitment is dropped and logged, and the successor shows the predecessor's last kept value", async () => {
  const p = await keptProject();
  const running = await install(p);
  await shows(running.app, "count 0");
  // The predecessor's run writes 100 and stays open, waiting to write 200.
  running.app.tap({ row: 0, column: 1 });
  await shows(running.app, "count 100");
  await until(async () => { expect(await text(join(p.state, "kept-deck/count.json"))).toBe('{"n":100}'); });
  await writeFile(p.deckModule, deckSource("pushed", p.release));
  expect((await pushDeck({ deckModule: p.deckModule, outDir: p.outDir, profileName: "kept-deck", timeoutMs: 10_000 })).code).toBe(0);
  // The successor loads only once it holds the kept data, which is after the
  // predecessor has let go of it.
  await shows(running.app, "pushed 100");
  // Within its one-second grace, the detached predecessor's run writes 200.
  await writeFile(p.release, "");
  await until(() => { expect(running.logs.some((line) => line.startsWith("[warn] count: could not be kept: "))).toBe(true); });
  expect(await text(join(p.state, "kept-deck/count.json"))).toBe('{"n":100}');
  expect(image(running.app, 0)).toContain(">pushed 100<");
}, 30_000);
