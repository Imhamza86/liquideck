/**
 * Names declared by loaded definitions. A process may define several decks;
 * each mount reads these names from the store it was given, which remains
 * that deck's store even when other decks contributed names.
 */
const names = new Set<string>();
const observers = new Set<(name: string) => void>();

/** Record valid declarations and notify mounts when a name is first seen. */
export function declareSecretNames(declared: readonly string[]): void {
  for (const name of declared) {
    if (names.has(name)) continue;
    names.add(name);
    for (const observe of observers) observe(name);
  }
}

/** Subscribe to future names and obtain those already declared. */
export function observeSecretNames(observe: (name: string) => void): { readonly names: readonly string[]; close(): void } {
  observers.add(observe);
  return { names: [...names], close: () => { observers.delete(observe); } };
}
