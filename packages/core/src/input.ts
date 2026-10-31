/**
 * Input events: what a surface tells a button about the user's hands.
 *
 * An input event names what happened, never where it came from. A tap on the
 * real deck, a click in the simulator and a line in a test all arrive as the
 * same {@link TapEvent}, so a button can be written and proven without any
 * device concept.
 */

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
 * Every kind of input a surface can deliver to a button.
 *
 * Today the only kind is {@link TapEvent}. Later kinds join this union rather
 * than replacing it, so a button narrows on `type` to tell them apart.
 *
 * @public
 */
export type InputEvent = TapEvent;
