/**
 * Protect runtime output from values read during the mount, in raw and
 * JSON-escaped form. Unread declared values and other encodings are outside
 * this boundary. Each sink retains the mount's observed values while late
 * work can still report, even after the mount stops.
 * Worlds must pass request contexts through or shallow-copy them; worlds
 * that rebuild them do not preserve this protection (tracked in #463).
 */
import { scrubberOf } from "./source-client.js";
import type { SecretRecorder } from "./secret-recorder.js";

/** The only runtime writer, including its best-effort error fallback. */
export function logSink(options: { readonly log?: (line: string) => void }): { write(line: string): void; report(error: unknown): void; record: SecretRecorder; protect(text: string): string } {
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
  return {
    protect: text => scrub().text(text),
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
    record,
  };
}
