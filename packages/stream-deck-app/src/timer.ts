/**
 * Timers on the host's own clock.
 *
 * The surface and the emulated app both schedule work, and both run in Node
 * (the plugin, the tests) and in a browser (the simulator's page). Both
 * hosts provide `setTimeout` and `clearTimeout`, so that is all this uses.
 */

/**
 * Call `fire` after `ms` milliseconds, and return how to cancel it.
 *
 * A test hands in its own, to drive time.
 *
 * @public
 */
export type SetTimer = (fire: () => void, ms: number) => () => void;

/** The host's `setTimeout`, as a {@link SetTimer}. */
export const hostTimer: SetTimer = (fire, ms) => {
  const handle = setTimeout(fire, ms);
  return () => { clearTimeout(handle); };
};
