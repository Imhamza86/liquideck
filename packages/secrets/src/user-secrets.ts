/**
 * The user's secret store: where a secret a source declares lives.
 *
 * One file per secret, named by the secret, in `.config/liquideck/secrets/`
 * under the user's home folder. The place is chosen so that a secret is
 * stored once and every surface reads it the same way:
 *
 * - it is outside every project, so it is never under version control and
 *   `liquideck-plugin pack`, which copies only the bundled layout and the
 *   plugin's own files, never sees it;
 * - the plugin reaches it in the environment the Stream Deck app gives it,
 *   where `HOME` is set and nothing else from a shell is, with no command
 *   to run and so no `PATH` to need;
 * - it is the user's alone: the folder is readable by the user only, and so
 *   is each file.
 *
 * The macOS Keychain was the other candidate. An item the `security`
 * command stores is readable by that same command without a prompt, so it
 * is no better hidden from the user's other processes than a private file;
 * reading it means running a command from the plugin on every refresh; an
 * item made any other way makes macOS show a permission prompt the user
 * did not expect; and it cannot be tested off a Mac. A store with the same
 * `SecretStore` shape can replace this one without a deck changing a line.
 *
 * The file is read on every refresh, so a secret stored while the deck
 * runs is used from the next one. Storing goes through the command
 * `liquideck-secrets set`, which takes the value from a pipe so it never
 * appears on a command line, in a shell history or in an agent's
 * transcript.
 */

import { chmod, mkdir, readFile, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";
import type { SecretStore } from "@liquideck/core";

/**
 * The user's secret store, which can also store a secret.
 *
 * The `liquideck-secrets set` command stores, from a pipe, and a test calls
 * `store` only against a temporary home folder. Deck code never stores: a
 * value written in code is a value in the project.
 *
 * @public
 */
export interface UserSecretStore extends SecretStore {
  /**
   * Store a secret, replacing any value stored under its name, readable by
   * the user only. Surrounding whitespace, such as the newline a pipe
   * adds, is dropped.
   *
   * @param name - The secret's name, as a source declares it.
   * @param value - The value: one line, not empty.
   * @throws RangeError when the name is not letters and digits starting
   * with a letter, or the value is empty or more than one line.
   */
  store(name: string, value: string): Promise<void>;
}

/**
 * A secret's name as a file name: core's rule for a secret's name, letters
 * and digits starting with a letter, which also keeps every name inside
 * the store's folder.
 */
const SECRET_NAME = /^[A-Za-z][A-Za-z0-9]{0,63}$/;

/** The store's folder, under the home folder as the environment names it now. */
function folder(): string {
  return join(homedir(), ".config", "liquideck", "secrets");
}

/** The file a secret is kept in, once its name is known to be one. */
function fileOf(name: string): string {
  if (!SECRET_NAME.test(name)) {
    throw new RangeError(`${JSON.stringify(name)} is not a secret's name: a secret's name is letters and digits, starting with a letter.`);
  }
  return join(folder(), name);
}

/**
 * The user's secret store: one file per secret under
 * `~/.config/liquideck/secrets/`, outside every project.
 *
 * The plugin and the dev run read it for the sources a layout names. A
 * test reads it only by handing it in, as `secretStore: userSecrets`.
 *
 * @public
 */
export const userSecrets: UserSecretStore = {
  async read(name) {
    let value: string;
    try {
      value = await readFile(fileOf(name), "utf8");
    } catch (error: unknown) {
      if (error instanceof Error && "code" in error && error.code === "ENOENT") {
        return undefined;
      }
      throw error;
    }
    const trimmed = value.trim();
    return trimmed === "" ? undefined : trimmed;
  },

  howToStore(name) {
    return `Copy it, then run \`pbpaste | pnpm exec liquideck-secrets set ${name}\` in the deck's project.`;
  },

  async store(name, value) {
    const file = fileOf(name);
    const trimmed = value.trim();
    if (trimmed === "") {
      throw new RangeError(`The value for ${name} is empty; nothing was stored.`);
    }
    if (/[\r\n]/.test(trimmed)) {
      throw new RangeError(`The value for ${name} is more than one line; nothing was stored.`);
    }
    await mkdir(folder(), { recursive: true, mode: 0o700 });
    await chmod(folder(), 0o700);
    await writeFile(file, `${trimmed}\n`, { mode: 0o600 });
    await chmod(file, 0o600);
  },
};
