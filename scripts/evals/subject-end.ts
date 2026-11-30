/**
 * The subject's filesystem is evidence. Every entry, including installed
 * and hidden files, is frozen outside the project at first turn admission
 * and after each recorded turn. Turn admission and grading compare contents
 * and mutation metadata, never atime. Links are recorded without following
 * them. Grading requires the snapshot of a recorded turn.
 */
import { createHash } from "node:crypto";
import { constants } from "node:fs";
import { lstat, open, readFile, readdir, readlink, rm, writeFile } from "node:fs/promises";
import { realpathSync } from "node:fs";
import { join, resolve } from "node:path";
import { isDeepStrictEqual } from "node:util";

import { isRecord } from "../fixtures/scenario.ts";
import { installPublicationFile, readPublicationFile } from "./immutable-file.ts";
import type { RunPaths, RunRecord, SubjectEnd } from "./run-dir.ts";

/** The sole cwd for observer commands; study paths are always absolute. */
export const OBSERVER_CWD = realpathSync(new URL("../../", import.meta.url));

/** An entry's identity and mutation metadata; reads may change atime freely. */
interface Entry {
  readonly kind: "file" | "directory" | "link";
  readonly value: string;
  readonly mtime: string;
  readonly ctime: string;
  readonly mode: string;
  readonly inode: string;
}

/** Hashes evidence without retaining its bytes in the run record. */
function digest(value: string | Buffer): string {
  return createHash("sha256").update(value).digest("hex");
}

/** Refuse a command launched from anywhere but this checkout's physical root. */
export function assertObserverCwd(cwd = process.cwd()): void {
  if (realpathSync(cwd) !== OBSERVER_CWD) {
    throw new Error(`Grading and observation require worktree cwd ${OBSERVER_CWD}, with absolute study paths.`);
  }
}

/** Read all entries without following symbolic links or ignoring any subtree. */
async function entries(project: string, endedAt: string): Promise<Record<string, Entry>> {
  const found: Record<string, Entry> = {};
  const endMs = Date.parse(endedAt);
  if (!Number.isFinite(endMs)) throw new Error("Invalid subject end time.");
  const visit = async (path: string, name: string): Promise<void> => {
    const stat = await lstat(path, { bigint: true });
    // ISO timestamps record milliseconds; the snapshot retains nanosecond
    // precision to detect subsequent writes within that same millisecond.
    if (stat.mtimeNs / 1_000_000n > BigInt(endMs) || stat.ctimeNs / 1_000_000n > BigInt(endMs)) {
      throw new Error(`${path} changed after the subject ended at ${endedAt}.`);
    }
    const kind = stat.isSymbolicLink() ? "link" : stat.isDirectory() ? "directory" : stat.isFile() ? "file" : undefined;
    if (kind === undefined) throw new Error(`Cannot freeze unsupported project entry ${path}.`);
    let value = kind === "link" ? await readlink(path) : "";
    if (kind === "file") {
      // Refuse a link swapped into a regular-file path between lstat and open.
      const file = await open(path, constants.O_RDONLY | constants.O_NOFOLLOW);
      try { value = digest(await file.readFile()); } finally { await file.close(); }
    }
    // Filenames are own data keys, never inherited setters such as __proto__.
    // Keep the ordinary object prototype so its JSON round trip compares equal.
    Object.defineProperty(found, name, { enumerable: true, value: { kind, value, mtime: String(stat.mtimeNs), ctime: String(stat.ctimeNs), mode: String(stat.mode), inode: String(stat.ino) } });
    if (kind === "directory") {
      for (const child of (await readdir(path)).sort()) await visit(join(path, child), name === "" ? child : `${name}/${child}`);
    }
    const after = await lstat(path, { bigint: true });
    if (stat.ctimeNs !== after.ctimeNs || stat.mtimeNs !== after.mtimeNs || stat.ino !== after.ino) throw new Error(`${path} changed while the subject-end inventory was read.`);
  };
  if ((await lstat(project)).isSymbolicLink()) throw new Error("The study project must not be a symlink.");
  await visit(project, "");
  return found;
}

/** Freeze a completed subject turn; a later turn replaces this reference. */
export async function freezeSubject(paths: RunPaths, at: string): Promise<SubjectEnd> {
  const manifest = JSON.stringify(await entries(paths.project, at));
  await writeFile(join(paths.dir, "subject-end.json"), manifest);
  return { at, manifestSha256: digest(manifest) };
}

/** Compare exact filesystem identity, including mutations within the snapshot's timestamp. */
async function matchesSnapshot(project: string, at: string, manifest: string): Promise<boolean> {
  return isDeepStrictEqual(await entries(project, at), JSON.parse(manifest));
}

