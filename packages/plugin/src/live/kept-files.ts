/**
 * Where the plugin keeps a deck's kept sources, and who may write there.
 *
 * Each kept source is one JSON file,
 * `~/.local/state/liquideck/<profile name>/<kept source name>.json`, outside
 * the project and its `dist/`, so a restart, a reinstall or a clean build
 * loads what was kept. The folder is keyed by the profile name, reduced as
 * the packer reduces it, so a renamed profile starts every kept source from
 * its `initial` in a new folder and leaves the old one on disk. The path is
 * fixed under the home folder the environment names, and does not follow
 * `$XDG_STATE_HOME`, because the plugin runs with the Stream Deck app's
 * environment rather than the user's shell. When the environment names no
 * absolute home folder there is no folder: every read and write is refused
 * with the reason, so the deck's kept sources read as unavailable and
 * nothing is written anywhere.
 *
 * During a push two builds of the deck run at once, so the files have one
 * holder at a time, the build the shell has committed. A worker's files start
 * unheld: reads wait until the shell hands them over with `hold`. At the next
 * commitment the shell tells the predecessor to `release`; from then on its
 * writes are refused, which its deck logs as a save that failed, and the
 * successor is handed the files only once the predecessor's saves already
 * under way have finished. So the successor loads the predecessor's last kept
 * value, and nothing the predecessor does afterwards overwrites it. A
 * predecessor stopped mid-save can leave a save's temporary file behind; the
 * next holder removes such files when it is handed the folder, before it
 * reads or writes, since only the holder writes there.
 */
import { mkdir, readdir, rm } from "node:fs/promises";
import { isAbsolute, join } from "node:path";
import type { KeptStore } from "@liquideck/core";

import { safeFileName } from "../file-name.js";
import { atomicWrite, readOptional } from "./live-folder.js";

/**
 * The home folder kept data lives under: the `HOME` of the environment the
 * deck runs in. The rule is the one the secret store in `@liquideck/secrets`
 * follows for its folder (`secretsFolder` in `user-secrets.ts`), so both
 * stores of one deck resolve the same home, or both refuse. `HOME` is read
 * from the environment rather than `os.homedir()`, which in a worker started
 * with its own environment still names the process's real home folder.
 *
 * @param env - The environment the deck runs in.
 * @returns The home folder: `HOME`, an absolute path.
 * @throws Error when `HOME` is missing, empty or not an absolute path. The
 * message says which of the three was seen and what to set. There is no
 * folder then: no fallback to the real home folder, nor to one relative to
 * the working directory.
 *
 * @internal
 */
export function keptHome(env: Readonly<Record<string, string | undefined>>): string {
  const home = env["HOME"];
  if (home !== undefined && isAbsolute(home)) return home;
  const seen = home === undefined ? "HOME is not set" : home === "" ? "HOME is empty" : `HOME is the relative path ${JSON.stringify(home)}`;
  throw new Error(`The kept-data store cannot find its folder: ${seen}. Set HOME to the absolute path of the home folder the deck should keep its data under, in the environment the deck runs in.`);
}

/**
 * The folder a profile's kept data lives in.
 *
 * @param home - The user's home folder.
 * @param profileName - The deck's profile name, as the Stream Deck app lists
 * it; it is reduced to a file name, and a name that would reduce to `.` or
 * `..` keeps its data in `liquideck` instead, so it never leaves the folder.
 * @returns `<home>/.local/state/liquideck/<profile name>`.
 *
 * @internal
 */
export function keptFolder(home: string, profileName: string): string {
  const name = safeFileName(profileName);
  return join(home, ".local", "state", "liquideck", name === "." || name === ".." ? "liquideck" : name);
}

/**
 * A worker's kept-data files: the storage its live world reads and writes,
 * and the hand-over the shell drives.
 *
 * @internal
 */
export interface KeptFiles {
  /** The storage to give `liveWorld`, one `<name>.json` file per name. */
  readonly storage: KeptStore;
  /**
   * This worker's build is now the committed one: once any stray temporary
   * files of a save cut short are removed, reads proceed and writes are saved.
   */
  hold(): void;
  /**
   * Another build is now committed: refuse writes from now on, then resolve
   * once the saves already under way have finished.
   */
  release(): Promise<void>;
}

/**
 * Why a released build's write is refused; its deck logs it as `<name>: could not be kept: <why>`.
 *
 * @internal
 */
export const RELEASED = "another build of the deck holds its kept data now";

/** Whether a file in a kept-data folder is a save's temporary file, `<name>.json.<id>.tmp`. */
const SAVE_IN_PROGRESS = /\.json\.[^/]+\.tmp$/;

/**
 * Kept-data files in a folder, unheld until `hold`.
 *
 * @param folder - The profile's folder, from {@link keptFolder}; it is made
 * at the first save. Or why there is none, such as the error
 * {@link keptHome} throws: then every read and write is refused with it,
 * and nothing is written.
 * @returns The storage and its hand-over.
 *
 * @internal
 */
export function keptFiles(folder: string | Error): KeptFiles {
  let state: "waiting" | "holding" | "released" = "waiting";
  let markReady: () => void = () => undefined;
  /** Settles once the folder may be used: after `hold` has removed stray temporary files, or at a `release` that came first. */
  const ready = new Promise<void>((resolve) => { markReady = resolve; });
  const saving = new Set<Promise<void>>();
  /** The folder, or the reason there is none, thrown. */
  const located = (): string => {
    if (folder instanceof Error) throw folder;
    return folder;
  };
  const fileOf = (name: string): string => join(located(), `${name}.json`);

  const storage: KeptStore = {
    async read(name) {
      const file = fileOf(name);
      await ready;
      return readOptional(file);
    },
    async write(name, text) {
      const file = fileOf(name);
      if (state === "waiting") await ready;
      if (state === "released") throw new Error(RELEASED);
      // Under way from here, so a release waits for it, even while the
      // folder is still being cleared of stray temporary files.
      const save = ready.then(() => mkdir(located(), { recursive: true })).then(() => atomicWrite(file, text));
      saving.add(save);
      try { await save; }
      finally { saving.delete(save); }
    },
  };

  return {
    storage,
    hold() {
      if (state !== "waiting") return;
      state = "holding";
      // A predecessor stopped mid-save leaves its temporary file; only the
      // holder writes here, so any such file is stray once it is handed over.
      void sweep(folder).finally(markReady);
    },
    async release() {
      const held = state !== "waiting";
      state = "released";
      if (!held) markReady();
      await Promise.allSettled([...saving]);
    },
  };
}

/** Remove the stray temporary files of saves cut short in a kept-data folder; a folder that does not exist yet has none. */
async function sweep(folder: string | Error): Promise<void> {
  if (folder instanceof Error) return;
  let names: string[];
  try { names = await readdir(folder); }
  catch { return; }
  await Promise.allSettled(names.filter((name) => SAVE_IN_PROGRESS.test(name)).map((name) => rm(join(folder, name), { force: true })));
}
