/**
 * The pulse: a frame whose glow breathes in and out.
 *
 * The one effect core ships, and the one the attention key uses. It breathes
 * any frame kind that carries a glow (an icon, a ring): the frame is given at
 * rest and the pulse supplies the glow at each moment, so what breathes and
 * how it breathes are decided apart. The glow
 * follows a raised cosine over each period: at rest at the start of the
 * period, brightest halfway through, and back at rest at the end, with no
 * jump anywhere, so a key can start or stop pulsing at a period boundary
 * without a visible step.
 */

import { defineEffect } from "../effect.js";
import type { UnlitFrame } from "../frame.js";

/**
 * The parameters of {@link pulse}: what breathes, and how long a breath takes.
 *
 * @public
 */
export interface PulseParams {
  /**
   * The frame that breathes, as it is apart from its glow: an icon in a
   * colour, or a ring with its text and label. The pulse adds the glow.
   */
  readonly frame: UnlitFrame;
  /**
   * How long one breath takes, in ms: the time from rest, through the
   * brightest glow, back to rest. Must be positive; `frame` throws otherwise.
   */
  readonly periodMs: number;
}

/**
 * How finely the glow is quantised: frames whose glow rounds to the same
 * hundredth are equal, so the scheduler can skip a frame that would redraw
 * the key unchanged.
 */
const GLOW_STEPS = 100;

/**
 * A frame whose glow rises from `0` to `1` and falls back once per period.
 *
 * At `timeMs` into the effect the glow is `0.5 - 0.5 * cos(2π · timeMs / periodMs)`,
 * rounded to the nearest hundredth: `0` at `0`, `0.5` at a quarter period,
 * `1` at half, `0` again at the full period, and so on. Everything else about
 * the frame is passed through unchanged.
 *
 * `frame` throws `RangeError` when `periodMs` is not a positive number,
 * rather than yield a frame with a `NaN` or infinite glow.
 *
 * @example
 * ```ts
 * pulse.frame({ frame: { type: "icon", icon: "bell", color: "#ff3b30" }, periodMs: 1200 }, 600);
 * // { type: "icon", icon: "bell", color: "#ff3b30", glow: 1 }
 * pulse.frame({ frame: { type: "ring", color: "#ff3b30", text: "3", label: "past due" }, periodMs: 1200 }, 0);
 * // { type: "ring", color: "#ff3b30", text: "3", label: "past due", glow: 0 }
 * ```
 *
 * @public
 */
export const pulse = defineEffect({
  name: "pulse",
  frame: (params: PulseParams, timeMs) => {
    if (!(params.periodMs > 0)) {
      throw new RangeError(`A pulse needs a positive periodMs; got ${String(params.periodMs)}.`);
    }
    const phase = (2 * Math.PI * timeMs) / params.periodMs;
    const glow = Math.round((0.5 - 0.5 * Math.cos(phase)) * GLOW_STEPS) / GLOW_STEPS;
    return { ...params.frame, glow };
  },
});
