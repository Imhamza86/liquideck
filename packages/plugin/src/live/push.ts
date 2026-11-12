/** Push publishes only code-compatible builds and waits for a fresh shell acknowledgement. */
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
  /** 0 runs, 1 was refused, 2 got no answer from a shell. */
  readonly code: 0 | 1 | 2;
  /** The outcome to print. */
  readonly message: string;
}

/**
 * Build and request a swap. A request file lets the shell acknowledge an
 * identical build or alert on an incompatible one without changing current.
 * Mounted status is compatibility information, never this request's answer.
 * The private response must match both the build and exact request time, so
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
    const status = await readStatus(built.folder);
    const difference = status === undefined ? undefined : status.protocol !== PROTOCOL ? "This build uses another protocol" : profileDifference(status.profileKey, built.profileKey);
    if (difference === undefined) await writeCurrent(built.folder, built.id);
    // Ensure a same-millisecond old status can never acknowledge this request.
    while (status !== undefined && new Date().toISOString() <= status.at) await delay(1);
    const at = new Date().toISOString();
    await writeJson(join(built.folder, "request.json"), { id: built.id, at });
    const deadline = Date.now() + options.timeoutMs;
    let refusal: string | undefined;
    while (Date.now() < deadline) {
      const answer = await readJson<PushResponse>(join(built.folder, "response.json"));
      if (answer?.id === built.id && answer.protocol === PROTOCOL && answer.requestAt === at && answer.at >= at) {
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
      await delay(Math.min(25, Math.max(1, deadline - Date.now())));
    }
    if (refusal !== undefined) {
      const packed = await packInstallable(options, built);
      return { code: 1, message: `${refusal}\nFor profile or shell changes: ${PROFILE_RECOVERY}\n  open "${packed.pluginFile}"` };
    }
    return { code: 2, message: "No shell answered: the plugin may not be installed, may belong to another project, or may not be running." };
  } finally { await built.release(); }
}
