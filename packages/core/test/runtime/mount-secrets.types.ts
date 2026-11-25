/** A host must identify the store that protects its mount's logs. */
import { liveWorld, mountDeck, noSecrets, type Deck } from "../../src/index.js";

/** The mount contract requires a store even for an empty world. */
export function mountWithStore(deck: Deck): void {
  const world = liveWorld({ secrets: noSecrets });
  mountDeck(deck, { at: new Date(0), world, secrets: noSecrets });
  // @ts-expect-error A mount cannot omit its secret store.
  mountDeck(deck, { at: new Date(0), world });
}
