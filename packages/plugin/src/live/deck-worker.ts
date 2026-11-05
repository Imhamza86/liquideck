/**
 * One build's entire runtime. Stopping aborts runs and closes feeds; termination
 * then reclaims even user timers and sockets that ignored their abort signals.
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
  else if (message.type === "stop") { hosted?.stop(); send({ type: "stopped" }); }
  else if (message.type === "replay" && listeners !== undefined) {
    for (const appearance of message.appearances) listeners.slotAppeared(appearance);
    // The surface submits its frame on the next timer. This barrier confirms
    // that the shell accepted those commands; a prospective generation may
    // still be staged. The shell owns actual SDK acknowledgements and publishes
    // running only after that output and the changing slot cache are validated.
    setTimeout(() => {
      void Promise.all([...pending.values()].map((entry) => entry.promise)).then(
        () => { send({ type: "replayed" }); },
        (error: unknown) => { send({ type: "failed", reason: String(error) }); },
      );
    }, 0);
  }
});

try {
  const deck = await loadDeckModule(new URL("./deck.js", import.meta.url));
  hosted = hostDeck(app, deck, { world: liveWorld({ secrets: userSecrets }), log: (line, cause) => { send({ type: "log", level: cause === undefined ? "warn" : "error", line: cause === undefined ? line : `${line}: ${inspect(cause)}` }); } });
  send({ type: "mounted" });
} catch (error) { send({ type: "failed", reason: error instanceof Error ? error.message : String(error) }); }
