/** Carries a mount's secret recorder and diagnostic protection with each world request. */

/** A recorder receives each value a request reads, including missing values. */
export type SecretRecorder = (name: string, value: string | undefined) => void;

/** The private key survives a forwarding wrapper's copy of a request context. */
const recorderKey: unique symbol = Symbol("secret recorder");
/** The same mount's matcher protects diagnostics before they are shortened. */
const protectorKey: unique symbol = Symbol("secret protector");

/** Attach the mount's protection without adding public fields to the world contract. */
export function withSecretRecorder<T extends object>(context: T, record: SecretRecorder, protect: (text: string) => string): T {
  Object.defineProperty(context, recorderKey, { value: record, enumerable: true });
  Object.defineProperty(context, protectorKey, { value: protect, enumerable: true });
  return context;
}

/** Protect text using the requesting mount's matcher, when one is present. */
export function protectSecretText(context: object, text: string): string {
  const protect = (context as { readonly [protectorKey]?: (text: string) => string })[protectorKey];
  return protect === undefined ? text : protect(text);
}

/** Report a read to the runtime that issued this request, if there is one. */
export function recordSecret(context: object, name: string, value: string | undefined): void {
  const recorder = (context as { readonly [recorderKey]?: SecretRecorder })[recorderKey];
  recorder?.(name, value);
}
