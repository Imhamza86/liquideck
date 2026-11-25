/** Connects a world's store reads to mounts that protect output with that store. */
import type { SecretStore } from "./secret-store.js";

/** A recorder receives each value read from a store, including missing values. */
export type SecretRecorder = (name: string, value: string | undefined) => void;

/** Active mounts observe only the store their world was given. */
const observers = new WeakMap<SecretStore, Set<SecretRecorder>>();

/** Subscribe one mount to reads from its world's store until it stops. */
export function observeSecretStore(store: SecretStore, record: SecretRecorder): () => void {
  const listeners = observers.get(store) ?? new Set<SecretRecorder>();
  observers.set(store, listeners);
  listeners.add(record);
  return () => { listeners.delete(record); };
}

/** Capture the mounts interested when a world operation begins, including if it settles after stop. */
export function secretStoreRecorder(store: SecretStore): SecretRecorder {
  const listeners = [...(observers.get(store) ?? [])];
  return (name, value) => { for (const record of listeners) record(name, value); };
}