/** Refuse contaminated or missing evidence before publishing any grading. */
export async function assertSubjectUnchanged(paths: RunPaths, end: SubjectEnd | undefined): Promise<void> {
  if (end === undefined) throw new Error("Refusing grading: no subject-end snapshot; historical runs remain unchanged.");
  const manifest = await readFile(join(paths.dir, "subject-end.json"), "utf8");
  if (digest(manifest) !== end.manifestSha256) throw new Error("The subject-end snapshot has changed.");
  if (!await matchesSnapshot(paths.project, end.at, manifest)) throw new Error("The study project changed after the subject ended.");
}

/**
 * Admit only a snapshot published by the last recorded turn. A fresh run
 * gets a separate baseline so a failed first attempt cannot become grading evidence.
 *
 * @internal
 */
export async function assertTurnSubject(paths: RunPaths, record: RunRecord): Promise<void> {
  const { subjectEnd, turns } = record;
  if (subjectEnd !== undefined || turns.length > 0) {
    if (turns.length === 0 || subjectEnd?.turnNumber !== turns.length) {
      throw new Error("The subject-end snapshot is not from the last recorded turn.");
    }
    await assertSubjectUnchanged(paths, subjectEnd);
    return;
  }
  const file = join(paths.dir, "subject-start.json");
  const manifest = await readPublicationFile(file);
  if (manifest !== null) {
    if (!await matchesSnapshot(paths.project, new Date().toISOString(), manifest)) {
      throw new Error("The project changed after its first turn was admitted.");
    }
    return;
  }
  const transcript = await lstat(paths.transcript).catch((error: unknown) => {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") {
      return undefined;
    }
    throw error;
  });
  // Existing runs without a starting snapshot can establish one only before any attempt.
  if (transcript !== undefined) {
    throw new Error("An earlier attempt has a transcript and no starting snapshot.");
  }
  await installPublicationFile(file, JSON.stringify(await entries(paths.project, record.preparedAt)));
}

/** Invalidate previous scoring only once a new subject turn or scoring pass is admitted. */
export async function beginScoring(paths: RunPaths): Promise<void> {
  await rm(join(paths.dir, "sealed-scored.json"), { force: true });
}

/** Bind the scoring receipt to the source identity and all recorded run facts. */
async function scoredIdentity(paths: RunPaths, end: SubjectEnd | undefined) {
  const artifact = async (name: string): Promise<string | null> => readFile(join(paths.dir, name)).then(digest, (error: unknown) => {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return null;
    throw error;
  });
  return { subjectEnd: end, runRecordSha256: digest(await readFile(paths.record)), mechanicalSha256: await artifact("mechanical-results.json"), claimsSha256: await artifact("window-claims.json") };
}

/** Prepare the same receipt binding for exact bytes before publishing any artifact. */
export async function prepareScored(paths: RunPaths, end: SubjectEnd, resultsFile: string, mechanical: string, claims: string): Promise<string> {
  await assertSubjectUnchanged(paths, end);
  return JSON.stringify({ subjectEnd: end, runRecordSha256: digest(await readFile(paths.record)), mechanicalSha256: digest(mechanical), claimsSha256: digest(claims), resultsFile: resolve(resultsFile) });
}

/** Retain proof that sealed scoring completed on precisely this subject end. */
export async function recordScored(paths: RunPaths, end: SubjectEnd, resultsFile?: string): Promise<void> {
  await assertSubjectUnchanged(paths, end);
  await writeFile(join(paths.dir, "sealed-scored.json"), JSON.stringify({ ...await scoredIdentity(paths, end), resultsFile: resultsFile === undefined ? null : resolve(resultsFile) }));
}

/** Final hand grading follows sealed scoring, never the other way round. */
export async function assertScored(paths: RunPaths, end: SubjectEnd | undefined, resultsFile?: string): Promise<void> {
  await assertSubjectUnchanged(paths, end);
  const receipt: unknown = JSON.parse(await readFile(join(paths.dir, "sealed-scored.json"), "utf8").catch(() => "null"));
  if (!isRecord(receipt)) throw new Error("Refusing final grading: sealed scoring must finish on the current subject end first.");
  const { resultsFile: recordedFile, ...identity } = receipt;
  if (!isDeepStrictEqual(identity, await scoredIdentity(paths, end)) || (resultsFile !== undefined && recordedFile !== resolve(resultsFile))) throw new Error("Refusing final grading: sealed scoring must finish on this run, source and results file first.");
}
