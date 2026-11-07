/**
 * One build's entire runtime. A fresh scalar report lets the shell give detached
 * action executions a bounded opportunity to settle before stopping. Stopping
 * aborts runs and closes feeds; termination then reclaims even user timers and
 * sockets that ignored their abort signals.
 * This entry is bundled with the deck and the one shared core, never the SDK.
 */
import { parentPort } from "node:worker_threads";
import { inspect } from "node:util";
import { liveWorld } from "@liquideck/core";
import { userSecrets } from "@liquideck/secrets";
import { hostDeck, type AppListeners, type HostedDeck, type StreamDeckApp } from "@liquideck/stream-deck-app";
import { routeConsole } from "../deck-console.js";
import { loadDeckModule } from "../deck-module.js";
import { deliver, type AppCommand, type FromWorker, type ToWorker } from "./protocol.js";

if (parentPort === null) throw new Error("The deck runtime must run in a worker.");
const port = parentPort;
const send = (message: FromWorker): void => { port.postMessage(message); };
let listeners: AppListeners | undefined;
let hosted: HostedDeck | undefined;
let nextId = 0;
/** Replays that schedule drawing wait for the actual draw, even when its image budget defers that frame. */
const frameWaiters = new Set<() => void>();
/** Replay needs a draw only when delivering its appearances schedules one; an existing future poll is unrelated. */
let scheduleVersion = 0;
/** Replies are promises so the surface logs a rejected SDK command exactly as it does in process. */
const pending = new Map<number, { resolve: () => void; reject: (error: Error) => void; promise: Promise<void> }>();

/** Send one supported seam command and await the shell's result. */
function request(message: Omit<AppCommand, "id">): Promise<void> {
  const id = ++nextId;
  const promise = new Promise<void>((resolve, reject) => { pending.set(id, { resolve, reject, promise: Promise.resolve() }); });
  const entry = pending.get(id);
  if (entry !== undefined) entry.promise = promise;
  port.postMessage({ ...message, id });
  return promise;
}

const app: StreamDeckApp = {
  listen(next) { listeners = next; },
  setKeyImage: (slot, image) => request({ type: "command", method: "setKeyImage", args: [slot, image] }),
  setSliceImage: (slot, image) => request({ type: "command", method: "setSliceImage", args: [slot, image] }),
  showDevicePage: (device, page) => request({ type: "command", method: "showDevicePage", args: [device, page] }),
  alertSlot: (slot) => request({ type: "command", method: "alertSlot", args: [slot] }),
};

routeConsole(console, (level, data) => { send({ type: "log", level, line: data.map((value) => typeof value === "string" ? value : inspect(value)).join(" ") }); });

port.on("message", (message: ToWorker) => {
  if (message.type === "reply") {
    const reply = pending.get(message.id);
    pending.delete(message.id);
    if (message.error === undefined) reply?.resolve();
    else reply?.reject(new Error(message.error));
  } else if (message.type === "event" && listeners !== undefined) deliver(listeners, message);
  else if (message.type === "openRuns") {
    // Port ordering puts this sample after every input already forwarded to
    // this generation. Each action continuation starts its serial successor
    // before another message can observe the count.
    if (hosted === undefined) send({ type: "failed", reason: "The deck has not mounted to report its open runs." });
    else send({ type: "openRuns", id: message.id, count: hosted.openRuns });
  }
  else if (message.type === "stop") { hosted?.stop(); send({ type: "stopped" }); }
  else if (message.type === "replay" && listeners !== undefined) {
    const beforeReplay = scheduleVersion;
    for (const appearance of message.appearances) listeners.slotAppeared(appearance);
    // When appearances schedule drawing, one actual draw closes the finite
    // replay batch. Cancelling a timer cannot satisfy it: later appearances
    // may reschedule the same pending frame.
    // Future animation remains ordinary output, rather than extending replay.
    const replayed = (): void => {
      void Promise.all([...pending.values()].map((entry) => entry.promise)).then(
        () => { send({ type: "replayed" }); },
        (error: unknown) => { send({ type: "failed", reason: String(error) }); },
      );
    };
    // No-draw replay still owns current SDK commands, but not future polling
    // or animation maintenance that happened to be scheduled beforehand.
    if (scheduleVersion !== beforeReplay) frameWaiters.add(replayed);
    else replayed();
  }
});

try {
  const deck = await loadDeckModule(new URL("./deck.js", import.meta.url));
  hosted = hostDeck(app, deck, {
    // Hosting already accepts the timer seam. Observe completed draws here,
    // without exposing a new public surface lifecycle or changing app timing.
    setTimer(fire, ms) {
      scheduleVersion += 1;
      const timer = setTimeout(() => {
        const waiters = [...frameWaiters];
        frameWaiters.clear();
        fire();
        for (const done of waiters) done();
      }, ms);
      return () => { clearTimeout(timer); };
    },
    world: liveWorld({ secrets: userSecrets }), log: (line, cause) => { send({ type: "log", level: cause === undefined ? "warn" : "error", line: cause === undefined ? line : `${line}: ${inspect(cause)}` }); } });
  send({ type: "mounted" });
} catch (error) { send({ type: "failed", reason: error instanceof Error ? error.message : String(error) }); }
