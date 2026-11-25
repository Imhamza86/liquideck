/** Carries the mounting runtime's secret recorder with an individual world request. */

/** A recorder receives each value a request reads, including missing values. */
export type SecretRecorder = (name: string, value: string | undefined) => void;

/** The private key survives a forwarding wrapper's copy of a request context. */
const recorderKey: unique symbol = Symbol("secret recorder");

/** Attach a recorder without adding a public field to the world contract. */
export function withSecretRecorder<T extends object>(context: T, record: SecretRecorder): T {
  Object.defineProperty(context, recorderKey, { value: record, enumerable: true });
  return context;
}

/** Report a read to the runtime that issued this request, if there is one. */
export function recordSecret(context: object, name: string, value: string | undefined): void {
  const recorder = (context as { readonly [recorderKey]?: SecretRecorder })[recorderKey];
  recorder?.(name, value);
}
