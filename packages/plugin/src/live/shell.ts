/**
 * Stable SDK-side composition. It owns visible slot identity and the installed
 * profile, while each build owns its core and surface inside a fresh worker.
 * Only the attached worker may issue commands; old commands are acknowledged
 * and dropped, including commands queued before a graceful stop.
 */
import { watch } from "node:fs";
import { join } from "node:path";
import { Worker } from "node:worker_threads";
import type { AppListeners, SlotAppearance, StreamDeckApp } from "@liquideck/stream-deck-app";
import { PROTOCOL, buildId, profileDifference, pruneBuilds, readCurrent, readJson, writeCurrent, writeJson, type BuildInfo, type ProfileKey, type PushRequest } from "./live-folder.js";
import { command, type AppEvent, type FromWorker, type ToWorker } from "./protocol.js";

/** Installed configuration plus the host's logger and, for tests, an isolated worker environment.
 *
 * @internal
 */
export interface ShellOptions {
  /** Absolute live folder written by pack. */
  readonly folder: string;
  /** The fixed profile installed with this shell. */
  readonly profileKey: ProfileKey;
  /** Where deck logs and refusals go. */
  readonly log: (line: string) => void;
  /** Worker environment; absent on hardware so the app's environment is inherited. */
  readonly env?: NodeJS.ProcessEnv;
}

/** Retry slowly while a project is missing or its directory watcher is unavailable. */
const WATCH_RETRY_MS = 5_000;

/** A worker with bounded lifecycle barriers; all exits reject outstanding barriers. */
class DeckWorker {
  readonly worker: Worker;
  readonly mounted: Promise<void>;
  private readonly barriers = new Map<string, { resolve: () => void; reject: (error: Error) => void }>();
  private failure: Error | undefined;
  private stopping = false;
  /** Notify the shell only for an unexpected first failure, never for its own stop. */
  private readonly failed: (error: Error, source: DeckWorker) => void;

  constructor(path: string, options: ShellOptions, take: (message: FromWorker, source: DeckWorker) => void, failed: (error: Error, source: DeckWorker) => void) {
    this.failed = failed;
    this.worker = new Worker(path, options.env === undefined ? {} : { env: options.env });
    this.mounted = this.wait("mounted", 10_000);
    this.worker.on("message", (message: FromWorker) => {
      if (message.type === "failed") this.fail(new Error(message.reason));
      else if (message.type === "mounted" || message.type === "replayed" || message.type === "stopped") this.barriers.get(message.type)?.resolve();
      else take(message, this);
    });
    this.worker.on("error", (error: Error) => { this.fail(error); });
    this.worker.on("exit", (code) => { this.fail(new Error(`The deck worker exited ${String(code)}.`)); });
  }

  /** A bounded wait makes a broken user module unable to strand the shell. */
  private wait(type: string, ms: number): Promise<void> {
    if (this.failure !== undefined) return Promise.reject(this.failure);
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => { this.barriers.delete(type); reject(new Error(`The deck worker did not answer ${type}.`)); }, ms);
      this.barriers.set(type, {
        resolve: () => { clearTimeout(timer); this.barriers.delete(type); resolve(); },
        reject: (error) => { clearTimeout(timer); this.barriers.delete(type); reject(error); },
      });
    });
  }

  /** Lifecycle failure releases all waiters; worker failure never escapes into the SDK process. */
  private fail(error: Error): void {
    if (this.failure !== undefined) return;
    this.failure = error;
    for (const barrier of this.barriers.values()) barrier.reject(error);
    if (!this.stopping) this.failed(error, this);
  }

  /** A stopped or failed generation can never be restored or acknowledged as running. */
  get healthy(): boolean { return this.failure === undefined && !this.stopping; }

  /** Send only seam data, never an SDK object or a core marker. */
  send(message: ToWorker): void { this.worker.postMessage(message); }

  /** Replaying is separate from mounting: a bad mount never touches the device. */
  async replay(appearances: readonly SlotAppearance[]): Promise<void> {
    const done = this.wait("replayed", 10_000);
    this.send({ type: "replay", appearances });
    await done;
  }

  /** Give abort-aware code a stop signal, then reclaim everything it leaked. */
  async stop(): Promise<void> {
    this.stopping = true;
    try {
      const stopped = this.wait("stopped", 250);
      this.send({ type: "stop" });
      await stopped;
    } catch { /* A crashed or unresponsive deck still must be terminated. */ }
    await this.worker.terminate();
  }
}

/**
 * Listen once to the app and keep the currently accepted build running.
 * The returned stop closes the watcher and terminates every owned worker.
 *
 * @param app - The real or emulated SDK seam; the shell listens for its life.
 * @param options - The installed folder and profile, logger and optional worker environment.
 * @returns A handle whose stop closes the watcher and terminates owned workers.
 *
 * @internal
 */
