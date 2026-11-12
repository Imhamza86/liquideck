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
 * environment rather than the user's shell.
 *
 * During a push two builds of the deck run at once, so the files have one
 * holder at a time, the build the shell has committed. A worker's files start
 * unheld: reads wait until the shell hands them over with `hold`. At the next
 * commitment the shell tells the predecessor to `release`; from then on its
 * writes are refused, which its deck logs as a save that failed, and the
 * successor is handed the files only once the predecessor's saves already
 * under way have finished. So the successor loads the predecessor's last kept
 * value, and nothing the predecessor does afterwards overwrites it.
 */
import { mkdir } from "node:fs/promises";
import { homedir } from "node:os";
import { isAbsolute, join } from "node:path";
import type { KeptStore } from "@liquideck/core";

import { safeFileName } from "../file-name.js";
import { atomicWrite, readOptional } from "./live-folder.js";

/**
 * The home folder kept data lives under: the one the environment names, when
 * it names an absolute path. An unset, empty or relative `HOME` would put the
 * folder under whatever the working directory is, so the user's home folder
 * is used instead. `os.homedir()` reads the process's own environment, which
 * a worker given its own does not change, so the environment is read first.
 *
 * @param env - The environment the deck runs with.
 * @returns An absolute home folder.
 *
 * @internal
 */
export function keptHome(env: Readonly<Record<string, string | undefined>>): string {
  const home = env["HOME"];
  return home !== undefined && isAbsolute(home) ? home : homedir();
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
  /** This worker's build is now the committed one: reads may proceed, and writes are saved. */
  hold(): void;
  /**
   * Another build is now committed: refuse writes from now on, then resolve
   * once the saves already under way have finished.
   */
  release(): Promise<void>;
}

/** Why a released build's write is refused; its deck logs it as `<name>: could not be kept: <why>`. */
export const RELEASED = "another build of the deck holds its kept data now";

/** What a set-aside name adds to its kept source's name; it is kept beside it. */
const SET_ASIDE = ".set-aside";

/**
 * Kept-data files in a folder, unheld until `hold`.
 *
 * @param folder - The profile's folder, from {@link keptFolder}; it is made at the first save.
 * @returns The storage and its hand-over.
 *
 * @internal
 */
export function keptFiles(folder: string): KeptFiles {
  let state: "waiting" | "holding" | "released" = "waiting";
  let held: () => void = () => undefined;
  const holding = new Promise<void>((resolve) => { held = resolve; });
  const saving = new Set<Promise<void>>();
  const fileOf = (name: string): string => join(folder, `${name}.json`);
  /** The kept source names used so far, by their lower case. */
  const names = new Map<string, string>();
  /**
   * Refuse a name that differs from one already used only by case: on a
   * volume that ignores case, as macOS's does by default, both would share
   * one file and overwrite each other.
   */
  const claim = (name: string): void => {
    const source = name.endsWith(SET_ASIDE) ? name.slice(0, -SET_ASIDE.length) : name;
    const folded = source.toLowerCase();
    const other = names.get(folded);
    if (other === undefined) names.set(folded, source);
    else if (other !== source) {
      throw new Error(`the kept sources ${JSON.stringify(other)} and ${JSON.stringify(source)} differ only by case, so they would share one file; rename one of them`);
    }
  };

  const storage: KeptStore = {
    async read(name) {
      claim(name);
      if (state === "waiting") await holding;
      return readOptional(fileOf(name));
    },
    async write(name, text) {
      claim(name);
      if (state === "waiting") await holding;
      if (state === "released") throw new Error(RELEASED);
      const save = mkdir(folder, { recursive: true }).then(() => atomicWrite(fileOf(name), text));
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
      held();
    },
    async release() {
      state = "released";
      held();
      await Promise.allSettled([...saving]);
    },
  };
}
