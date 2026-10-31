/**
 * The render scheduler: one holder of the deck's frame budget.
 *
 * Every key image a surface sends goes through here. The scheduler turns
 * render descriptions into the frames a surface draws, at a pace the Stream
 * Deck app can take (`findings/01-animation-stress.md`: about one key image
 * per 1.35 ms across the whole deck, never dropped, so an overrun becomes a
 * silent backlog). It is pull-based: it never queues frames. Each key has at
 * most one wanted frame, the newest, and a frame that cannot go out yet is
 * replaced when a newer one is wanted, so a backlog cannot form here, and the
 * app's FIFO behind it stays empty.
 *
 * The scheduler has no clock. A surface drives it with `show` for each
 * description a button emits and `tick(now)` whenever time has passed, and
 * receives frames through the sink it provided. The headless surface ticks
 * with plain numbers; the simulator ticks from its own loop and sinks into
 * its model of the app's FIFO; the plugin ticks from a timer and sinks into
 * `setImage`. The scheduling is the same on all three.
 */

import { KEY_IMAGE_MS, MAX_BACKLOG_MS } from "./budget.js";
import type { FrameDescription } from "./frame.js";
import type { EffectDescription, RenderDescription } from "./render.js";

/**
 * Where frames go and how fast they may go.
 *
 * @public
 */
export interface RenderSchedulerOptions {
  /**
   * Receives each frame the moment the scheduler decides to send it, with
   * the key the frame is for (as it was passed to `show`) and what the key
   * shows next.
   *
   * A surface draws the frame on the key, or hands it to whatever stands
   * between it and the key (the simulator's FIFO, the plugin's `setImage`).
   * Called only from `tick`, never from `show`.
   */
  readonly sink: (key: string, frame: FrameDescription) => void;

  /**
   * The time the deck spends on one key image, in ms; must be positive. The
   * scheduler sends at most one image per this interval, averaged over a
   * frame interval. Defaults to {@link KEY_IMAGE_MS}, the measured cost on
   * the real deck. A surface leaves it alone; a test sets it to watch pacing
   * with round numbers.
   */
  readonly imageMs?: number;

  /**
   * The shortest time between two frames on one key, in ms, and the longest
   * burst the scheduler ever lets the deck queue, also in ms; must be
   * positive. Defaults to {@link MAX_BACKLOG_MS}: 20 frames per second on a
   * key, and a backlog of at most one such interval. A surface leaves it
   * alone, so the deck never queues more than `MAX_BACKLOG_MS` of images; a
   * test shrinks it to see more frames in less simulated time.
   */
  readonly frameIntervalMs?: number;
}

/**
 * The scheduler a surface drives.
 *
 * Invariants: each key has at most one wanted frame at any time, the newest
 * one; frames reach the sink only from `tick`, never faster than the budget;
 * and a frame equal to the one last sent for its key is never sent again.
 *
 * @public
 */
export interface RenderScheduler {
  /**
   * Set what a key should show from now on.
   *
   * A frame is wanted at once and replaces any frame still waiting for the
   * key. An effect makes the key animate: its time starts at the next tick,
   * and showing an equal effect description again (same `effect.name`, equal
   * `params`) continues the running effect instead of restarting it.
   *
   * @param key - The surface's id for the key; any string that is stable
   * while the key is shown.
   * @param description - What a button emitted for the key.
   */
  show(key: string, description: RenderDescription): void;

  /**
   * Stop tracking a key: nothing more is sent for it, and it no longer
   * counts toward the pace. Called when a key disappears.
   *
   * @param key - The key to drop; unknown keys are ignored.
   */
  forget(key: string): void;

  /**
   * Advance to a moment: ask animating keys for their frames when due, and
   * send the wanted frames the budget allows, oldest wish first.
   *
   * @param now - The current time in ms on the surface's clock. Must not go
   * backwards between calls; an earlier time is treated as no time passed.
   * @returns How many ms until the scheduler next has something to do (a
   * frame comes due, or budget for a waiting frame is freed), or `undefined`
   * when no key is animating and nothing waits. The same convention as the
   * simulator's own `tick`.
   */
  tick(now: number): number | undefined;

  /**
   * Whether a key is currently showing an effect rather than a still frame.
   *
   * @param key - The key to ask about.
   * @returns `true` while the key's latest description is an effect.
   */
  isAnimating(key: string): boolean;

  /** How many keys have a wanted frame the last tick could not send yet. */
  readonly pending: number;
}

/** A running effect on one key. */
interface RunningEffect {
  readonly description: EffectDescription;
  /** The tick time the effect started at, or `undefined` before its first tick. */
  startedAt: number | undefined;
  /** When the next frame is due, on the surface's clock. */
  nextFrameAt: number;
}

/** Everything the scheduler keeps about one key. */
interface KeyState {
  /** The newest frame the key should show but has not been sent, if any. */
  wanted: FrameDescription | undefined;
  /** When `wanted` was set, as a sequence number, so older wishes go first. */
  wantedSeq: number;
  /** The frame last handed to the sink for this key. */
  sent: FrameDescription | undefined;
  /** The effect the key is showing, if it is animating. */
  effect: RunningEffect | undefined;
}

