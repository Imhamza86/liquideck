/**
 * Render descriptions: what a button asks a surface to show.
 *
 * A render description is data, not pixels. It is the contract between a
 * button (the controller) and whichever surface draws it (the view), so tests
 * assert on descriptions and never on screenshots. Every surface, headless or
 * real, accepts the same descriptions.
 *
 * Descriptions come in two layers. A `FrameDescription` (see `frame.ts`) is
 * what a key shows at one instant: text, or an icon. An {@link EffectDescription} is a
 * key that changes over time: it names an effect and the effect's
 * parameters, and the render scheduler asks the effect for the frame to show
 * at each moment. In React terms the button is the container, the frame is
 * what ends up on screen, and the effect description is an element: it
 * carries a reference to the presentational part plus its props.
 */

import type { Effect } from "./effect.js";
import type { FrameDescription } from "./frame.js";

/**
 * A key that changes over time: an effect applied with its parameters.
 *
 * The description is plain data except for `effect`, which is a reference to
 * the effect itself (as a React element carries its component), so the set
 * of effects stays open: a user project defines its own with `defineEffect`
 * and uses it here without touching core. Anything that compares or
 * serialises descriptions identifies the effect by `effect.name` together
 * with `params`, so `params` must be plain JSON-serialisable data and the
 * name must be unique within a project.
 *
 * Time starts when a key begins showing this description. Showing an equal
 * description again (same effect name, equal params) continues the running
 * effect rather than restarting it.
 *
 * @typeParam Params - The effect's parameters. Defaults to `unknown`, which
 * is what a button's `render` emits and what surfaces see: like
 * `KeyPlacement.button`, the description erases the parameter type, because a
 * surface hands `params` back to `effect.frame` without reading them. A
 * consumer that needs the real type narrows by `effect.name`.
 *
 * @public
 */
export interface EffectDescription<Params = unknown> {
  /** Discriminates an effect from the other kinds of render description. */
  readonly type: "effect";
  /** The effect to run; a reference, never a string. */
  readonly effect: Effect<Params>;
  /** The effect's parameters: plain JSON-serialisable data. */
  readonly params: Params;
}

/**
 * Every kind of render description a button can emit.
 *
 * A frame is shown as it is; an effect is animated by the render scheduler.
 * Later kinds join this union rather than replacing it, so a surface narrows
 * on `type` to tell them apart.
 *
 * @public
 */
export type RenderDescription = FrameDescription | EffectDescription;
