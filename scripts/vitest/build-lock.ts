/**
 * A cross-process lock for the build that tests trigger.
 *
 * `pnpm -r test` starts several Vitest runs at once, and each one's global
 * setup may decide to build. Two builds writing the same `dist/` would corrupt
 * it, so builds take this lock: one run builds while the others wait, then
 * find the output fresh.
 */

import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";

/** How long a waiter sleeps between attempts, in milliseconds. */
const POLL_MS = 100;

/** Whether a process with this id is running. */
function isAlive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return (error as NodeJS.ErrnoException).code === "EPERM";
  }
}

/** The id of the process holding the lock at `lockDir`, if it recorded one. */
function holder(lockDir: string): number | undefined {
  try {
    const pid = Number(readFileSync(join(lockDir, "pid"), "utf8"));
    return Number.isInteger(pid) ? pid : undefined;
  } catch {
    return undefined;
  }
}

/**
 * Run `action` while holding the lock at `lockDir`, waiting for any other
 * process that holds it. A lock left by a process that has died is taken over.
 *
 * @param lockDir - A directory path that exists only while the lock is held; its parent must exist.
 * @param action - The work to serialize. It is not run until the lock is held.
 * @returns What `action` returns; the lock is released whether it returns or throws.
 */
export async function withLock<T>(lockDir: string, action: () => T | Promise<T>): Promise<T> {
  for (;;) {
    try {
      mkdirSync(lockDir);
      break;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error;
      const pid = holder(lockDir);
      if (pid !== undefined && !isAlive(pid)) rmSync(lockDir, { recursive: true, force: true });
      else await new Promise((done) => setTimeout(done, POLL_MS));
    }
  }
  try {
    writeFileSync(join(lockDir, "pid"), String(process.pid));
    return await action();
  } finally {
    rmSync(lockDir, { recursive: true, force: true });
  }
}
