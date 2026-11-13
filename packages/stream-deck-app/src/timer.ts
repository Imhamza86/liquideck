/**
 * Elapsed time and scheduled work on one host. The surface spends image
 * capacity on this clock; the app measures image backlog and schedules its
 * answers on the same timer.
 * Deck moments remain on the separate wall clock.
 */

/**
 * A timer with the elapsed clock its delays use. The clock is monotonic;
 * its origin is arbitrary, including before zero. Image pacing measures
 * differences between readings, never their distance from zero. This is
 * elapsed time and scheduling, separate from the deck's wall clock.
 *
 * A hand-driven timer advances this clock when it runs scheduled work.
 *
 * @public
 */
export interface Timer {
  /** Elapsed milliseconds on this timer's clock, independent of wall-clock corrections. */
  readonly now: () => number;
  /**
   * Request a callback after a delay on this clock. Host timers may call
   * slightly early or late; a consumer enforcing a deadline checks `now`
   * again when it wakes.
   *
   * @param fire - The work requested for the callback.
   * @param ms - The delay in elapsed milliseconds.
   * @returns How to cancel work that has not run yet.
   */
  readonly schedule: (fire: () => void, ms: number) => () => void;
}

/**
 * The default for {@link @liquideck/stream-deck-app#HostOptions.timer} and
 * {@link @liquideck/stream-deck-app#EmulatedAppOptions.timer}. Reads monotonic
 * elapsed milliseconds from `performance.now`, with an arbitrary origin
 * unrelated to wall time. Callbacks use `setTimeout`; cancellation uses
 * `clearTimeout`.
 *
 * Its members cannot be replaced, so a caller cannot redirect timing for
 * other callers using the same default.
 *
 * @public
 */
export const nativeTimer: Timer = Object.freeze<Timer>({
  now: () => performance.now(),
  schedule(fire, ms) {
    const handle = setTimeout(fire, ms);
    return () => { clearTimeout(handle); };
  },
});
