/**
 * Effects: how a key changes over time.
 *
 * An effect is a pure function of its parameters and time that produces
 * frames. It owns no clock and keeps no state: the render scheduler decides
 * when to ask for a frame and what time to ask for, so the same effect runs
 * identically on the headless surface, the simulator and the real deck, and a
 * test proves it by calling `frame` with a few times and reading the results.
 *
 * The set of effects is open. Core ships one, the pulse; a user project
 * defines its own with {@link defineEffect} and refers to it from a button's
 * render description. In React terms an effect is the presentational part
 * and the button that chooses it is the container.
 */

import type { FrameDescription } from "./frame.js";

/**
 * One kind of time-varying look for a key.
 *
 * @typeParam Params - What the effect is parameterized by: plain
 * JSON-serialisable data, such as a colour and a period.
 *
 * @public
 */
export interface Effect<Params> {
  /**
   * The effect's identity for anything that compares or serialises render
   * descriptions. Must be unique within a project; `"pulse"` is taken by
   * core's own effect.
   */
  readonly name: string;

  /**
   * The frame to show at a moment.
   *
   * Pure: the same parameters and time always give the same frame, and
   * calling it has no other effect. The scheduler calls it at the pace the
   * frame budget allows, so it must be cheap.
   *
   * @param params - The parameters from the render description.
   * @param timeMs - How long the key has been showing this effect, in ms,
   * starting at `0`.
   * @returns What the key shows at that moment.
   */
  frame(params: Params, timeMs: number): FrameDescription;
}

/**
 * Author an effect.
 *
 * This returns the effect unchanged; it exists so the parameter type is
 * inferred from `frame` and so a user project reads as "this file defines an
 * effect" without any type annotation.
 *
 * @example
 * ```ts
 * export const blink = defineEffect({
 *   name: "blink",
 *   frame: (params: { readonly text: string; readonly periodMs: number }, timeMs) => ({
 *     type: "text",
 *     text: (timeMs % params.periodMs) < params.periodMs / 2 ? params.text : "",
 *   }),
 * });
 * ```
 *
 * @param effect - The effect's name and frame function.
 * @returns The same effect, typed for use in render descriptions.
 *
 * @public
 */
export function defineEffect<Params>(effect: Effect<Params>): Effect<Params> {
  return effect;
}
