/** Push publishes only code-compatible builds and waits for a fresh shell acknowledgement. */
import { randomUUID } from "node:crypto";
import { mkdir, rmdir } from "node:fs/promises";
import { join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { packInstallable } from "../pack/pack-deck.js";
import { buildDeck, type DeckBuildOptions } from "./build-deck.js";
import { PROTOCOL, PROFILE_RECOVERY, profileDifference, readJson, readStatus, writeCurrent, writeJson, type PushResponse } from "./live-folder.js";

/** Push has only the timeout in addition to the shared pack inputs.
 *
 * @internal
 */
export interface PushOptions extends DeckBuildOptions {
  /** Maximum acknowledgement wait in milliseconds; the CLI defaults to ten seconds. */
  readonly timeoutMs: number;
}

/** Command exit semantics and the human-readable outcome, including the reinstall command when needed.
 *
 * @internal
 */
export interface PushResult {
  /** 0 runs, 1 was refused or busy, 2 got no answer from a shell. */
  readonly code: 0 | 1 | 2;
  /** The outcome to print. */
  readonly message: string;
}

/**
 * Build and request a swap. A request file lets the shell acknowledge an
 * identical build or alert on an incompatible one without changing current.
 * Mounted status is compatibility information, never this request's answer.
 * The private response must match both the build and opaque request identity, so
 * later automatic recovery cannot erase refusal or impersonate success.
 * Producer storage ownership spans publication, selection, acknowledgement and
 * any refusal installable, so another accepted generation cannot prune it.
 *
 * @param options - The deck build inputs and maximum acknowledgement wait.
 * @returns The command exit code and outcome for the agent.
 * @throws Error when a build cannot be bundled or described, the deck has no pages, or publication fails.
 *
 * @internal
 */
export async function pushDeck(options: PushOptions): Promise<PushResult> {
  const built = await buildDeck(options);
  try {
    const deadline = performance.now() + options.timeoutMs;
    // The claim covers selection through receipt; an abandoned claim requires
    // operator cleanup because its owner's absence cannot be inferred safely.
    const claim = join(built.folder, ".push-claim");
    try { await mkdir(claim); }
    catch (error) {
      if (error instanceof Error && "code" in error && error.code === "EEXIST") return { code: 1, message: `This live folder is busy. If no push is running, remove the abandoned claim "${claim}" and retry.` };
      throw error;
    }
    try {
      const status = await readStatus(built.folder);
      const difference = status === undefined ? undefined : status.protocol !== PROTOCOL ? "This build uses another protocol" : profileDifference(status.profileKey, built.profileKey);
      const at = new Date().toISOString();
      const requestId = randomUUID();
      await writeJson(join(built.folder, "request.json"), { id: built.id, requestId, select: difference === undefined, at });
      if (difference === undefined) await writeCurrent(built.folder, built.id);
      let refusal: string | undefined;
      for (;;) {
        const answer = await readJson<PushResponse>(join(built.folder, "response.json"));
        if (answer?.id === built.id && answer.protocol === PROTOCOL && answer.requestId === requestId) {
          if (answer.state === "running") return { code: 0, message: `Running deck ${built.id}.` };
          refusal = answer.reason ?? "The shell refused this build.";
          break;
        }
        // An already-advertised unsupported peer can only diagnose reinstall:
        // require its fresh matching-build refusal, never running/stale status.
        // Current-protocol outcomes always require the exact private response.
        if (status !== undefined && status.protocol !== PROTOCOL) {
          const unsupported = await readStatus(built.folder);
          if (unsupported?.id === built.id && unsupported.protocol !== PROTOCOL && unsupported.state === "refused" && unsupported.at >= at) {
            refusal = "This build uses another protocol; the deck needs a reinstall.";
            break;
          }
        }
        const remaining = deadline - performance.now();
        if (remaining <= 0) break;
        await delay(Math.min(25, Math.max(1, remaining)));
      }
      if (refusal !== undefined) {
        const packed = await packInstallable(options, built);
        return { code: 1, message: `${refusal}\nFor profile or shell changes: ${PROFILE_RECOVERY}\n  open "${packed.pluginFile}"` };
      }
      return { code: 2, message: "No shell answered: the plugin may not be installed, may belong to another project, or may not be running." };
    } finally { await rmdir(claim); }
  } finally { await built.release(); }
}
