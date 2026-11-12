/**
 * The plugin's kept-data files and their hand-over between a push's two
 * builds. Expectations come from `docs/research/kept-sources.md` §3: the
 * folder `~/.local/state/liquideck/<profile name>/`, the profile name reduced
 * as the packer reduces it; one `<name>.json` per kept source, replaced
 * whole by a same-folder rename; one holder at a time, the committed build,
 * whose successor reads only after the predecessor's writes have stopped.
 * The guide that documents the storage location gives the same path, and
 * says a renamed profile starts from `initial`.
 *
 * @see ../../../../docs/research/kept-sources.md
 * @see ../../../../docs/kept-sources.md
 */
import { readFileSync } from "node:fs";
import { homedir } from "node:os";
import { mkdir, mkdtemp, readdir, readFile, rm, writeFile, chmod } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";

import { RELEASED, keptFiles, keptFolder, keptHome } from "../../src/live/kept-files.js";

const cleanup: string[] = [];
afterEach(async () => { for (const path of cleanup.splice(0)) await rm(path, { recursive: true, force: true }); });

/** An empty temporary folder standing in for a profile's kept-data folder. */
async function folder(): Promise<string> {
  const root = await mkdtemp(join(tmpdir(), "kept-files-"));
  cleanup.push(root);
  return join(root, "kept-deck");
}

/** Whether a promise has settled after the current turn's I/O has had a chance to run. */
async function settled(promise: Promise<unknown>): Promise<boolean> {
  let done = false;
  void promise.then(() => { done = true; }, () => { done = true; });
  await new Promise((resolve) => setTimeout(resolve, 50));
  return done;
}

describe("keptFolder", () => {
  it("is ~/.local/state/liquideck/<profile name>", () => {
    expect(keptFolder("/Users/someone", "my-deck")).toBe("/Users/someone/.local/state/liquideck/my-deck");
  });

  it("reduces the profile name as the packer does, so a scoped name stays one folder", () => {
    expect(keptFolder("/Users/someone", "@scope/deck")).toBe("/Users/someone/.local/state/liquideck/-scope-deck");
    expect(keptFolder("/Users/someone", "")).toBe("/Users/someone/.local/state/liquideck/liquideck");
  });

  it("never leaves the liquideck folder for a name of . or ..", () => {
    expect(keptFolder("/Users/someone", "..")).toBe("/Users/someone/.local/state/liquideck/liquideck");
    expect(keptFolder("/Users/someone", ".")).toBe("/Users/someone/.local/state/liquideck/liquideck");
  });

  it("is the path the guide documents, which says a renamed profile starts from initial", () => {
    const guide = readFileSync(new URL("../../../../docs/kept-sources.md", import.meta.url), "utf8");
    expect(guide).toContain("~/.local/state/liquideck/<profile name>/<kept source name>.json");
    // Compared with its line breaks as spaces, so the guide may be wrapped anew.
    expect(guide.replaceAll(/\s+/g, " ")).toContain("**The folder is keyed by the profile name.** A renamed profile is a new folder: every kept source starts from its `initial` there");
  });
});

describe("keptHome", () => {
  it("is the home folder the environment names", () => {
    expect(keptHome({ HOME: "/Users/someone" })).toBe("/Users/someone");
  });

  it.each([["unset", undefined], ["empty", ""], ["relative", "someone"]])("is the user's home folder when HOME is %s, never a folder under the working directory", (_, home) => {
    expect(keptHome({ HOME: home })).toBe(homedir());
  });
});

describe("keptFiles", () => {
  it("reads nothing for a name never kept", async () => {
    const files = keptFiles(await folder());
    files.hold();
    expect(await files.storage.read("count")).toBeUndefined();
  });

  it("keeps each name in <name>.json, making the folder at the first save and leaving no temporary file", async () => {
    const path = await folder();
    const files = keptFiles(path);
    files.hold();
    await files.storage.write("count", '{"n":1}');
    await files.storage.write("count", '{"n":2}');
    expect(await readFile(join(path, "count.json"), "utf8")).toBe('{"n":2}');
    expect(await files.storage.read("count")).toBe('{"n":2}');
    expect(await readdir(path)).toEqual(["count.json"]);
  });

  it("keeps a set-aside name beside it as <name>.set-aside.json", async () => {
    const path = await folder();
    const files = keptFiles(path);
    files.hold();
    await files.storage.write("count.set-aside", '{"n":"three"}');
    expect(await readFile(join(path, "count.set-aside.json"), "utf8")).toBe('{"n":"three"}');
  });

  it("makes a read wait until the build holds the files, so it loads what its predecessor kept last", async () => {
    const path = await folder();
    await mkdir(path);
    await writeFile(join(path, "count.json"), '{"n":1}');
    const files = keptFiles(path);
    const read = files.storage.read("count");
    expect(await settled(read)).toBe(false);
    // The predecessor keeps a later value before the hand-over.
    await writeFile(join(path, "count.json"), '{"n":2}');
    files.hold();
    expect(await read).toBe('{"n":2}');
  });

  it("refuses writes once released, and leaves the file as last kept", async () => {
    const path = await folder();
    const files = keptFiles(path);
    files.hold();
    await files.storage.write("count", '{"n":100}');
    await files.release();
    await expect(files.storage.write("count", '{"n":200}')).rejects.toThrow(RELEASED);
    expect(RELEASED).toBe("another build of the deck holds its kept data now");
    expect(await readFile(join(path, "count.json"), "utf8")).toBe('{"n":100}');
  });

  it("resolves release only once the saves already under way have finished", async () => {
    const path = await folder();
    const files = keptFiles(path);
    files.hold();
    const order: string[] = [];
    // A save does file system work, which finishes on a later turn than any
    // promise that does none; a release that did not wait would come first.
    const saving = files.storage.write("count", '{"n":100}').then(() => { order.push("saved"); });
    await files.release();
    order.push("released");
    expect(order).toEqual(["saved", "released"]);
    expect(readFileSync(join(path, "count.json"), "utf8")).toBe('{"n":100}');
    await saving;
  });

  it("refuses a kept source whose name differs from another's only by case, which would share its file", async () => {
    const path = await folder();
    const files = keptFiles(path);
    files.hold();
    await files.storage.write("focus", '{"n":1}');
    const refusal = 'the kept sources "focus" and "Focus" differ only by case, so they would share one file; rename one of them';
    await expect(files.storage.read("Focus")).rejects.toThrow(refusal);
    await expect(files.storage.write("Focus", '{"n":2}')).rejects.toThrow(refusal);
    await expect(files.storage.write("Focus.set-aside", "{}")).rejects.toThrow(refusal);
    expect(await readFile(join(path, "focus.json"), "utf8")).toBe('{"n":1}');
    await files.storage.write("focus.set-aside", "{}");
    expect(await files.storage.read("focus")).toBe('{"n":1}');
  });

  it("rejects a read the file system refuses, rather than reporting nothing kept", async () => {
    const path = await folder();
    await mkdir(path);
    await writeFile(join(path, "count.json"), '{"n":1}');
    await chmod(join(path, "count.json"), 0o000);
    const files = keptFiles(path);
    files.hold();
    await expect(files.storage.read("count")).rejects.toThrow(/EACCES/);
  });

  it("rejects a save the file system refuses", async () => {
    const path = await folder();
    await mkdir(path);
    await chmod(path, 0o500);
    const files = keptFiles(path);
    files.hold();
    await expect(files.storage.write("count", '{"n":1}')).rejects.toThrow(/EACCES/);
    await chmod(path, 0o700);
  });
});
