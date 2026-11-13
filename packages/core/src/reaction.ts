/**
 * A deck's reaction to entering a state, independent of where its controls show.
 * Definitions carry no entry history: each running deck owns that memory.
 */
import { callerLocation } from "./caller-location.js";
import type { Press } from "./controls.js";
import type { View } from "./types.js";

/**
 * What a reaction reads and performs, for {@link reaction}.
 *
 * @typeParam Item - The entry's identity, compared with `===`.
 *
 * @public
 */
export interface ReactionSpec<Item extends string | number> {
  /** Shown in the log; defaults to the file and line that called `reaction(...)`. */
  readonly name?: string;
  /**
   * The current item, tracked like a control's read. Only a change to
   * something it read causes another read. This is drawing: making UI state
   * with `state(...)` is refused. A throw at mount makes `mountDeck`
   * throw and dispose connections it opened. Later throws leave the item
   * unchanged and log once per consecutive reason as
   * `the reaction <name>: <why>` (see {@link MountOptions.log}).
   *
   * Items use `===`: `NaN` is different from itself, so returning it
   * enters again on each later tracked read.
   *
   * @param view - Data, deck UI state, the page and the clock.
   * @returns An entry's identity, or `undefined` while in none.
   */
  read(view: View): Item | undefined;
  /**
   * What to perform on a different, defined item, after the effects of
   * whatever changed it. Receives the item and current view as a press does.
   * Clock walks enter only at their endpoint. An uncommitted or detached
   * deck does not enter.
   *
   * A refused set performs nothing and logs `the reaction <name>: <why>`.
   * An effect that throws logs the same line; effects before it may have
   * happened. A failed run logs `<action> failed: <why>`. All count as the
   * entry and are not retried (see {@link MountOptions.log}).
   */
  readonly enter: Press<Item>;
}

/**
 * A deck-wide reaction, made by {@link reaction} and listed once in
 * {@link DeckSpec.reactions}. Its entry history lasts only for this mount.
 * Starting points, failure behavior and the choice of an item are described
 * by {@link reaction}; committing an uncommitted mount uses
 * {@link MountedDeck.commit}.
 *
 * @public
 */
export interface Reaction {
  /** Distinguishes a reaction from a control or an effect. */
  readonly kind: "reaction";
}

/** The spec behind a reaction, with its item type erased at the runtime boundary. */
interface Definition {
  /** The name used in diagnostic lines. */
  readonly name: string;
  /** The author's read and press, sharing the same item type. */
  readonly spec: ReactionSpec<string | number>;
}

/** Definitions are immutable identities; entry history belongs to the running deck. */
const definitions = new WeakMap<Reaction, Definition>();

/**
 * The definition a reaction was made from.
 *
 * @param value - A reaction in a deck's list.
 * @returns Its named, type-erased definition.
 * @throws TypeError when it was not made by `reaction(...)`.
 *
 * @internal
 */
export function reactionDefinition(value: Reaction): Definition {
  const found = definitions.get(value);
  if (found === undefined) throw new TypeError("This reaction was not made by reaction(...).");
  return found;
}

/**
 * Make what the deck does on entering a state, whatever page is showing.
 * List it once in {@link DeckSpec.reactions}. A different defined item
 * from `read` enters; `undefined` means none. Items use `===`, so
 * `NaN` enters on each later tracked read. Put a mode's entry effects here
 * once; its presses change the mode without repeating that work.
 *
 * What it finds at mount, at {@link MountedDeck.commit}, or in a polled
 * or kept source's first successful report is a starting point, not an
 * entry. A source that fails from the start and first answers mid-state
 * also gives a starting point, so nothing fires for it. A feed starts
 * with empty data at its first connection attempt; later emitted events
 * can enter, including after an initial connection failure.
 *
 * A failed reaction is not retried for that entry. Refused or throwing
 * entry effects log `the reaction <name>: <why>`; failed runs log
 * `<action> failed: <why>`. See {@link ReactionSpec.read} for a throwing
 * read, and {@link ReactionSpec.enter} for effect admission.
 *
 * Must the work happen even if the deck was not running when the state
 * began? Then a reaction cannot meet the requirement. UI that follows
 * data is derived in a control's `read`, not copied into UI state here.
 *
 * @example
 * ```tsx
 * export const meetingLights = reaction({
 *   read: (view) =>
 *     meetingNow(view.data(calendar).value, view.state(meeting), view.now).on
 *       ? "meeting"
 *       : undefined,
 *   enter: [
 *     setLight({ light: "keyL", on: true }),
 *     setLight({ light: "keyR", on: true }),
 *   ],
 * });
 * ```
 *
 * @param spec - The entry's identity and what to perform on entering.
 * @returns The reaction, for {@link DeckSpec.reactions}.
 *
 * @public
 */
export function reaction<Item extends string | number>(spec: ReactionSpec<Item>): Reaction {
  const value: Reaction = Object.freeze({ kind: "reaction" });
  // Erase the item only at storage: read and enter always remain paired.
  definitions.set(value, { name: spec.name ?? callerLocation(import.meta.url, "reaction"), spec: spec as unknown as ReactionSpec<string | number> });
  return value;
}
