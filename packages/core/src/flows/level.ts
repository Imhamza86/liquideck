/**
 * A level: the reducer a dial most often turns.
 *
 * A number between two bounds that a turn moves by the turn's ticks and that
 * tells one sink its new value. It is the smallest useful child of a flow:
 * the mode-switching dial composes two of them and routes the dial's turns
 * to whichever its mode names. It lives in core, as `pulse` does among the
 * effects, because every deck with a dial wants one and because its shape
 * (ignore what is not a turn, clamp, fire only on change) is the pattern a
 * project's own reducers follow.
 */

import { defineReducer } from "../flow.js";
import type { Reducer } from "../flow.js";

/**
 * Where a level starts and the bounds it stays within.
 *
 * @public
 */
export interface LevelOptions {
  /** The value a freshly mounted level starts at. */
  readonly from: number;
  /** The least value a turn can reach; zero unless given. */
  readonly min?: number;
  /** The greatest value a turn can reach; a hundred unless given. */
  readonly max?: number;
}

/**
 * The actions a level fires: `set`, with the new value, whenever a turn
 * changes it.
 */
const LEVEL_ACTIONS = { set: "number" } as const;

/**
 * A number a dial turns, clamped to its bounds, that fires `set` with its
 * new value each time a turn changes it.
 *
 * A press or data leaves it as it is; a turn that would go past a bound
 * stops at the bound, and a turn that changes nothing (at a bound already)
 * fires nothing, so a sink hears each value once.
 *
 * @example
 * ```ts
 * defineFlow({
 *   children: { volume: level({ from: 50 }) },
 *   ...
 * });
 * // bound at the layout as actions: { volume: { set: setVolume } }
 * ```
 *
 * @param options - Where the level starts and its bounds.
 * @returns A reducer to compose as a child of a flow.
 *
 * @public
 */
export function level(options: LevelOptions): Reducer<number, typeof LEVEL_ACTIONS> {
  const min = options.min ?? 0;
  const max = options.max ?? 100;
  return defineReducer({
    actions: LEVEL_ACTIONS,
    initialState: Math.max(min, Math.min(max, options.from)),
    onEvent: (value, event, act) => {
      if (event.type !== "rotate") {
        return value;
      }
      const next = Math.max(min, Math.min(max, value + event.ticks));
      if (next !== value) {
        act.set(next);
      }
      return next;
    },
  });
}