/**
 * Whether two frames would draw the same key.
 *
 * Frames are flat plain objects, so comparing their fields is comparing the
 * frames; this is what lets the scheduler skip a redraw of an unchanged key.
 */
function sameFrame(a: FrameDescription | undefined, b: FrameDescription): boolean {
  if (a === undefined) {
    return false;
  }
  const left = Object.entries(a);
  const right = new Map(Object.entries(b));
  return left.length === right.size && left.every(([field, value]) => right.get(field) === value);
}

/** Whether two effect descriptions name the same effect with equal parameters. */
function sameEffect(a: EffectDescription, b: EffectDescription): boolean {
  return a.effect.name === b.effect.name && JSON.stringify(a.params) === JSON.stringify(b.params);
}

/**
 * Create a render scheduler for one deck.
 *
 * A surface creates exactly one and routes every key through it, so the
 * budget covers the whole deck.
 *
 * @param options - The sink and, optionally, the budget.
 * @returns A scheduler with no keys.
 * @throws RangeError when `imageMs` or `frameIntervalMs` is given and is not
 * a positive number.
 *
 * @public
 */
export function createRenderScheduler(options: RenderSchedulerOptions): RenderScheduler {
  const imageMs = options.imageMs ?? KEY_IMAGE_MS;
  const frameIntervalMs = options.frameIntervalMs ?? MAX_BACKLOG_MS;
  if (!(imageMs > 0)) {
    throw new RangeError(`imageMs must be a positive number of ms; got ${String(imageMs)}.`);
  }
  if (!(frameIntervalMs > 0)) {
    throw new RangeError(`frameIntervalMs must be a positive number of ms; got ${String(frameIntervalMs)}.`);
  }
  /** How many images may go out in one burst: one frame interval's worth. */
  const capacity = Math.max(1, Math.floor(frameIntervalMs / imageMs));

  const keys = new Map<string, KeyState>();
  /** Images the budget allows right now; refilled at one per `imageMs`. */
  let tokens = capacity;
  let lastTick: number | undefined;
  let seq = 0;

  function stateOf(key: string): KeyState {
    let state = keys.get(key);
    if (state === undefined) {
      state = { wanted: undefined, wantedSeq: 0, sent: undefined, effect: undefined };
      keys.set(key, state);
    }
    return state;
  }

  function want(state: KeyState, frame: FrameDescription): void {
    if (sameFrame(state.sent, frame)) {
      state.wanted = undefined;
      return;
    }
    seq += 1;
    state.wanted = frame;
    state.wantedSeq = seq;
  }

  function animatingCount(): number {
    let count = 0;
    for (const state of keys.values()) {
      if (state.effect !== undefined) {
        count += 1;
      }
    }
    return count;
  }

  return {
    show(key, description) {
      const state = stateOf(key);
      if (description.type === "effect") {
        if (state.effect !== undefined && sameEffect(state.effect.description, description)) {
          return;
        }
        state.effect = { description, startedAt: undefined, nextFrameAt: -Infinity };
        state.wanted = undefined;
        return;
      }
      state.effect = undefined;
      want(state, description);
    },

    forget(key) {
      keys.delete(key);
    },

    tick(now) {
      const elapsed = lastTick === undefined ? 0 : Math.max(0, now - lastTick);
      tokens = Math.min(capacity, tokens + elapsed / imageMs);
      lastTick = now;

      // The pace every animating key is refreshed at: never faster than the
      // frame interval, and no faster than the budget shared among them.
      const interval = Math.max(frameIntervalMs, animatingCount() * imageMs);
      for (const state of keys.values()) {
        const running = state.effect;
        if (running === undefined || running.nextFrameAt > now) {
          continue;
        }
        running.startedAt ??= now;
        running.nextFrameAt = now + interval;
        const { effect, params } = running.description;
        want(state, effect.frame(params, now - running.startedAt));
      }

      const waiting = [...keys.entries()]
        .filter(([, state]) => state.wanted !== undefined)
        .sort(([, a], [, b]) => a.wantedSeq - b.wantedSeq);
      for (const [key, state] of waiting) {
        if (tokens < 1 || state.wanted === undefined) {
          break;
        }
        tokens -= 1;
        state.sent = state.wanted;
        state.wanted = undefined;
        options.sink(key, state.sent);
      }

      let next: number | undefined;
      for (const state of keys.values()) {
        if (state.effect !== undefined) {
          const due = Math.max(0, state.effect.nextFrameAt - now);
          next = next === undefined ? due : Math.min(next, due);
        }
        if (state.wanted !== undefined) {
          const due = Math.max(0, (1 - tokens) * imageMs);
          next = next === undefined ? due : Math.min(next, due);
        }
      }
      return next;
    },

    isAnimating: (key) => keys.get(key)?.effect !== undefined,

    get pending() {
      let count = 0;
      for (const state of keys.values()) {
        if (state.wanted !== undefined) {
          count += 1;
        }
      }
      return count;
    },
  };
}
