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
