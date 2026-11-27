/** Build once and keep that workspace output reserved for all gate readers. */
import { mkdirSync } from "node:fs";
import { dirname } from "node:path";

import { withLock } from "./build-lock.ts";
import { BUILD_LOCK, buildWorkspace, CHECK_BUILD_ENV, ROOT } from "./ensure-built.ts";

/** Each parallel branch consumes the full build without emitting package output. */
const CHECKS = [
  "--success", "all", "--names", "packages,workspace,test", "--prefix", "[{name}]",
  "pnpm run check:packages", "pnpm run check:workspace", "pnpm run test",
];

try {
  mkdirSync(dirname(BUILD_LOCK), { recursive: true });
  await withLock(BUILD_LOCK, async (holder) => {
    await buildWorkspace(holder);
    await holder.run("concurrently", CHECKS, { cwd: ROOT, env: { ...process.env, [CHECK_BUILD_ENV]: holder.token }, boundRuntime: false });
  });
} catch (error) {
  console.error(error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
}
