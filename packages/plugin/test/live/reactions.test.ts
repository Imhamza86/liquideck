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

/** Controlled world and worker barriers keep lifecycle tests independent of image timing. */
interface SourceOptions {
  /** Give both builds a page action at the same control. */
  readonly navigation?: boolean;
  /** Source fetches wait until this file exists. */
  readonly waitFor?: string;
  /** Each completed fetch records its served value at this path. */
  readonly report?: string;
  /** Keep a reaction's execution open so disposal cannot hide duplicates. */
  readonly holdRun?: boolean;
  /** Delay the released answer, independently of commitment, until this file exists. */
  readonly releaseUntil?: string;
  /** Enable manual entry and actions whose results record completion. */
  readonly presses?: boolean;
  /** Requested executions queue behind this file, exposing their retirement grace. */
  readonly finishUntil?: string;
}

/** Each build records its identity; port receipts acknowledge commit and kept-data ownership separately. */
function source(label: string, input: string, output: string, options: SourceOptions = {}): string {
  const away = options.navigation === true ? `, page("away", [at(0, 0, key({
    show: () => ({ type: "text", x: 72, y: 72, children: [${JSON.stringify(label + " away")}] }),
  }))])` : "";
  return `
import { appendFile, readFile, writeFile } from "node:fs/promises";
import { existsSync } from "node:fs";
import { parentPort } from "node:worker_threads";
import { STREAM_DECK_PLUS_XL, action, at, defineActions, defineDeck, defineSource, key, page, reaction, showPage, state } from "@liquideck/core";
if (parentPort) {
  parentPort.on("message", message => {
    if (message.type === "hold") console.info("HOLD:" + ${JSON.stringify(label)});
    if (message.type === "commit") console.info("COMMIT:" + ${JSON.stringify(label)});
  });
  const post = parentPort.postMessage.bind(parentPort);
  parentPort.postMessage = message => {
    if (message.type !== "released" || !${JSON.stringify(options.releaseUntil ?? "")}) return post(message);
    console.info("RELEASE-WAIT:" + ${JSON.stringify(label)});
    void (async () => {
      while (!existsSync(${JSON.stringify(options.releaseUntil ?? "")})) await new Promise(resolve => setTimeout(resolve, 5));
      post(message);
    })();
  };
}
const data = defineSource({ name: "mode", shape: { on: "boolean" }, cadenceMs: 20, fetch: async () => {
  while (${JSON.stringify(options.waitFor ?? "")} && !existsSync(${JSON.stringify(options.waitFor ?? "")})) await new Promise(resolve => setTimeout(resolve, 5));
  const value = JSON.parse(await readFile(${JSON.stringify(input)}, "utf8"));
  if (${JSON.stringify(options.report ?? "")}) await writeFile(${JSON.stringify(options.report ?? "")}, JSON.stringify(value));
  return value;
} });
const manual = state({ initial: false, on: { on: () => true } });
let tail = Promise.resolve();
const { light, asked, finished } = defineActions({
  light: action(async () => { await appendFile(${JSON.stringify(output)}, ${JSON.stringify(label + "\n")}); ${options.holdRun === true ? "await new Promise(() => {});" : ""} }),
  asked: action((id, { signal }) => {
    console.info("QUEUED:" + id);
    signal.addEventListener("abort", () => console.info("ABORT-ASK:" + id), { once: true });
    const running = tail.then(async () => {
      await appendFile(${JSON.stringify(output)}, "asked:" + ${JSON.stringify(label)} + ":" + id + "\\n");
      while (${JSON.stringify(options.finishUntil ?? "")} && !existsSync(${JSON.stringify(options.finishUntil ?? "")})) await new Promise(resolve => setTimeout(resolve, 5));
      return finished(id);
    });
    tail = running.then(() => undefined);
    return running;
  }),
  finished: action(async id => { await appendFile(${JSON.stringify(output)}, "finished:" + ${JSON.stringify(label)} + ":" + id + "\\n"); }),
});
let nextId = 0;
const on = view => view.state(manual) || view.data(data).value?.on || false;
const mode = key({
  read: on,
  show: active => ({ type: "text", x: 72, y: 72, children: [${JSON.stringify(label)} + (active ? " on" : " off")] }),
  ${options.navigation === true ? 'tap: showPage("away"),' : options.presses === true ? "tap: () => [manual.on(), asked(nextId++)]," : ""}
});
export default defineDeck({ device: STREAM_DECK_PLUS_XL, pages: [page("home", [at(0, 0, mode)])${away}], reactions: [reaction({ read: view => on(view) ? "on" : undefined, enter: light() })] });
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
  let onPage = (device: string, index: number): Promise<void> => app.showDevicePage(device, index);
  const seam = {
    ...app,
    showDevicePage: (device: string, index: number) => onPage(device, index),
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
  // A first image can precede acknowledgement. Gate later replacement
  // output only after this original mount really owns input and kept data.
  await until(() => {
    expect(logs).toContain("[info] COMMIT:old");
    expect(logs).toContain("[info] HOLD:old");
  });
  return { shell, app, logs, shows, barrier,
    onPage: (next: typeof onPage) => { onPage = next; },
  };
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
  const reinstalled = await start(p);
  await writeFile(p.input, '{"on":false}');
  await until(() => { expect(reinstalled.shows("old off")).toBe(true); });
  await writeFile(p.input, '{"on":true}');
  await until(async () => { expect(await readFile(p.output, "utf8")).toBe("old\nold\n"); });
}, 60_000);

it("does nothing for a candidate's first report arriving after hold", async () => {
  const p = await project();
  const current = await start(p);
  const gate = join(p.root, "fetch-ready");
  await writeFile(p.deckModule, source("late", p.input, p.output, { waitFor: gate }));
  expect((await pushDeck({ deckModule: p.deckModule, outDir: p.outDir, profileName: "reaction-deck", timeoutMs: 10_000 })).code).toBe(0);
  await until(() => { expect(current.logs).toContain("[info] HOLD:late"); });
  expect(current.shows("late off")).toBe(true);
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
  await writeFile(p.deckModule, source("old", p.input, p.output, { holdRun: true }));
  const current = await start(p);
  await writeFile(p.input, '{"on":false}');
  await until(() => { expect(current.shows("old off")).toBe(true); });
  const report = join(p.root, "candidate-report.json");
  await writeFile(p.deckModule, source("candidate", p.input, p.output, { report }));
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


it.each(["data", "press"] as const)("reacts to %s between commitment and kept-data hand-over", async kind => {
  const p = await project();
  const release = join(p.root, "release-files");
  await writeFile(p.deckModule, source("old", p.input, p.output, { releaseUntil: release }));
  const current = await start(p);
  await writeFile(p.input, '{"on":false}');
  await until(() => { expect(current.shows("old off")).toBe(true); });
  await writeFile(p.deckModule, source("candidate", p.input, p.output, { presses: true }));
  const pushed = pushDeck({ deckModule: p.deckModule, outDir: p.outDir, profileName: "reaction-deck", timeoutMs: 10_000 });
  try {
    await until(() => {
      expect(current.logs).toContain("[info] RELEASE-WAIT:old");
      expect(current.logs).toContain("[info] COMMIT:candidate");
    });
    expect(current.logs).not.toContain("[info] HOLD:candidate");
    if (kind === "data") await writeFile(p.input, '{"on":true}');
    else current.app.tap({ row: 0, column: 0 });
    await until(async () => {
      const lines = (await readFile(p.output, "utf8")).trim().split("\n").sort();
      expect(lines).toEqual(kind === "data" ? ["candidate"] : ["asked:candidate:0", "candidate", "finished:candidate:0"]);
    });
  } finally { await writeFile(release, ""); }
  expect((await pushed).code).toBe(0);
}, 60_000);

it("keeps the predecessor responsible for presses while replay is still preparing", async () => {
  const p = await project();
  await writeFile(p.deckModule, source("old", p.input, p.output, { presses: true }));
  const current = await start(p);
  await writeFile(p.input, '{"on":false}');
  await until(() => { expect(current.shows("old off")).toBe(true); });
  await writeFile(p.deckModule, source("candidate", p.input, p.output, { presses: true }));
  current.barrier.hold = true;
  const pushed = pushDeck({ deckModule: p.deckModule, outDir: p.outDir, profileName: "reaction-deck", timeoutMs: 10_000 });
  try {
    await until(() => { expect(current.barrier.entered).toBe(true); });
    current.app.tap({ row: 0, column: 0 });
    await until(async () => {
      expect((await readFile(p.output, "utf8")).trim().split("\n").sort()).toEqual(["asked:old:0", "finished:old:0", "old"]);
    });
  } finally { current.barrier.hold = false; current.barrier.result.resolve(undefined); }
  expect((await pushed).code).toBe(0);
}, 60_000);

it.each([1, 2])("lets %i asked-for serial presses finish across a push without abort", async presses => {
  const p = await project();
  const finished = join(p.root, "finish-asked");
  await writeFile(p.deckModule, source("old", p.input, p.output, { presses: true, finishUntil: finished }));
  const current = await start(p);
  await writeFile(p.input, '{"on":false}');
  await until(() => { expect(current.shows("old off")).toBe(true); });
  for (let id = 0; id < presses; id += 1) {
    current.app.tap({ row: 0, column: 0 });
    await until(() => { expect(current.logs).toContain("[info] QUEUED:" + String(id)); });
  }
  await writeFile(p.deckModule, source("candidate", p.input, p.output));
  expect((await pushDeck({ deckModule: p.deckModule, outDir: p.outDir, profileName: "reaction-deck", timeoutMs: 10_000 })).code).toBe(0);
  expect(current.logs.some(line => line.includes("ABORT-ASK:"))).toBe(false);
  await writeFile(finished, "");
  const expected = ["old", ...Array.from({ length: presses }, (_, id) => ["asked:old:" + String(id), "finished:old:" + String(id)]).flat()].sort();
  await until(async () => { expect((await readFile(p.output, "utf8")).trim().split("\n").sort()).toEqual(expected); });
  expect(current.logs.some(line => line.includes("ABORT-ASK:"))).toBe(false);
}, 60_000);


it("preserves accepted navigation during replay without sending predecessor pictures or replaying its request", async () => {
  const p = await project();
  await writeFile(p.deckModule, source("old", p.input, p.output, { navigation: true }));
  const current = await start(p);
  const requests: { readonly device: string; readonly index: number }[] = [];
  current.onPage((device, index) => { requests.push({ device, index }); return Promise.resolve(); });
  await writeFile(p.deckModule, source("candidate", p.input, p.output, { navigation: true }));
  current.barrier.hold = true;
  const pushed = pushDeck({ deckModule: p.deckModule, outDir: p.outDir, profileName: "reaction-deck", timeoutMs: 10_000 });
  try {
    await until(() => { expect(current.barrier.entered).toBe(true); });
    current.app.tap({ row: 0, column: 0 });
    await until(() => { expect(requests.map(request => request.index)).toEqual([1]); });
    expect(current.logs).not.toContain("[info] COMMIT:candidate");
  } finally { current.barrier.hold = false; current.barrier.result.resolve(undefined); }
  expect((await pushed).code).toBe(0);
  const request = requests[0];
  if (request === undefined) throw new Error("The accepted navigation request must be preserved.");
  // Deliver the device's page answer after commitment. The candidate must
  // follow its physical index without sending the old intent a second time.
  await current.app.showDevicePage(request.device, request.index);
  await until(() => { expect(current.shows("candidate away")).toBe(true); });
  expect(requests.map(item => item.index)).toEqual([1]);
  expect(current.app.imageCommands.some(command =>
    Buffer.from(command.image.split(",")[1] ?? "", "base64").toString("utf8").includes("old away"),
  )).toBe(false);
}, 60_000);
