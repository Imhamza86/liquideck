/**
 * The on-disk agreement between pack, push and the installed shell.
 * Builds are immutable directories named by content; only small JSON files
 * and the current pointer are replaced. A reader never sees a partial write.
 */
import { randomUUID } from "node:crypto";
import { mkdir, readFile, readdir, rename, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";

/** The shell/worker wire contract; changing it requires a shell reinstall.
 *
 * @internal
 */
export const PROTOCOL = 1;

/** The installed profile's dependencies: page settings use names, and only decks using the strip place dial actions.
 *
 * @internal
 */
export interface ProfileKey {
  /** The SDK device type the profile targets. */
  readonly deviceType: number;
  /** Page settings carry these names in this order. */
  readonly pages: readonly string[];
  /** Whether every page places the action on the device's dials. */
  readonly dials: boolean;
  /** The profile name the manifest declares. */
  readonly name: string;
}

/** Metadata carried by every immutable deck build.
 *
 * @internal
 */
export interface BuildInfo {
  /** The worker protocol the build speaks. */
  readonly protocol: number;
  /** The profile this build requires. */
  readonly profileKey: ProfileKey;
}

/** The shell's acknowledgement; its key always describes the installed shell, even on refusal.
 *
 * @internal
 */
export interface LiveStatus extends BuildInfo {
  /** The build accepted or refused. */
  readonly id: string;
  /** Whether the named build runs or was refused while the previous deck continued. */
  readonly state: "running" | "refused";
  /** Why the candidate was refused, when applicable. */
  readonly reason?: string;
  /** ISO time of this acknowledgement, used to reject stale status files. */
  readonly at: string;
}

/** A push notification also permits refusal without changing current.
 *
 * @internal
 */
export interface PushRequest {
  /** The complete build the shell should examine. */
  readonly id: string;
  /** The earliest acknowledgement this request will accept. */
  readonly at: string;
}

/** An absent file is normal before the first pack or acknowledgement; other I/O failures remain failures.
 *
 * @param path - The file to read.
 * @returns Its UTF-8 contents, or undefined only when it does not exist.
 *
 * @internal
 */
export async function readOptional(path: string): Promise<string | undefined> {
  try { return await readFile(path, "utf8"); }
  catch (error) {
    if (error instanceof Error && "code" in error && error.code === "ENOENT") return undefined;
    throw error;
  }
}

/** Read a complete JSON record, absent until its writer publishes it.
 *
 * @param path - A complete JSON record published by rename.
 * @returns The decoded record, or undefined before publication.
 *
 * @internal
 */
export async function readJson<T>(path: string): Promise<T | undefined> {
  const contents = await readOptional(path);
  return contents === undefined ? undefined : JSON.parse(contents) as T;
}

/** Replace a small record with a same-directory rename, never truncating the reader's copy.
 *
 * @param path - Destination record in an existing directory.
 * @param value - JSON-serializable plain data.
 * @returns Resolves after the atomic replacement.
 *
 * @internal
 */
export async function writeJson(path: string, value: unknown): Promise<void> {
  await atomicWrite(path, `${JSON.stringify(value, null, 2)}\n`);
}

/** Write through an unguessable sibling, cleaning it even when publication fails. */
async function atomicWrite(path: string, contents: string): Promise<void> {
  const temporary = `${path}.${randomUUID()}.tmp`;
  try {
    await writeFile(temporary, contents);
    await rename(temporary, path);
  } finally { await rm(temporary, { force: true }); }
}

/** Reject pointer paths that could escape the live folder.
 *
 * @param value - An untrusted pointer or request id.
 * @returns The validated content hash.
 * @throws Error when the value could name anything outside a build directory.
 *
 * @internal
 */
export function buildId(value: string): string {
  if (!/^[a-f0-9]{64}$/.test(value)) throw new Error("A live build id must be a SHA-256 content hash.");
  return value;
}

/** The build current names, or no build before the first pack.
 *
 * @param folder - The absolute live folder.
 * @returns The complete id, or undefined before a build is selected.
 *
 * @internal
 */
export async function readCurrent(folder: string): Promise<string | undefined> {
  const value = await readOptional(join(folder, "current"));
  return value === undefined ? undefined : buildId(value.trim());
}

/** Publish a complete build id atomically; identical pushes leave the pointer untouched.
 *
 * @param folder - The live folder, created if missing.
 * @param id - The complete build to select.
 * @returns True on replacement, false when that id was already selected.
 *
 * @internal
 */
export async function writeCurrent(folder: string, id: string): Promise<boolean> {
  buildId(id);
  await mkdir(folder, { recursive: true });
  if (await readCurrent(folder) === id) return false;
  await atomicWrite(join(folder, "current"), `${id}\n`);
  return true;
}

/** Read only the shell's published acknowledgement.
 *
 * @param folder - The absolute live folder.
 * @returns The last complete acknowledgement, or undefined before the shell answers.
 *
 * @internal
 */
export async function readStatus(folder: string): Promise<LiveStatus | undefined> {
  return readJson<LiveStatus>(join(folder, "status.json"));
}

/** Keep the accepted generation and the one it replaced, never unrelated files or staging directories.
 *
 * @param folder - The live folder owned by this project.
 * @param current - The accepted build to retain.
 * @param previous - The accepted build it replaced, when one exists.
 * @returns Resolves after removing only other content-addressed build directories.
 *
 * @internal
 */
export async function pruneBuilds(folder: string, current: string, previous?: string): Promise<void> {
  for (const entry of await readdir(folder, { withFileTypes: true })) {
    if (entry.isDirectory() && /^[a-f0-9]{64}$/.test(entry.name) && entry.name !== current && entry.name !== previous) {
      await rm(join(folder, entry.name), { recursive: true, force: true });
    }
  }
}

/** Name a reinstall trigger in terms of the user's change, or return no difference for code-only changes.
 *
 * @param installed - The fixed profile the shell was installed with.
 * @param candidate - The profile required by the new build.
 * @returns The first concrete difference, or undefined when the installed profile is sufficient.
 *
 * @internal
 */
export function profileDifference(installed: ProfileKey, candidate: ProfileKey): string | undefined {
  if (installed.deviceType !== candidate.deviceType) return "this change targets another device";
  if (installed.name !== candidate.name) return "this change changes the profile name";
  const added = candidate.pages.find((page) => !installed.pages.includes(page));
  if (added !== undefined) return `this change adds the page ${JSON.stringify(added)}`;
  const removed = installed.pages.find((page) => !candidate.pages.includes(page));
  if (removed !== undefined) return `this change removes the page ${JSON.stringify(removed)}`;
  if (installed.pages.some((page, index) => candidate.pages[index] !== page) || installed.pages.length !== candidate.pages.length) return "this change changes the page order";
  if (installed.dials !== candidate.dials) return candidate.dials ? "this change adds the first dial or strip layer" : "this change removes the last dial or strip layer";
  return undefined;
}
