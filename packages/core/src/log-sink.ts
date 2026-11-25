/**
 * Protect runtime output from values read during the mount, in raw and
 * JSON-escaped form. Unread declared values and other encodings are outside
 * this boundary. Each sink retains the mount's observed values while late
 * work can still report, even after the mount stops.
 */
import { scrubberOf } from "./source-client.js";
import type { World } from "./world.js";

/** Active mounts observe reads from their live world without retaining stopped mounts. */
const observers = new WeakMap<World, Set<(name: string, value: string) => void>>();

/** Tell active mounts about a value read by their world. Empty values are not secrets. */
export function recordLogSecret(world: World, name: string, value: string | undefined): void {
  if (value === undefined || value === "") return;
  for (const observe of observers.get(world) ?? []) observe(name, value);
}

/** The only runtime writer, including its best-effort error fallback. */
export function logSink(world: World, options: { readonly log?: (line: string) => void }): { write(line: string): void; report(error: unknown): void; close(): void } {
  const values: Record<string, string> = Object.create(null) as Record<string, string>;
  const listeners = observers.get(world) ?? new Set<(name: string, value: string) => void>();
  observers.set(world, listeners);
  const observe = (name: string, value: string) => {
    if (Object.values(values).includes(value)) return;
    let label = name;
    while (Object.hasOwn(values, label)) label += "_";
    values[label] = value;
  };
  listeners.add(observe);
  const scrub = () => scrubberOf(values);
  const report = (error: unknown) => {
    try {
      const detail = error instanceof Error ? error.stack ?? error.message : String(error);
      console.error(scrub().text(`Deck callback failed: ${detail}`));
    } catch { /* The error sink is best effort. */ }
  };
  return {
    write(line) {
      const safe = scrub().text(line);
      try { (options.log ?? console.error)(safe); }
      catch (error) {
        if (safe.includes(": what was due at ") || safe.includes(": what is due could not be worked out: ")) {
          try { console.error(scrub().text(`${safe.split(":")[0] ?? "deck"}: due work reporting failed: ${error instanceof Error ? error.message : String(error)}`)); } catch { /* The error sink is best effort. */ }
        } else report(error);
      }
    },
    report,
    close() {
      listeners.delete(observe);
    },
  };
}
