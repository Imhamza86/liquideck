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

/** A worker with bounded lifecycle barriers; all exits reject outstanding barriers. */
class DeckWorker {
  readonly worker: Worker;
  readonly mounted: Promise<void>;
  private readonly barriers = new Map<string, { resolve: () => void; reject: (error: Error) => void }>();
  private failure: Error | undefined;

  constructor(path: string, options: ShellOptions, take: (message: FromWorker, source: DeckWorker) => void) {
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
    this.failure = error;
    for (const barrier of this.barriers.values()) barrier.reject(error);
  }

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
  let activeId: string | undefined;
  let missingImage: string | undefined;
  let stopped = false;
  const isStopped = (): boolean => stopped;
  let observedCurrent: string | undefined;
  let observedRequest = "";
  let work = Promise.resolve();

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

  /** A missing project is visible without core, including when the last deck's code is unavailable. */
  async function missing(): Promise<void> {
    if (missingImage !== undefined) return;
    const old = active;
    active = undefined;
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
      if (id === activeId && active !== undefined) { await status(id, "running"); return; }
      candidate = new DeckWorker(join(options.folder, id, "worker.js"), options, take);
      await candidate.mounted;
      if (isStopped()) { await candidate.stop(); return; }
      active = candidate;
      missingImage = undefined;
      await candidate.replay([...appearances.values()]);
      await previous?.stop();
      activeId = id;
      await writeCurrent(options.folder, id);
      observedCurrent = id;
      await status(id, "running");
      await pruneBuilds(options.folder, id, previousId);
    } catch (error) {
      active = previous;
      activeId = previousId;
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
    const current = await readCurrent(options.folder);
    if (current === undefined) { await missing(); return; }
    if (current !== observedCurrent) {
      observedCurrent = current;
      await activate(current);
    }
    if (isStopped()) return;
    const request = await readJson<PushRequest>(join(options.folder, "request.json"));
    if (request !== undefined && `${request.id}:${request.at}` !== observedRequest) {
      observedRequest = `${request.id}:${request.at}`;
      await activate(buildId(request.id));
    }
  }

  const enqueue = (): void => { work = work.then(scan).catch((error: unknown) => { options.log(String(error)); }); };
  let watcher: ReturnType<typeof watch> | undefined;
  try {
    watcher = watch(options.folder, enqueue);
    watcher.on("error", (error) => { options.log(String(error)); enqueue(); });
  } catch { /* Startup without the project is rendered by the first scan. */ }
  enqueue();
  await work;
  return {
    async stop() {
      stopped = true;
      watcher?.close();
      await work;
      const old = active;
      active = undefined;
      await old?.stop();
    },
  };
}
