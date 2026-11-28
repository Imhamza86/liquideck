/**
 * Serialize test runs, their builds, and the workspace check in one checkout.
 * A manually started workspace build does not take this lock. Test runs retain
 * ownership until teardown; a build they start runs in its own process group
 * so it keeps ownership after its starter dies. A reused process or group id
 * can look alive, so a bounded wait reports the owner for manual recovery.
 */
import { spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { existsSync, mkdirSync, readdirSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

/** Allow a cold build or a test run to finish, but never wait forever. */
const WAIT_MS = 15 * 60 * 1000;
/** Delay between ownership checks. */
const POLL_MS = 100;
/** A lock can protect a running test even after its build has finished. */
const RECOVERY = "A test run or build may still be running. Delete the lock directory only once no test run or build in this checkout is active, then retry.";
/** An owner records its PID and acquisition, plus the group for a supervised build. */
const OWNER = /^owner-(\d+)-(?:g(\d+)-)?(.+)$/;

/** Only ESRCH proves that a process or process group no longer exists. */
function isAlive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return (error as NodeJS.ErrnoException).code !== "ESRCH";
  }
}

/** Ownership of the lock, including any build process group it started. */
export interface BuildLock {
  /** Identifies this acquisition to the Vitest process launched by the check. */
  readonly token: string;
  /** Run a build in a recorded process group, waiting for the group to finish. */
  run(command: string, args: readonly string[], options?: { cwd?: string; env?: NodeJS.ProcessEnv }): Promise<void>;
  /** Release ownership after the test run and any build process group have ended. */
  release(): void;
}

/** Verify the gate still owns the output its Vitest child is about to use. */
export function assertSharedLock(lockDir: string, token: string): void {
  const entries = existsSync(lockDir) ? readdirSync(lockDir) : [];
  const match = entries.length === 1 ? OWNER.exec(entries[0] ?? "") : null;
  const pid = Number(match?.[1]);
  if (match?.[3] !== token || !Number.isSafeInteger(pid) || pid <= 0 || !isAlive(pid)) {
    throw new Error("The workspace check does not own the build lock; retry pnpm run check.");
  }
}

/**
 * Acquire the checkout lock. A dead owner is reclaimed only after its
 * recorded process group also disappears.
 *
 * @param lockDir - Lock location; its parent must already exist.
 * @param waitMs - Maximum time to wait for ownership or a build group.
 * @param signal - Lets an interrupted gate withdraw while waiting for ownership.
 */
