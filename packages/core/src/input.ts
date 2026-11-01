/**
 * Input events: what a button is told about the world.
 *
 * An input event names what happened, never where it came from. A tap on the
 * real deck, a click in the simulator and a line in a test all arrive as the
 * same {@link TapEvent}, so a button can be written and proven without any
 * device concept. Data arrives the same way: a source's data events reach a
 * button that accepts data as input beside taps, whether the source is a real
 * client on the deck, a mock in a test or a line in a recorded scenario. A
 * button narrows on `type` to tell the kinds apart.
 *
 * A source's failures are not input. What arrives at a key from its source
 * is the source's own event, data or failure ({@link KeyInput}), and the live
 * button turns it into what the definition sees: new data is delivered as a
 * {@link DataEvent}; a failure delivers nothing new and instead marks the data
 * the button already has as stale, which the button learns when it renders
 * (see `Freshness`). So a button that shows data writes what stale looks
 * like, never how it came about.
 */

import type { DataEvent, SourceEvent } from "./source.js";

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
 * Every kind of input a button's `onInput` can receive: a tap, or new data
 * from the source the layout feeds the button from.
 *
 * `Data` is the shape of data the button accepts, declared by its `accepts`
 * shape. A button that declares none is never fed a source, so its input is
 * taps alone: `InputEvent` with no type argument is `TapEvent`.
 *
 * @typeParam Data - The data the button accepts; `never` for a button that
 * accepts none.
 *
 * @public
 */
export type InputEvent<Data = never> = TapEvent | ([Data] extends [never] ? never : DataEvent<Data>);

/**
 * Everything that can arrive at a key: a tap on it, or an event from the
 * source the layout feeds it from, data or failure, exactly as the source
 * emitted it.
 *
 * This is what a surface hands a live button. The live button decides what
 * the definition sees of it: a tap and new data as an {@link InputEvent}, a
 * failure as the freshness of the data already shown.
 *
 * @public
 */
export type KeyInput = TapEvent | SourceEvent<unknown>;
