/**
 * The accepted reaction design's lifecycle cases through the real worker
 * boundary and an emulated app. The recording world is a local file; no
 * service, device or real account participates.
 */
import { mkdir, mkdtemp, readFile, rm, symlink, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { emulateStreamDeckApp, profileLayout } from "@liquideck/stream-deck-app";
import { afterEach, expect, it } from "vitest";
import { packDeck } from "../../src/pack/pack-deck.js";
import { startShell } from "../../src/live/shell.js";
import { pushDeck } from "../../src/live/push.js";
import type { ProfileKey } from "../../src/live/live-folder.js";
import { useTemporaryHome } from "../temporary-home.js";

useTemporaryHome();
const cleanup: (() => Promise<unknown>)[] = [];
afterEach(async () => { for (const stop of cleanup.splice(0).reverse()) await stop(); });
/** Await observable state rather than assuming a worker's startup speed. */
async function until(assertion: () => void | Promise<void>): Promise<void> {
  await expect.poll(async () => { await assertion(); return true; }, { timeout: 15_000 }).toBe(true);
}

/** Every build shares the served state but records its own identity on entry. */
function source(label: string, input: string, output: string, waitFor = "", report = "", holdRun = false): string {
  return `
import { appendFile, readFile, writeFile } from "node:fs/promises";
import { existsSync } from "node:fs";
import { STREAM_DECK_PLUS_XL, action, at, defineActions, defineDeck, defineSource, key, page, reaction } from "@liquideck/core";
const data = defineSource({ name: "mode", shape: { on: "boolean" }, cadenceMs: 20, fetch: async () => {
  while (${JSON.stringify(waitFor)} && !existsSync(${JSON.stringify(waitFor)})) await new Promise(resolve => setTimeout(resolve, 5));
  const value = JSON.parse(await readFile(${JSON.stringify(input)}, "utf8"));
  if (${JSON.stringify(report)}) await writeFile(${JSON.stringify(report)}, JSON.stringify(value));
  return value;
} });
const { light } = defineActions({ light: action(async () => { await appendFile(${JSON.stringify(output)}, ${JSON.stringify(label + "\n")}); ${holdRun ? "await new Promise(() => {});" : ""} }) });
const mode = key({ read: view => view.data(data).value?.on ?? false, show: on => ({ type: "text", x: 72, y: 72, children: [${JSON.stringify(label)} + (on ? " on" : " off")] }) });
export default defineDeck({ device: STREAM_DECK_PLUS_XL, pages: [page("home", [at(0, 0, mode)])], reactions: [reaction({ read: view => view.data(data).value?.on ? "on" : undefined, enter: light() })] });
`;
}

/** A disposable project entirely inside the worktree, with sentinel data and a temporary home. */
async function project() {
  const scratch = new URL("../../../../scratch/", import.meta.url).pathname;
  await mkdir(scratch, { recursive: true });
  const root = await mkdtemp(join(scratch, "reaction-project-"));
  cleanup.push(() => rm(root, { recursive: true, force: true }));
  await symlink(new URL("../../../../examples/sample-deck/node_modules", import.meta.url).pathname, join(root, "node_modules"), "dir");
  await mkdir(join(root, "src")); await mkdir(join(root, "home"));
  await writeFile(join(root, "package.json"), JSON.stringify({ name: "reaction-deck", type: "module" }));
  const input = join(root, "input.json");
  const output = join(root, "performed.txt");
  await writeFile(input, '{"on":true}'); await writeFile(output, "");
  const deckModule = join(root, "src/deck.ts");
  await writeFile(deckModule, source("old", input, output));
  return { root, input, output, deckModule, outDir: join(root, "dist"), home: join(root, "home") };
}
type Project = Awaited<ReturnType<typeof project>>;

/** Install or restart the packed shell on a fresh emulated app. */
async function start(p: Project) {
  const packed = await packDeck({ deckModule: p.deckModule, outDir: p.outDir, profileName: "reaction-deck" });
  const options = JSON.parse(await readFile(join(packed.stageDir, "bin/live.json"), "utf8")) as { folder: string; profileKey: ProfileKey };
  const app = emulateStreamDeckApp({ profile: profileLayout(packed.deck), collapseInstallWait: true });
  const logs: string[] = [];
  /** A pending app acknowledgement holds commitment without suspending either worker's data. */
  const barrier = { hold: false, entered: false, result: Promise.withResolvers<undefined>() };
  const seam = {
    ...app,
    async setKeyImage(slot: string, image: string) {
      if (barrier.hold) { barrier.entered = true; await barrier.result.promise; }
      await app.setKeyImage(slot, image);
    },
  };
  const shell = await startShell(seam, { ...options, env: { HOME: p.home, PATH: "/usr/bin:/bin:/usr/sbin:/sbin" }, log: line => { logs.push(line); } });
  cleanup.push(() => shell.stop());
  app.install();
  const shows = (text: string): boolean => {
    const image = app.imageAt(app.slotAt({ kind: "key", row: 0, column: 0 })) ?? "";
    return Buffer.from(image.split(",")[1] ?? "", "base64").toString("utf8").includes(text);
  };
  await until(() => { expect(shows("old on")).toBe(true); });
  return { shell, app, logs, shows, barrier };
}

it("performs an entry once and leaves an already-on state alone across restart, push and reinstall", async () => {
  const p = await project();
  const first = await start(p);
  expect(await readFile(p.output, "utf8")).toBe("");
  await writeFile(p.input, '{"on":false}');
  await until(() => { expect(first.shows("old off")).toBe(true); });
  await writeFile(p.input, '{"on":true}');
  await until(async () => { expect(await readFile(p.output, "utf8")).toBe("old\n"); });
  await first.shell.stop();
  const restarted = await start(p);
  expect(await readFile(p.output, "utf8")).toBe("old\n");
  await writeFile(p.deckModule, source("new", p.input, p.output));
  expect((await pushDeck({ deckModule: p.deckModule, outDir: p.outDir, profileName: "reaction-deck", timeoutMs: 10_000 })).code).toBe(0);
  await until(() => { expect(restarted.shows("new on")).toBe(true); });
  expect(await readFile(p.output, "utf8")).toBe("old\n");
  await restarted.shell.stop();
  await writeFile(p.deckModule, source("old", p.input, p.output));
  await start(p);
  expect(await readFile(p.output, "utf8")).toBe("old\n");
}, 60_000);

it("does nothing for a candidate's first report arriving after hold", async () => {
  const p = await project();
  const current = await start(p);
  const gate = join(p.root, "fetch-ready");
  await writeFile(p.deckModule, source("late", p.input, p.output, gate));
  expect((await pushDeck({ deckModule: p.deckModule, outDir: p.outDir, profileName: "reaction-deck", timeoutMs: 10_000 })).code).toBe(0);
  await until(() => { expect(current.shows("late off")).toBe(true); });
  expect(await readFile(p.output, "utf8")).toBe("");
  await writeFile(gate, "");
  await until(() => { expect(current.shows("late on")).toBe(true); });
  expect(await readFile(p.output, "utf8")).toBe("");
  await writeFile(p.input, '{"on":false}');
  await until(() => { expect(current.shows("late off")).toBe(true); });
  await writeFile(p.input, '{"on":true}');
  await until(async () => { expect(await readFile(p.output, "utf8")).toBe("late\n"); });
}, 60_000);


it.each(["accepted", "refused"] as const)("leaves entry authority with the predecessor during a %s replay", async outcome => {
  const p = await project();
  // Keep the predecessor's action unsettled so retirement cannot hide a
  // duplicate reaction by reclaiming its thread before the next entry.
  await writeFile(p.deckModule, source("old", p.input, p.output, "", "", true));
  const current = await start(p);
  await writeFile(p.input, '{"on":false}');
  await until(() => { expect(current.shows("old off")).toBe(true); });
  const report = join(p.root, "candidate-report.json");
  await writeFile(p.deckModule, source("candidate", p.input, p.output, "", report));
  current.barrier.hold = true;
  const pushed = pushDeck({ deckModule: p.deckModule, outDir: p.outDir, profileName: "reaction-deck", timeoutMs: 10_000 });
  try {
    await until(() => { expect(current.barrier.entered).toBe(true); });
    await writeFile(p.input, '{"on":true}');
    await until(async () => {
      expect(await readFile(p.output, "utf8")).toBe("old\n");
      expect(JSON.parse(await readFile(report, "utf8"))).toEqual({ on: true });
    });
  } finally {
    current.barrier.hold = false;
    if (outcome === "accepted") current.barrier.result.resolve(undefined);
    else current.barrier.result.reject(new Error("sentinel replay refusal"));
  }
  expect((await pushed).code).toBe(outcome === "accepted" ? 0 : 1);
  await until(() => { expect(current.shows(outcome === "accepted" ? "candidate on" : "old on")).toBe(true); });
  expect(await readFile(p.output, "utf8")).toBe("old\n");
  if (outcome === "accepted") {
    await writeFile(p.input, '{"on":false}');
    await until(() => { expect(current.shows("candidate off")).toBe(true); });
    await writeFile(p.input, '{"on":true}');
    await until(async () => { expect(await readFile(p.output, "utf8")).toBe("old\ncandidate\n"); });
  }
}, 60_000);
