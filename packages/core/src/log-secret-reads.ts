/** Read declared names for a mount's log boundary, independently of its world. */
import { observeSecretNames } from "./secret-names.js";
import type { SecretStore } from "./secret-store.js";
import type { SecretRecorder } from "./secret-recorder.js";

/**
 * Keep output held until every read settles. Successful reads add their
 * values before releasing the hold; failed reads add no pattern.
 */
export function logSecretReads(store: SecretStore, sink: { readonly record: SecretRecorder; hold(): () => void }): { refresh(): void; close(): void } {
  const names = new Set<string>();
  const read = (name: string) => {
    const release = sink.hold();
    void Promise.resolve().then(() => store.read(name)).then(value => {
      sink.record(name, value);
      release();
    }, release);
  };
  const subscription = observeSecretNames(name => { names.add(name); read(name); });
  for (const name of subscription.names) names.add(name);
  const refresh = () => { for (const name of names) read(name); };
  refresh();
  return { refresh, close: () => { subscription.close(); } };
}
