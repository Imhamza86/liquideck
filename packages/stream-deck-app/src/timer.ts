/**
 * Elapsed time and scheduled work on one host. The surface spends image
 * capacity on this clock; the app schedules its answers on the same timer.
 * Deck moments remain on the separate wall clock.
 */

/**
 * A timer with the elapsed clock its delays use. The clock is monotonic;
 * its origin is arbitrary, including before zero. Image pacing measures
 * differences between readings, never their distance from zero.
 *
 * A hand-driven timer advances this clock when it runs scheduled work.
 *
 * @public
 */
export interface Timer {
  /** Elapsed milliseconds on this timer's clock, independent of wall-clock corrections. */
  readonly now: () => number;
  /**
   * Run a callback after a delay on this clock.
   *
   * @param fire - The work to run once the delay has elapsed.
   * @param ms - The delay in elapsed milliseconds.
   * @returns How to cancel work that has not run yet.
   */
  readonly schedule: (fire: () => void, ms: number) => () => void;
}

/** Native elapsed time and timeouts for the Node or browser host. */
export const hostTimer: Timer = {
  now: () => performance.now(),
  schedule(fire, ms) {
    const handle = setTimeout(fire, ms);
    return () => { clearTimeout(handle); };
  },
};
