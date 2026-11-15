/** A project that cannot be returned remains the fixture writer's responsibility. */
import { mkdtemp, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, expect, it, vi } from "vitest";

vi.mock("node:fs/promises", async (original) => {
  const fs = await original<typeof import("node:fs/promises")>();
  return { ...fs, writeFile: vi.fn().mockRejectedValue(new Error("write failed")) };
});
import { writeProject } from "./project.js";

let parent: string | undefined;
afterEach(async () => {
  vi.unstubAllEnvs();
  if (parent !== undefined) await rm(parent, { recursive: true, force: true });
});

it("removes an unfinished project without removing its neighbor", async () => {
  parent = await mkdtemp(join(tmpdir(), "project-cleanup-test-"));
  const fs = await vi.importActual<typeof import("node:fs/promises")>("node:fs/promises");
  await fs.writeFile(join(parent, "neighbor"), "keep");
  vi.stubEnv("TMPDIR", parent);
  await expect(writeProject({ "src/deck.ts": "deck" })).rejects.toThrow("write failed");
  expect(await readdir(parent)).toEqual(["neighbor"]);
});
