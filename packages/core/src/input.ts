/**
 * Input events: what a surface tells a button about the world.
 *
 * An input event names what happened, never where it came from. A tap on the
 * real deck, a click in the simulator and a line in a test all arrive as the
 * same {@link TapEvent}, so a button can be written and proven without any
 * device concept. Data arrives the same way: a source's events (`data` or
 * `failure`, as the source base defines them) reach a button as input beside
 * taps, whether the source is a real client on the deck, a mock in a test or
 * a line in a recorded scenario. A button narrows on `type` to tell the kinds
 * apart.
 */

import type { SourceEvent } from "./source.js";

/**
 * A single press-and-release of a key.
 *
 * A tap is complete when it is delivered: there is no separate press or
 * release, and no timing. It carries no position, because a button only ever
 * receives the taps on its own key.
 *
 * @public
 */
export interface TapEvent {
  /** Discriminates a tap from the other kinds of input event. */
  readonly type: "tap";
}

/**
 * Every kind of input a surface can deliver to a button: a tap, or an event
 * from the source the layout feeds the button from.
 *
 * `Data` is the shape of data the button accepts, declared by its `accepts`
 * shape. A button that declares none is never fed a source, so its input is
 * taps alone: `InputEvent` with no type argument is `TapEvent`. A surface,
 * which delivers to buttons of every kind, uses `InputEvent<unknown>`.
 *
 * @typeParam Data - The data the button accepts; `never` for a button that
 * accepts none.
 *
 * @public
 */
export type InputEvent<Data = never> = TapEvent | ([Data] extends [never] ? never : SourceEvent<Data>);
