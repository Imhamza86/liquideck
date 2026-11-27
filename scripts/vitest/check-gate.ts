/** Build once and keep that workspace output reserved for all gate readers. */
import { mkdirSync } from "node:fs";
import { dirname } from "node:path";

import { isSharedLock, withLock } from "./build-lock.ts";
import { BUILD_LOCK, BUILD_RECORD, buildWorkspace, CHECK_BUILD_ENV, PACKAGES, ROOT, SHARED_INPUTS } from "./ensure-built.ts";
import { needsBuild } from "./needs-build.ts";

/** Each parallel branch consumes the full build without emitting package output. */
const CHECKS = [
  "--success", "all", "--names", "packages,workspace,test", "--prefix", "[{name}]",
  "pnpm run check:packages", "pnpm run check:workspace", "pnpm run test",
];

/** Carry the interrupt across lock acquisition, build and parallel checks. */
const cancellation = new AbortController();

/** Forward the first terminal interrupt and preserve its conventional exit status. */
function interrupt(signal: NodeJS.Signals): void {
  if (!cancellation.signal.aborted) {
    process.exitCode = signal === "SIGINT" ? 130 : 143;
    cancellation.abort(signal);
  }
}
process.on("SIGINT", interrupt);
process.on("SIGTERM", interrupt);

try {
  const parent = process.env[CHECK_BUILD_ENV];
  if (parent !== undefined && isSharedLock(BUILD_LOCK, parent)) {
    throw new Error("A workspace check is already running in this checkout's command tree.");
  }
  mkdirSync(dirname(BUILD_LOCK), { recursive: true });
  await withLock(BUILD_LOCK, async (holder) => {
    await buildWorkspace(holder);
    await holder.run("concurrently", CHECKS, { cwd: ROOT, env: { ...process.env, [CHECK_BUILD_ENV]: holder.token }, boundRuntime: false });
    if (needsBuild(PACKAGES, SHARED_INPUTS, BUILD_RECORD)) {
      throw new Error("Workspace build changed during the checks; retry pnpm run check.");
    }
  }, undefined, cancellation.signal);
} catch (error) {
  const message = error instanceof Error ? error.message : String(error);
  console.error(error === cancellation.signal.reason ? `Workspace check interrupted by ${message}.` : message);
  process.exitCode ??= 1;
} finally {
  process.off("SIGINT", interrupt);
  process.off("SIGTERM", interrupt);
}
