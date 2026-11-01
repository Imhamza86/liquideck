/**
 * Polling: who refreshes a deck's sources, and when.
 *
 * On the deck nobody calls `refresh`. The surface that mounts a layout hands
 * its live sources to a poller and ticks it on the same clock it ticks the
 * render scheduler with; the poller refreshes each source when that source's
 * cadence has passed and says how long until the next one is due, so the
 * surface sleeps until then. The plugin ticks from a timer, the simulator
 * from its loop, the headless deck from a test's `advance`: the same polling
 * on all three, and a test controls it by controlling time.
 *
 * The cadence belongs to the source's definition (see `SourceClient`), so
 * two sources on one deck can be refreshed at different rates and a source
 * shared by two keys is refreshed once. A source is refreshed at the first
 * tick after it is mounted, so a key shows data as soon as the deck comes up
 * rather than one cadence later, and never while its previous refresh is
 * still in flight: a fetch slower than its cadence skips rounds rather than
 * piling up.
 */

import type { Source } from "./source.js";

/**
 * Choices for a poller.
 *
 * @public
 */
export interface SourcePollerOptions {
  /**
   * Where a refresh that rejected is reported. A refresh never rejects on the
   * fetch's account (the source base turns that into a failure event), so a
   * rejection means a subscriber threw, such as a button's `onInput`. The
   * poller reports it and carries on polling. Defaults to `console.error`.
   */
  readonly report?: (error: unknown) => void;
}

/**
 * The poller a surface drives.
 *
 * @public
 */
export interface SourcePoller {
  /**
   * Advance to a moment: start a refresh of every source whose cadence has
   * passed since its last refresh started (or that has never been refreshed),
   * unless that refresh is still in flight.
   *
   * @param now - The current time in ms on the surface's clock, the same clock
   * the render scheduler is ticked with. Must not go backwards between calls.
   * @returns How many ms until some source is next due, or `undefined` when
   * the poller has no sources. The same convention as the render scheduler's
   * `tick`, so a surface takes the smaller of the two.
   */
  tick(now: number): number | undefined;

  /**
   * Wait for every refresh a tick has started to deliver its event to the
   * source's subscribers.
   *
   * @returns Resolves at once when no refresh is in flight. A test awaits this
   * after advancing its clock so the keys have received what the tick fetched.
   */
  settled(): Promise<void>;
}

/** What the poller keeps about one source. */
interface Polled {
  readonly source: Source<unknown>;
  /** When the next refresh is due, or `undefined` for a source never refreshed: due at once. */
  nextAt: number | undefined;
  /** Whether a refresh is in progress. */
  inFlight: boolean;
}

/**
 * Create a poller for a deck's live sources.
 *
 * A surface creates one per mounted layout, from the sources `bindSources`
 * returned, and ticks it beside the render scheduler.
 *
 * @param sources - The live sources to keep refreshed. A source given more
 * than once is polled once.
 * @param options - Where a rejected refresh is reported.
 * @returns A poller that has refreshed nothing yet.
 *
 * @public
 */
export function createSourcePoller(sources: Iterable<Source<unknown>>, options: SourcePollerOptions = {}): SourcePoller {
  const report =
    options.report ??
    ((error: unknown) => {
      console.error(error);
    });
  const polled: Polled[] = [...new Set(sources)].map((source) => ({ source, nextAt: undefined, inFlight: false }));
  const inFlight = new Set<Promise<void>>();

  function start(entry: Polled): void {
    entry.inFlight = true;
    const run: Promise<void> = entry.source.refresh().then(
      () => undefined,
      (error: unknown) => {
        report(error);
      },
    );
    const done = run.then(() => {
      entry.inFlight = false;
      inFlight.delete(done);
    });
    inFlight.add(done);
  }

  return {
    tick(now) {
      let next: number | undefined;
      for (const entry of polled) {
        if (entry.nextAt === undefined || entry.nextAt <= now) {
          entry.nextAt = now + entry.source.cadenceMs;
          if (!entry.inFlight) {
            start(entry);
          }
        }
        const due = entry.nextAt - now;
        next = next === undefined ? due : Math.min(next, due);
      }
      return next;
    },

    settled: () => Promise.all(inFlight).then(() => undefined),
  };
}
