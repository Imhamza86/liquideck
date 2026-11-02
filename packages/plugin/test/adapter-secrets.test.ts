/**
 * The plugin hands a source its secret from the user's store, in the
 * environment the Stream Deck app gives it (`findings/04-install-path.md`):
 * the bare system `PATH`, `HOME` and nothing else from a shell, and a
 * working directory inside the installed plugin. Here the environment is
 * replaced by exactly that for each test, the home folder is a temporary
 * one holding a sentinel stored by the `liquideck-secrets` command, and
 * the plugin folder is a temporary directory. Mounted on the fake SDK with no store
 * of its own, as the plugin's entry point mounts it, the adapter's source
 * is handed the sentinel and its key shows the data; with nothing stored,
 * the key shows no count, the failure names the secret and how to store
 * it, and the sentinel appears in no log line or key image.
 */
import { mkdtemp, rm } from "node:fs/promises";
import { homedir, tmpdir } from "node:os";
import { join } from "node:path";
import { STREAM_DECK_PLUS_XL, defineDataButton, defineSource } from "@liquideck/core";
import type { SourceLogEntry } from "@liquideck/core";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { mountLayout } from "../src/adapter.js";
import { createFakeSdk } from "./fake-sdk.js";
import { storeSecret } from "./store-secret.js";

/** A value no real secret looks like. */
const SENTINEL = "sentinel-e8b9-not-a-real-key";

/** The `PATH` the Stream Deck app starts the plugin with. */
const BARE_PATH = "/usr/bin:/bin:/usr/sbin:/sbin";

const PREFIX = "data:image/svg+xml;base64,";

const slot = { row: 0, column: 0 };

/** A client that needs the macts key, and what its fetch was handed, oldest first. */
function needingKey() {
  const handed: string[] = [];
  const definition = defineSource({
    name: "tasks",
    shape: { pastDue: "integer" },
    secrets: ["mactsApiKey"],
    fetch: ({ secrets }) => {
      handed.push(secrets.mactsApiKey);
      return Promise.resolve({ pastDue: 3 });
    },
  });
  return { definition, handed };
}

/** The past-due count, `…` before any. */
const pastDue = defineDataButton({
  accepts: { pastDue: "integer" },
  render: (data) => ({ type: "text", text: data === undefined ? "…" : String(data.pastDue) }),
});

/** The test process's own environment, put back after each test. */
const environment = { ...process.env };
const workingDirectory = process.cwd();
let home: string;
let pluginFolder: string;

/**
 * Make the process's real environment exactly `variables`. Each variable is
 * set or deleted one by one, because Node changes the environment the
 * operating system sees (and `homedir()` reads) only that way; replacing
 * `process.env` with another object would leave `HOME` pointing at the
 * real home folder.
 */
function setEnvironment(variables: Readonly<Record<string, string | undefined>>): void {
  for (const name of Object.keys(process.env)) {
    if (!(name in variables)) {
      Reflect.deleteProperty(process.env, name);
    }
  }
  for (const [name, value] of Object.entries(variables)) {
    if (value !== undefined) {
      process.env[name] = value;
    }
  }
}

beforeEach(async () => {
  home = await mkdtemp(join(tmpdir(), "liquideck-home-"));
  pluginFolder = await mkdtemp(join(tmpdir(), "liquideck-plugin-"));
  setEnvironment({ PATH: BARE_PATH, HOME: home });
  process.chdir(pluginFolder);
  // Nothing may be stored or read unless the home folder is the temporary one.
  expect(homedir()).toBe(home);
  expect(Object.keys(process.env).sort()).toEqual(["HOME", "PATH"]);
});

afterEach(async () => {
  process.chdir(workingDirectory);
  setEnvironment(environment);
  await rm(home, { recursive: true, force: true });
  await rm(pluginFolder, { recursive: true, force: true });
});

/**
 * The layout mounted on the fake SDK as the plugin mounts it, with no store
 * of its own, its slot on screen and its source log kept. The clock stands
 * still, so nothing refreshes after the first refresh at mount.
 */
function mounted() {
  const sdk = createFakeSdk();
  const tasks = needingKey();
  const logged: SourceLogEntry[] = [];
  mountLayout(
    sdk,
    { device: STREAM_DECK_PLUS_XL, keys: [{ slot, button: pastDue, source: tasks.definition }] },
    {
      ticker: { now: () => 0, after: () => () => undefined },
      sourceLog: (entry) => {
        logged.push(entry);
      },
    },
  );
  const context = sdk.appear(slot);
  return {
    handed: tasks.handed,
    image: () => Buffer.from((sdk.imageAt(context) ?? "").slice(PREFIX.length), "base64").toString("utf8"),
    logged,
  };
}

describe("the plugin's sources in the plugin's environment", () => {
  it("are handed the secret from the user's store, and the key shows the data", async () => {
    await storeSecret(home, "mactsApiKey", SENTINEL);
    const { handed, image, logged } = mounted();

    await vi.waitFor(() => {
      expect(handed).toEqual([SENTINEL]);
    });
    await vi.waitFor(() => {
      expect(image()).toContain(">3</tspan>");
    });
    expect(logged.map((entry) => entry.event)).toEqual([{ type: "data", data: { pastDue: 3 } }]);
  });

  it("fail, naming the secret and how to store it, when the store holds none, and the key shows no count", async () => {
    const { handed, image, logged } = mounted();

    await vi.waitFor(() => {
      expect(logged).toHaveLength(1);
    });
    expect(handed).toEqual([]);
    expect(logged[0]?.event).toEqual({
      type: "failure",
      message:
        'tasks needs the secret "mactsApiKey", which is not stored. Copy it, then run `pbpaste | pnpm exec liquideck-secrets set mactsApiKey` in the deck\'s project.',
    });
    expect(image()).toContain(">…</tspan>");
  });

  it("put the secret in no log line or key image", async () => {
    await storeSecret(home, "mactsApiKey", SENTINEL);
    const { image, logged } = mounted();
    await vi.waitFor(() => {
      expect(image()).toContain(">3</tspan>");
    });

    expect(JSON.stringify(logged)).not.toContain(SENTINEL);
    expect(image()).not.toContain(SENTINEL);
  });
});
