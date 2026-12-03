/** Live-folder outcomes from live-reload.md §4: atomic pointers, two generations and content identity. */
import { mkdtemp, readFile, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, expect, it } from "vitest";

import { buildDeck } from "../../src/live/build-deck.js";
import { PROTOCOL, readCurrent, writeCurrent } from "../../src/live/live-folder.js";
import { BuildPruner } from "../../src/live/build-storage.js";
import { useTemporaryHome } from "../temporary-home.js";

// Workers, plugin processes and children started here never see the home folder of whoever runs the tests.
useTemporaryHome();

const roots: string[] = [];
afterEach(async () => { for (const root of roots.splice(0)) await rm(root, { recursive: true, force: true }); });
const deckModule = fileURLToPath(new URL("../../../../fixtures/counter-only/src/deck.ts", import.meta.url));

it("publishes a complete content-addressed build and does nothing when current already names it", async () => {
  const outDir = await mkdtemp(join(tmpdir(), "live-folder-"));
  roots.push(outDir);
  const first = await buildDeck({ deckModule, outDir, profileName: "Counter" });
  const second = await buildDeck({ deckModule, outDir, profileName: "Counter" });
  expect(second.id).toBe(first.id);
  expect(first.id).toMatch(/^[a-f0-9]{64}$/);
  expect(JSON.parse(await readFile(join(first.folder, first.id, "build.json"), "utf8"))).toEqual({ protocol: PROTOCOL, profileKey: { deviceType: 13, pageCount: 1, name: "Counter" } });
  expect(await writeCurrent(first.folder, first.id)).toBe(true);
  expect(await writeCurrent(first.folder, second.id)).toBe(false);
  expect(await readCurrent(first.folder)).toBe(first.id);
  expect((await readdir(first.folder)).filter((file) => file.endsWith(".tmp"))).toEqual([]);
  await first.release();
  await second.release();
});

it("readers see only whole ids during replacement, and pruning retains current and its predecessor", async () => {
  const outDir = await mkdtemp(join(tmpdir(), "live-atomic-"));
  roots.push(outDir);
  const builds = [];
  for (const profileName of ["One", "Two", "Three"]) builds.push(await buildDeck({ deckModule, outDir, profileName }));
  const [one, two, three] = builds;
  if (one === undefined || two === undefined || three === undefined) throw new Error("Three builds required");
  await writeCurrent(one.folder, one.id);
  const observed = await Promise.all([writeCurrent(one.folder, two.id), ...Array.from({ length: 40 }, () => readCurrent(one.folder))]);
  expect(observed.slice(1).every((id) => id === one.id || id === two.id)).toBe(true);
  await writeCurrent(one.folder, three.id);
  for (const built of builds) await built.release();
  // These three ids represent accepted history: only the oldest is obsolete.
  // Other complete publications cannot be inferred obsolete from an inventory.
  const pruner = new BuildPruner(one.folder);
  expect(await pruner.prune([one.id])).toEqual([one.id]);
  expect((await readdir(one.folder)).filter((file) => /^[a-f0-9]{64}$/.test(file)).sort()).toEqual([two.id, three.id].sort());
});