export async function startShell(app: StreamDeckApp, options: ShellOptions): Promise<{ stop(): Promise<void> }> {
  const appearances = new Map<string, SlotAppearance>();
  let active: DeckWorker | undefined;
  /** The generation whose replay finished; mounting failures still belong to activate's rollback. */
  let accepted: DeckWorker | undefined;
  /** Failure reporting shares the scan queue, so it cannot overwrite a newer push's acknowledgement. */
  let failedGeneration: { readonly source: DeckWorker; readonly id: string; readonly reason: string } | undefined;
  let activeId: string | undefined;
  let missingImage: string | undefined;
  let stopped = false;
  const isStopped = (): boolean => stopped;
  let observedCurrent: string | undefined;
  let observedRequest = "";
  let work = Promise.resolve();
  let watcher: ReturnType<typeof watch> | undefined;
  let retry: ReturnType<typeof setTimeout> | undefined;

  /** An SDK event belongs only to the attached surface; appearances also form the next build's replay. */
  const forward = (event: AppEvent): void => { active?.send(event); };
  const listeners: AppListeners = {
    slotAppeared(appearance) {
      appearances.set(appearance.slot, appearance);
      if (missingImage !== undefined && appearance.kind === "key") {
        void app.setKeyImage(appearance.slot, missingImage).catch((error: unknown) => { options.log(String(error)); });
      } else forward({ type: "event", method: "slotAppeared", args: [appearance] });
    },
    slotDisappeared(slot) { appearances.delete(slot); forward({ type: "event", method: "slotDisappeared", args: [slot] }); },
    keyDown: (slot) => { forward({ type: "event", method: "keyDown", args: [slot] }); },
    keyUp: (slot) => { forward({ type: "event", method: "keyUp", args: [slot] }); },
    dialTurned: (slot, ticks) => { forward({ type: "event", method: "dialTurned", args: [slot, ticks] }); },
    dialDown: (slot) => { forward({ type: "event", method: "dialDown", args: [slot] }); },
    dialUp: (slot) => { forward({ type: "event", method: "dialUp", args: [slot] }); },
    touched: (slot) => { forward({ type: "event", method: "touched", args: [slot] }); },
    deviceConnected: () => { forward({ type: "event", method: "deviceConnected", args: [] }); },
  };
  app.listen(listeners);

  /** A worker never receives SDK objects; every command gets only a success or a textual failure. */
  function take(message: FromWorker, source: DeckWorker): void {
    if (message.type === "log") { options.log(`[${message.level}] ${message.line}`); return; }
    if (message.type !== "command") return;
    const sent = source === active && !stopped ? command(app, message) : Promise.resolve();
    void sent.then(
      () => { source.send({ type: "reply", id: message.id }); },
      (error: unknown) => { source.send({ type: "reply", id: message.id, error: String(error) }); },
    );
  }

  /** The status always advertises this shell's protocol/profile, so a refused candidate cannot redefine compatibility. */
  async function status(id: string, state: "running" | "refused", reason?: string): Promise<void> {
    await writeJson(join(options.folder, "status.json"), { id, state, ...(reason === undefined ? {} : { reason }), protocol: PROTOCOL, profileKey: options.profileKey, at: new Date().toISOString() });
  }

  /** A refusal is visible in the SDK, the log and the acknowledgement, while the old surface remains attached. */
  async function refuse(id: string, reason: string): Promise<void> {
    options.log(reason);
    for (const appearance of appearances.values()) if (appearance.kind === "key") await app.alertSlot(appearance.slot);
    await status(id, "refused", reason);
  }

  /** Detach a crashed accepted worker immediately, then report it before examining the next request. */
  function workerFailed(error: Error, source: DeckWorker): void {
    if (stopped || source !== active || source !== accepted || activeId === undefined) return;
    failedGeneration = { source, id: activeId, reason: error.message };
    active = undefined;
    accepted = undefined;
    activeId = undefined;
    enqueue();
  }

  /** A worker's error and exit are one failure; even a still-open failed worker must be reclaimed. */
  async function reportFailure(): Promise<void> {
    const failed = failedGeneration;
    if (failed === undefined) return;
    failedGeneration = undefined;
    try { await refuse(failed.id, failed.reason); }
    finally { await failed.source.stop(); }
  }

  /** A missing project is visible without core, including when the last deck's code is unavailable. */
  async function missing(): Promise<void> {
    observedCurrent = undefined;
    watcher?.close();
    watcher = undefined;
    retryWatcher();
    if (missingImage !== undefined) return;
    const old = active;
    active = undefined;
    accepted = undefined;
    activeId = undefined;
    await old?.stop();
    const lines = ["LiquiDeck can't find", "its deck at", ...(options.folder.match(/.{1,24}/g) ?? [])];
    const text = lines.map((line, index) => `<tspan x="4" y="${String(18 + index * 12)}">${line.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;")}</tspan>`).join("");
    const svg = Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 144 144"><rect width="144" height="144" fill="black"/><text fill="white" font-size="9">${text}</text></svg>`).toString("base64");
    missingImage = `data:image/svg+xml;base64,${svg}`;
    for (const appearance of appearances.values()) if (appearance.kind === "key") await app.setKeyImage(appearance.slot, missingImage);
    options.log(`LiquiDeck can't find its deck at ${options.folder}`);
  }

  /** A mount failure leaves the old worker attached and running. */
  async function activate(id: string): Promise<void> {
    let candidate: DeckWorker | undefined;
    const previous = active;
    const previousId = activeId;
    try {
      const info = await readJson<BuildInfo>(join(options.folder, id, "build.json"));
      if (info === undefined) throw new Error("The deck build is missing build.json.");
      if (info.protocol !== PROTOCOL) throw new Error("This build uses another protocol; the deck needs a reinstall.");
      const difference = profileDifference(options.profileKey, info.profileKey);
      if (difference !== undefined) throw new Error(`${difference}; the deck needs a reinstall.`);
      // The profile cache is authoritative too: a new shell identity alone
      // cannot make old name-settings slots safe to replay or acknowledge.
      for (const appearance of appearances.values()) {
        const index = appearance.pageIndex;
        if (index === undefined || !Number.isInteger(index) || index < 0 || index >= options.profileKey.pageCount) {
          throw new Error("The installed slot has no valid physical page index; the deck needs a reinstall.");
        }
      }
      if (id === activeId && active?.healthy === true) { await status(id, "running"); return; }
      candidate = new DeckWorker(join(options.folder, id, "worker.js"), options, take, workerFailed);
      await candidate.mounted;
      if (isStopped()) { await candidate.stop(); return; }
      active = candidate;
      missingImage = undefined;
      await candidate.replay([...appearances.values()]);
      accepted = candidate;
      activeId = id;
      await previous?.stop();
      if (active !== candidate) return;
      await writeCurrent(options.folder, id);
      if (active !== candidate) return;
      observedCurrent = id;
      await status(id, "running");
      await pruneBuilds(options.folder, id, previousId);
    } catch (error) {
      active = previous?.healthy === true ? previous : undefined;
      accepted = active;
      activeId = active === undefined ? undefined : previousId;
      await candidate?.stop();
      if (previousId !== undefined && await readCurrent(options.folder) === id) {
        await writeCurrent(options.folder, previousId);
        observedCurrent = previousId;
      }
      await refuse(id, error instanceof Error ? error.message : String(error));
    }
  }

  /**
   * Serialize pointer changes and push notifications. Requests are consumed
   * once per shell lifetime, including at startup after a reinstall: the new
   * shell can accept the request the old shell refused without push ever
   * changing the old shell's current pointer.
   */
  async function scan(): Promise<void> {
    if (stopped) return;
    await reportFailure();
    const current = await readCurrent(options.folder);
    if (current === undefined) { await missing(); return; }
    if (current !== observedCurrent) {
      observedCurrent = current;
      await activate(current);
      await reportFailure();
    }
    if (isStopped()) return;
    const request = await readJson<PushRequest>(join(options.folder, "request.json"));
    if (request !== undefined && `${request.id}:${request.at}` !== observedRequest) {
      observedRequest = `${request.id}:${request.at}`;
      await activate(buildId(request.id));
      await reportFailure();
    }
  }

  const enqueue = (): void => { work = work.then(scan).catch((error: unknown) => { options.log(String(error)); }); };
  /** A watcher belongs to one directory identity; a restored path needs a new watcher. */
  function watchFolder(): void {
    if (stopped) return;
    watcher?.close();
    watcher = undefined;
    try {
      watcher = watch(options.folder, enqueue);
      watcher.on("error", (error) => {
        options.log(String(error));
        watcher?.close();
        watcher = undefined;
        retryWatcher();
        enqueue();
      });
    } catch { retryWatcher(); }
  }

  /** Keep one retry alive while missing; a successful scan leaves it unscheduled. */
  function retryWatcher(): void {
    if (stopped || retry !== undefined) return;
    retry = setTimeout(() => {
      retry = undefined;
      watchFolder();
      enqueue();
    }, WATCH_RETRY_MS);
  }

  watchFolder();
  enqueue();
  await work;
  return {
    async stop() {
      stopped = true;
      if (retry !== undefined) clearTimeout(retry);
      retry = undefined;
      watcher?.close();
      await work;
      const old = active;
      active = undefined;
      await old?.stop();
    },
  };
}
