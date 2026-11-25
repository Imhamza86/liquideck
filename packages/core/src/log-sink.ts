/**
 * Protect runtime output from declared secret values read from the store,
 * in raw and JSON-escaped form. Each sink retains values seen during the
 * mount while late work can still report, even after the mount stops.
 * Values never obtained from the store and other encodings are outside this
 * boundary.
 */
import { scrubberOf } from "./source-client.js";
import type { SecretRecorder } from "./secret-recorder.js";

/** The only runtime writer, including its best-effort error fallback. */
export function logSink(options: { readonly log?: (line: string) => void }): { write(line: string): void; report(error: unknown): void; record: SecretRecorder; hold(): () => void } {
  const values: Record<string, string> = Object.create(null) as Record<string, string>;
  const record: SecretRecorder = (name, value) => {
    if (value === undefined || value === "") return;
    if (Object.values(values).includes(value)) return;
    let label = name;
    while (Object.hasOwn(values, label)) label += "_";
    values[label] = value;
  };
  const scrub = () => scrubberOf(values);
  const report = (error: unknown) => {
    try {
      const detail = error instanceof Error ? error.stack ?? error.message : String(error);
      console.error(scrub().text(`Deck callback failed: ${detail}`));
    } catch { /* The error sink is best effort. */ }
  };
  /** Pending reads hold every later message, including fallback reports, in order. */
  let holds = 0;
  let draining = false;
  const queue: (() => void)[] = [];
  const drain = () => {
    if (draining) return;
    draining = true;
    try {
      while (holds === 0 && queue.length > 0) queue.shift()?.();
    } finally { draining = false; }
  };
  return {
    write(line) {
      queue.push(() => {
        const safe = scrub().text(line);
        try { (options.log ?? console.error)(safe); }
        catch (error) {
          if (safe.includes(": what was due at ") || safe.includes(": what is due could not be worked out: ")) {
            try { console.error(scrub().text(`${safe.split(":")[0] ?? "deck"}: due work reporting failed: ${error instanceof Error ? error.message : String(error)}`)); } catch { /* The error sink is best effort. */ }
          } else report(error);
        }
      });
      drain();
    },
    report(error) {
      queue.push(() => { report(error); });
      drain();
    },
    hold() {
      holds += 1;
      let released = false;
      return () => {
        if (released) return;
        released = true;
        holds -= 1;
        drain();
      };
    },
    record,
  };
}
