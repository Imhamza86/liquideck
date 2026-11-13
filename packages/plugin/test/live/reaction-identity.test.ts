/** Reading identity follows its dependencies, so unrelated effects cannot reset push history. */
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { afterEach, expect, it } from "vitest";
import { readingIdentities } from "../../src/live/reaction-identity.js";

const cleanup: string[] = [];
afterEach(async () => { for (const path of cleanup.splice(0)) await rm(path, { recursive: true, force: true }); });

/** Only syntax is inspected: this project never executes a source or action. */
async function fingerprint(read = "view.data(calendar).value?.on", effect = "first", declaration = "") {
  const scratch = new URL("../../../../scratch/", import.meta.url).pathname;
  await mkdir(scratch, { recursive: true });
  const root = await mkdtemp(join(scratch, "reading-identity-"));
  cleanup.push(root);
  const path = join(root, "deck.ts");
  await writeFile(path, `import { reaction as onEntry } from '@liquideck/core';
    const calendar = { name: 'calendar' };
    ${declaration}
    const current = view => ${read};
    const light = () => ${JSON.stringify(effect)};
    export const lights = onEntry({name:'lights', read:view => current(view), enter:light()});`);
  const identities = readingIdentities(path);
  return identities.stamp(path)?.match(/liquideck\.reaction-reading\*\/\s+"([a-f0-9]+)"/u)?.[1];
}

it("keeps a reading through unrelated effects and declarations", async () => {
  const original = await fingerprint();
  expect(original).toBeDefined();
  expect(await fingerprint(undefined, "second", "const unrelated = 123;")).toBe(original);
});

it("changes identity when the same read wrapper's helper derives a different item", async () => {
  expect(await fingerprint("view.data(calendar).value?.other")).not.toBe(await fingerprint());
});

it("changes identity when a captured constant changes", async () => {
  expect(await fingerprint("view.data(calendar).value?.on === expected", undefined, "const expected = true;")).not.toBe(await fingerprint("view.data(calendar).value?.on === expected", undefined, "const expected = false;"));
});

it("does not invent a reading identity for a function returned by an unresolved factory", async () => {
  const scratch = new URL("../../../../scratch/", import.meta.url).pathname;
  await mkdir(scratch, { recursive: true });
  const root = await mkdtemp(join(scratch, "reading-identity-"));
  cleanup.push(root);
  const path = join(root, "deck.ts");
  await writeFile(path, `import { reaction } from '@liquideck/core';
    const makeRead = () => view => view.now.getTime() > 0 ? 'on' : undefined;
    export const lights = reaction({ name: 'lights', read: makeRead(), enter: [] });`);
  expect(readingIdentities(path).stamp(path)).toContain("liquideck.reaction-reading*/ undefined");
});

/** Source transport details do not change the meaning of a derived item. */
async function contractIdentity(kind: string, name: string, shape: string, fetch = "1") {
  const root = await mkdtemp(join(new URL("../../../../scratch/", import.meta.url).pathname, "contract-identity-"));
  cleanup.push(root);
  const path = join(root, "deck.ts");
  await writeFile(path, `import { reaction, defineSource, defineFeed, defineKeptSource } from '@liquideck/core';
    const source = ${kind}({name:${JSON.stringify(name)}, shape:${shape}, fetch:async()=>({n:${fetch}}), connect:async()=>{}, initial:{n:1}});
    export const mode = reaction({name:'mode', read:view=>view.data(source).value, enter:[]});`);
  return readingIdentities(path).stamp(path)?.match(/liquideck\.reaction-reading\*\/\s+"([a-f0-9]+)"/u)?.[1];
}

it.each(["name", "shape", "kind"])("changes the reading identity when a source's %s changes", async changed => {
  const before = await contractIdentity("defineSource", "count", '{n:"integer"}');
  const after = await contractIdentity(changed === "kind" ? "defineKeptSource" : "defineSource", changed === "name" ? "other" : "count", changed === "shape" ? '{n:"number"}' : '{n:"integer"}');
  expect(before).toBeDefined(); expect(after).not.toBe(before);
});
it("preserves the reading identity when only source transport changes", async () => {
  expect(await contractIdentity("defineSource", "count", '{n:"integer"}', "2")).toBe(await contractIdentity("defineSource", "count", '{n:"integer"}'));
});
