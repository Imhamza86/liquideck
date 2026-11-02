/**
 * Input events: what a button is told about the world.
 *
 * An input event names what happened, never where it came from. A tap on the
 * real deck, a click in the simulator and a line in a test all arrive as the
 * same {@link TapEvent}, so a button can be written and proven without any
 * device concept. A key held down arrives as a {@link HoldEvent}, told apart
 * from a tap by the surface, which measures the press on its own clock
 * against core's one threshold (see `LONG_PRESS_MS`): a button asks for the
 * gesture by name and never says a number. Data arrives the same way: a
 * source's data events reach a button that accepts data as input beside
 * taps, whether the source is a real client on the deck, a mock in a test or
 * a line in a recorded scenario. A button narrows on `type` to tell the
 * kinds apart; one that does not care which gesture pressed it leaves the
 * event unread and hears a tap and a hold alike.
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
 * A short press of a key: down and up again within the threshold.
 *
 * A tap is complete when it is delivered: the surface delivers it when the
 * key comes up, having measured the press, so there is no separate press or
 * release and no timing in the event. It carries no position, because a
 * button only ever receives the taps on its own key.
 *
 * @public
 */
export interface TapEvent {
  /** Discriminates a tap from the other kinds of input event. */
  readonly type: "tap";
}

/**
 * A long press: the control held down for the threshold or longer, then
 * released.
 *
 * Delivered when the control comes up, like a tap; the surface measured the
 * press and found it long. The same event on a key, where the short press is
 * a tap, and on a dial, where the short press is a `press`. A button that
 * wants the long press writes `event.type === "hold"` and never a number:
 * the threshold is the runtime's (`LONG_PRESS_MS`).
 *
 * @public
 */
export interface HoldEvent {
  /** Discriminates a hold from the other kinds of input event. */
  readonly type: "hold";
}

/**
 * Every kind of input a button's `onInput` can receive: a tap, a hold, or
 * new data from the source the layout feeds the button from.
 *
 * `Data` is the shape of data the button accepts, declared by its `accepts`
 * shape. A button that declares none is never fed a source, so its input is
 * presses alone: `InputEvent` with no type argument is `TapEvent | HoldEvent`.
 *
 * @typeParam Data - The data the button accepts; `never` for a button that
 * accepts none.
 *
 * @public
 */
export type InputEvent<Data = never> = TapEvent | HoldEvent | ([Data] extends [never] ? never : DataEvent<Data>);

/**
 * Everything that can arrive at a key: a tap or a hold on it, or an event
 * from the source the layout feeds it from, data or failure, exactly as the
 * source emitted it.
 *
 * This is what a surface hands a live button. The live button decides what
 * the definition sees of it: a press and new data as an {@link InputEvent},
 * a failure as the freshness of the data already shown.
 *
 * @public
 */
export type KeyInput = TapEvent | HoldEvent | SourceEvent<unknown>;
