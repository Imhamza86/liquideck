/**
 * Tests for the build lock: holders run one at a time, a thrown action
 * releases it, and a lock left by a dead process is taken over.
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";

import { withLock } from "./build-lock.ts";

import { TemporaryDirectories } from "./temp-dirs.ts";

/** Roots made by this test file and removed at teardown. */
const temporary = new TemporaryDirectories();
afterEach(async () => { await temporary.removeAll(); });

/** A fresh lock path in a temporary directory. */
function lockPath(): string {
  return join(temporary.makeSync(join(tmpdir(), "liquideck-lock-")), "lock");
}

describe("withLock", () => {
  it("runs concurrent holders one at a time", async () => {
    const lock = lockPath();
    let inside = 0;
    let overlap = false;
    const hold = () =>
      withLock(lock, async () => {
        inside += 1;
        overlap ||= inside > 1;
        await new Promise((done) => setTimeout(done, 30));
        inside -= 1;
      });
    await Promise.all([hold(), hold(), hold()]);
    expect(overlap).toBe(false);
  });

  it("releases the lock when the action throws", async () => {
    const lock = lockPath();
    await expect(withLock(lock, () => { throw new Error("boom"); })).rejects.toThrow("boom");
    await expect(withLock(lock, () => "again")).resolves.toBe("again");
  });

  it("takes over a lock whose holder has died", async () => {
    const lock = lockPath();
    mkdirSync(lock);
    writeFileSync(join(lock, "pid"), "2147483646"); // no process has this id
    await expect(withLock(lock, () => "ran")).resolves.toBe("ran");
  });
});
