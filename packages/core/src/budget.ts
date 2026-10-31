/**
 * The frame budget: how fast the Stream Deck app can take key images.
 *
 * Phase 1 (`findings/01-animation-stress.md`) measured that the app pushes
 * every key image through one FIFO at about 1.2–1.5 ms per image, roughly
 * 800 images per second across the whole deck, and never drops one: sending
 * faster builds a silent backlog that every later command waits behind, and
 * the plugin gets no signal. These numbers are the budget the render
 * scheduler holds for the whole deck and the model the simulator and the
 * plugin's test double run their FIFOs on, so every surface agrees on what
 * "over budget" means.
 */

/**
 * The time the Stream Deck app spends delivering one key image, in ms.
 *
 * The midpoint of the 1.2–1.5 ms measured in Phase 1, experiment 01: about
 * 740 key images per second. One over this is the deck-wide image rate the
 * scheduler never exceeds.
 *
 * @public
 */
export const KEY_IMAGE_MS = 1.35;

/**
 * The longest a key image may wait in the app's FIFO behind images the
 * plugin sent before it, in ms.
 *
 * The app's own FIFO never fails, it only lags (experiment 01 saw backlogs
 * of seconds); this is the lag LiquiDeck promises never to cause. It is one
 * frame interval at the scheduler's fastest pace, so a burst that fills one
 * interval is the most the deck ever has queued. Measured against it: the
 * render scheduler's burst capacity (one interval of images), and the
 * simulator's `backlog`, which stays within one interval's worth while the
 * scheduler does its job.
 *
 * @public
 */
export const MAX_BACKLOG_MS = 50;
