/**
 * A deck-wide entry response, independent of where its controls are shown.
 * Definitions carry no entry history: each running deck owns that memory.
 */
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
   * The current item, tracked like a control's read. Only changes to what
   * it read cause another read.
   *
   * @param view - Data, deck UI state, the page and the clock.
   * @returns An entry's identity, or `undefined` while in none.
   */
  read(view: View): Item | undefined;
  /**
   * What to perform on a different, defined item, after the event's own
   * effects. Receives the item and the current view, as a press does.
   * Clock walks enter only at their endpoint. A failed reaction is not
   * retried for that entry.
   */
  readonly enter: Press<Item>;
}

/**
 * Something the deck does when what it reads enters a state. List it in
 * {@link DeckSpec.reactions}; its memory lasts only while the deck runs.
 * What it finds at mount, at commitment, or in a source's first report is
 * a starting point, so a restart, push or reinstall does not enter it.
 * A source failing from the start and first answering mid-state also gives
 * a starting point: nothing fires, even if the state began while running.
 *
 * Must the work happen even if the deck was not running when the state
 * began? Then a reaction is the wrong choice.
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

/** The first stack frame outside this module is the unnamed reaction's diagnostic name. */
function callerLocation(): string {
  const outside = (new Error().stack ?? "").split("\n").slice(1).find((line) => !line.includes("/reaction."));
  const match = outside?.match(/\(?([^()\s]+:\d+):\d+\)?\s*$/);
  return match?.[1]?.split("/").slice(-2).join("/") ?? "reaction";
}

/**
 * Make a deck-wide response to entering a state. Keep the reaction beside
 * the control that shows that state; list it on the deck once. Put the
 * entry's effects here so presses change the mode without repeating them.
 * UI that simply follows data belongs in a control's `read`.
 *
 * @param spec - The entry's identity and what to perform on entering.
 * @returns The reaction, for {@link DeckSpec.reactions}.
 *
 * @public
 */
export function reaction<Item extends string | number>(spec: ReactionSpec<Item>): Reaction {
  const value: Reaction = Object.freeze({ kind: "reaction" });
  // Erase the item only at storage: read and enter always remain paired.
  definitions.set(value, { name: spec.name ?? callerLocation(), spec: spec as unknown as ReactionSpec<string | number> });
  return value;
}
