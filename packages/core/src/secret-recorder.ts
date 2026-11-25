/** Carries the mounting runtime's secret recorder with an individual world request. */

/** A recorder receives each value a request reads, including missing values. */
export type SecretRecorder = (name: string, value: string | undefined) => void;

/** The private key survives a forwarding wrapper's copy of a request context. */
const recorderKey: unique symbol = Symbol("secret recorder");

/** Request capabilities survive a wrapper that rebuilds the surrounding context. */
const recorders = new WeakMap<object, SecretRecorder>();

/** The signal or kept-source reader uniquely identifies a runtime request. */
function carrier(context: object): object | undefined {
  const signal: unknown = Reflect.get(context, "signal");
  if (typeof signal === "object" && signal !== null) return signal;
  const read: unknown = Reflect.get(context, "read");
  return typeof read === "function" ? read : undefined;
}

/** Attach a recorder without adding a public field to the world contract. */
export function withSecretRecorder<T extends object>(context: T, record: SecretRecorder): T {
  Object.defineProperty(context, recorderKey, { value: record, enumerable: true });
  const key = carrier(context);
  if (key !== undefined) recorders.set(key, record);
  return context;
}

/** Report a read to the runtime that issued this request, if there is one. */
export function recordSecret(context: object, name: string, value: string | undefined): void {
  const key = carrier(context);
  const recorder = (context as { readonly [recorderKey]?: SecretRecorder })[recorderKey] ?? (key === undefined ? undefined : recorders.get(key));
  recorder?.(name, value);
}
