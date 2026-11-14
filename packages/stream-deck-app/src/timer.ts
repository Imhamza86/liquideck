/**
 * Elapsed time and scheduled work on one host. The surface spends image
 * capacity on this clock; the app measures image backlog and schedules its
 * answers on the same timer.
 * Deck moments remain on the separate wall clock.
 */

/**
 * Elapsed time and callbacks that pace a hosted deck's images. The clock
 * is monotonic; its origin is arbitrary, including before zero. Image pacing measures
 * differences between readings, never their distance from zero. This is
 * elapsed time and scheduling, separate from the deck's wall clock.
 *
 * A hand-driven timer advances this clock when it runs scheduled work.
 *
 * @public
 */
export interface Timer {
  /**
   * Elapsed milliseconds from an arbitrary monotonic origin, unaffected
   * by changes to wall time.
   */
  readonly elapsed: () => number;
  /**
   * Request a callback after a delay on this clock. Host timers may call
   * slightly early or late; a consumer enforcing a deadline checks `elapsed`
   * again when it wakes.
   *
   * Delays are finite, from 0 through 2,147,483,647 milliseconds inclusive.
   * Native hosts can truncate fractions and impose a minimum wait. Round
   * upward when an early callback would break a deadline.
   *
   * Cancellation affects only this callback while it is pending. Once it
   * fires or is cancelled, additional cancellation calls change nothing.
   *
   * @param fire - The work requested for the callback.
   * @param ms - The requested elapsed milliseconds within the range above.
   * @returns This callback's cancellation function.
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
  elapsed: () => performance.now(),
  schedule(fire, ms) {
    const handle = setTimeout(fire, ms);
    return () => { clearTimeout(handle); };
  },
});
