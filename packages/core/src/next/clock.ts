/**
 * The deck's one clock, on a beat.
 *
 * Everything that happens at a moment (a view's `now`, a message's `now`,
 * an expiry, an action's `after`, an event's arrival, an animation's start)
 * snaps to the beat, so things meant to happen together do. Snapping is
 * always upward, to the beat at or after the moment: nothing happens before
 * the moment it was asked for, and the beat a moment belongs to is the one
 * that ends the 125 ms it falls in. A moment made with {@link exact} is the
 * one opt-out.
 *
 * This module is a leaf: the drawing half imports it, so it imports nothing.
 */

/**
 * The beat, in milliseconds: when things happen. Delays, expiries, an
 * action's `after`, a toast starting to leave and an animation's start all
 * snap to it, so things meant to happen together do. Set here, once.
 *
 * @public
 */
export const BEAT_MS = 125;

/**
 * The frame tick: how often motion is drawn while an `animate` node is
 * moving. 15 fps is what all 36 keys sustain without the app queuing. Only
 * controls whose tree is moving are drawn on the tick, and an image is sent
 * only when a tree changed.
 *
 * @public
 */
export const FRAME_MS = 66.67;

declare const exactBrand: unique symbol;

/**
 * A moment that is not snapped to the beat: the explicit opt-out, for an
 * expiry or an animation's start.
 *
 * @public
 */
export type ExactMoment = Date & { readonly [exactBrand]: true };

/** The moments made by {@link exact}: marked by identity, so a copy of one is an ordinary, snapped moment. */
const exactMoments = new WeakSet<Date>();

/**
 * Mark a moment as exact, so it is used as it is rather than snapped to the
 * beat.
 *
 * @param moment - The moment, which is copied, not changed.
 * @returns A new moment at the same time, marked exact.
 *
 * @public
 */
export function exact(moment: Date): ExactMoment {
  const marked = new Date(moment.getTime());
  exactMoments.add(marked);
  return marked as ExactMoment;
}

/**
 * Whether a moment was made by {@link exact}.
 *
 * @param moment - Any moment.
 * @returns True only for the very object `exact` returned.
 *
 * @public
 */
export function isExact(moment: Date): moment is ExactMoment {
  return exactMoments.has(moment);
}

/**
 * The beat a moment happens on: the beat at or after it, counted from the
 * clock's zero (the Unix epoch, which is on a beat). An exact moment is
 * returned as it is.
 *
 * @param moment - The moment asked for.
 * @returns The moment it happens: the same object when exact, otherwise a
 * new `Date` on the beat.
 *
 * @public
 */
export function snapToBeat(moment: Date): Date {
  if (isExact(moment)) return moment;
  return new Date(beatAtOrAfter(moment.getTime()));
}

/**
 * The beat at or after a time, in milliseconds since the epoch.
 *
 * @param ms - A time in milliseconds since the epoch.
 * @returns The first multiple of {@link BEAT_MS} that is not before it.
 *
 * @public
 */
export function beatAtOrAfter(ms: number): number {
  return Math.ceil(ms / BEAT_MS) * BEAT_MS;
}
