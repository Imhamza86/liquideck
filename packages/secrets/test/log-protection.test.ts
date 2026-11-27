/** Legacy credentials still protect a real mount's diagnostics during an upgrade. */
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { STREAM_DECK_PLUS_XL, at, defineDeck, defineKeptSource, defineSource, key, liveWorld, mountDeck, page } from "@liquideck/core";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import { storeSecret, userSecrets } from "../src/user-secrets.js";

let home: string;

beforeEach(async () => {
  home = await mkdtemp(join(tmpdir(), "liquideck-log-home-"));
  vi.stubEnv("HOME", home);
});

afterEach(async () => {
  vi.unstubAllEnvs();
  await rm(home, { recursive: true, force: true });
});

it.each(["legacy only", "replaced during upgrade"])("protects a credential in a kept-data diagnostic when %s", async (scenario) => {
  const name = "apiToken";
  const legacy = 'fixture-legacy-"token';
  const current = "fixture-current-token";
  const folder = join(home, ".config", "liquideck", "secrets");
  await mkdir(folder, { recursive: true });
  await writeFile(join(folder, name), legacy, { mode: 0o600 });
  await storeSecret("ApiToken", "fixture-other-spelling");
  const replaced = scenario === "replaced during upgrade";
  if (replaced) {
    await storeSecret(name, current);
  }

  // A malformed kept record can echo a credential from before this mount.
  const kept = defineKeptSource({ name: "kept", shape: { n: "integer" }, initial: { n: 0 } });
  const received: string[] = [];
  const source = defineSource({ name: "source", cadenceMs: 1_000, secrets: [name], shape: {}, fetch: ({ secrets }) => {
    received.push(secrets.apiToken);
    return Promise.resolve({});
  } });
  const lines: string[] = [];
  const view = key({ read: (view) => {
    view.data(source);
    return view.data(kept);
  }, show: () => null });
  const world = liveWorld({ secrets: userSecrets, kept: {
    read: () => Promise.resolve(JSON.stringify({ n: replaced ? `${legacy} ${current}` : legacy })),
    write: () => Promise.resolve(),
  } });
  const deck = mountDeck(defineDeck({ device: STREAM_DECK_PLUS_XL, pages: [page("p", [at(0, 0, view)])] }), {
    at: new Date(0), world, log: (line) => { lines.push(line); },
  });
  try {
    await expect.poll(() => lines.join("\n")).toContain("kept:");
    if (replaced) {
      await expect.poll(() => received).toEqual([current]);
    } else {
      await expect.poll(() => lines.join("\n")).toContain('needs the secret "apiToken"');
      expect(received).toEqual([]);
    }
    expect(lines.join("\n")).toContain("[secret apiToken");
    expect(lines.join("\n")).not.toContain(legacy);
    expect(lines.join("\n")).not.toContain(JSON.stringify(legacy).slice(1, -1));
    expect(lines.join("\n")).not.toContain(current);
  } finally {
    deck.stop();
  }
});
