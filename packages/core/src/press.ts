/**
 * Press gestures: how long a key or a dial was held decides what it was.
 *
 * Every surface learns of a press as a pair, the control going down and
 * coming up, and nothing more: the device reports no gesture of its own.
 * The surface measures the pair on its own clock and delivers one event for
 * it when the control comes up, a tap (a key) or a press (a dial) when the
 * pair was short, a hold when it was long. The line between short and long
 * is the runtime's, drawn here once, so that a button or a flow says which
 * gesture it wants and never how many milliseconds, and the same press is
 * the same gesture on the headless deck, the simulator and the real deck.
 */

/**
 * How long a key or a dial must be held, in ms, for the press to be a hold
 * rather than a tap or a press.
 *
 * Held for this long or longer is a hold; shorter is not. The value is the
 * common long-press threshold on touch devices, and nothing in a user
 * project depends on the number: a button that wants the long press asks
 * for a hold.
 *
 * @public
 */
export const LONG_PRESS_MS = 500;

/**
 * Whether a press held for some time is a hold.
 *
 * @param heldMs - How long the control was down, in ms, from the moment it
 * went down to the moment it came up on the surface's clock.
 * @returns `true` from {@link LONG_PRESS_MS} up, `false` below it.
 *
 * @public
 */
export function isLongPress(heldMs: number): boolean {
  return heldMs >= LONG_PRESS_MS;
}