export async function acquireLock(lockDir: string, waitMs = WAIT_MS, signal?: AbortSignal): Promise<BuildLock> {
  const token = randomUUID();
  let owner = `owner-${String(process.pid)}-${token}`;
  let group: number | undefined;
  const privateDir = `${lockDir}.${token}.tmp`;
  const deadline = Date.now() + waitMs;
  let observed = "no recognized owner";
  mkdirSync(privateDir);
  try {
    writeFileSync(join(privateDir, owner), "");
    for (;;) {
      signal?.throwIfAborted();
      try {
        // POSIX rename can replace an empty directory; preserve a visible old lock.
        if (!existsSync(lockDir)) {
          renameSync(privateDir, lockDir);
          break;
        }
        const entries = readdirSync(lockDir);
        observed = entries.join(", ") || "no owner entry";
        const match = entries.length === 1 ? OWNER.exec(entries[0] ?? "") : null;
        const pid = Number(match?.[1]);
        const pgid = match?.[2] === undefined ? undefined : Number(match[2]);
        if (match !== null && Number.isSafeInteger(pid) && pid > 0 && (pgid === undefined || (Number.isSafeInteger(pgid) && pgid > 0)) && !isAlive(pid) && (pgid === undefined || !isAlive(-pgid))) {
          renameSync(join(lockDir, match[0]), join(lockDir, owner));
          break;
        }
      } catch (error) {
        const code = (error as NodeJS.ErrnoException).code;
        if (code !== "ENOENT" && code !== "EEXIST" && code !== "ENOTEMPTY") throw error;
      }
      if (Date.now() >= deadline) {
        throw new Error(`Build lock ${lockDir} may be stuck (owner and process group: ${observed}, possibly reused ids). ${RECOVERY}`);
      }
      await new Promise((done) => setTimeout(done, POLL_MS));
    }
  } finally {
    rmSync(privateDir, { recursive: true, force: true });
  }

  return {
    token,
    async run(command, args, options = {}) {
      const runner = fileURLToPath(new URL("./build-process.ts", import.meta.url));
      const child = spawn(process.execPath, [runner, command, ...args], {
        ...options, detached: true, stdio: ["pipe", "inherit", "inherit"],
      });
      child.stdin.on("error", () => { /* The runner's exit reports a failed handoff. */ });
      const finished = new Promise<void>((resolve, reject) => {
        child.once("error", reject);
        child.once("exit", (code, signal) => {
          if (code === 0) resolve();
          else reject(new Error(`${command} failed (exit ${String(code)}, signal ${String(signal)}).`));
        });
      });
      if (child.pid === undefined) {
        child.stdin.destroy();
        await finished;
        throw new Error(`Could not start ${command}.`);
      }
      group = child.pid;
      const nextOwner = `owner-${String(process.pid)}-g${String(group)}-${token}`;
      try {
        renameSync(join(lockDir, owner), join(lockDir, nextOwner));
        owner = nextOwner;
        child.stdin.end("start");
      } catch (error) {
        child.stdin.destroy();
        child.kill("SIGKILL");
        await finished.catch(() => { /* The publication error is the cause to report. */ });
        throw error;
      }
      let timer: NodeJS.Timeout | undefined;
      try {
        await Promise.race([
          finished,
          new Promise<never>((_resolve, reject) => {
            timer = setTimeout(() => {
              child.unref();
              reject(new Error(`Build process group ${String(group)} exceeded the wait for lock ${lockDir} (${owner}). ${RECOVERY}`));
            }, waitMs);
          }),
        ]);
      } finally {
        clearTimeout(timer);
      }
      const groupDeadline = Date.now() + waitMs;
      while (isAlive(-group)) {
        if (Date.now() >= groupDeadline) throw new Error(`Build process group ${String(group)} is still alive for lock ${lockDir} (${owner}). ${RECOVERY}`);
        await new Promise((done) => setTimeout(done, POLL_MS));
      }
      const idleOwner = `owner-${String(process.pid)}-${token}`;
      renameSync(join(lockDir, owner), join(lockDir, idleOwner));
      owner = idleOwner;
      group = undefined;
    },
    release() {
      if (group !== undefined && isAlive(-group)) {
        throw new Error(`Build process group ${String(group)} is still alive; retaining lock ${lockDir} (${owner}). ${RECOVERY}`);
      }
      const entries = readdirSync(lockDir);
      if (entries.length !== 1 || entries[0] !== owner) throw new Error(`Build lock ownership changed at ${lockDir}; inspect it before retrying.`);
      const released = `${lockDir}.${token}.released`;
      renameSync(lockDir, released);
      rmSync(released, { recursive: true, force: true });
    },
  };
}

/** Preserve the original failure when releasing the lock also fails. */
export function releaseAfterError(holder: BuildLock, error: unknown): never {
  try {
    holder.release();
  } catch (releaseError) {
    const original = error instanceof Error ? error.message : String(error);
    const detail = releaseError instanceof Error ? releaseError.message : String(releaseError);
    throw new AggregateError([error, releaseError], `${original}\nCould not release the build lock: ${detail}`, { cause: releaseError });
  }
  throw error;
}

/** Run an action while holding the checkout lock. */
export async function withLock<T>(lockDir: string, action: (holder: BuildLock) => T | Promise<T>, waitMs = WAIT_MS, signal?: AbortSignal): Promise<T> {
  const holder = await acquireLock(lockDir, waitMs, signal);
  let result: T;
  try {
    result = await action(holder);
  } catch (error) {
    releaseAfterError(holder, error);
  }
  holder.release();
  return result;
}
