/** Associates a run's write with the text protection needed for its diagnostics. */

/** A write may outlive its callback, so its protection follows the updater. */
const protections = new WeakMap<object, (text: string) => string>();

/** Carry a run's protection into the runtime without changing its write contract. */
export function protectWriteChange<Data>(change: (data: Data) => Data, scrub: (text: string) => string): (data: Data) => Data {
  const protectedChange = (data: Data) => change(data);
  protections.set(protectedChange, scrub);
  return protectedChange;
}

/** Protect a write diagnostic when its updater came from a credential-bearing run. */
export function protectWriteText(change: object, text: string): string {
  return protections.get(change)?.(text) ?? text;
}
