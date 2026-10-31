/**
 * The headless surface: a surface with no screen, for tests.
 *
 * Like every surface it talks to a button through two channels only: input
 * events in, render descriptions out. Instead of drawing, it keeps every
 * description the button emits so a test can assert on them. Everything is
 * in memory and synchronous; a test with a few taps takes milliseconds.
 */

import { createButton } from "@liquideck/core";
import type { ButtonDefinition, InputEvent, RenderDescription } from "@liquideck/core";

/**
 * A mounted button whose output is recorded instead of drawn.
 *
 * @public
 */
export interface HeadlessSurface {
  /**
   * Every render description the button has emitted, oldest first.
   *
   * The first entry is the button's look at mount, before any input. Each
   * later entry is the look after one delivered event, so `renders.length`
   * is always one more than the number of events delivered.
   */
  readonly renders: readonly RenderDescription[];

  /**
   * Deliver one input event to the button.
   *
   * @param event - The input to deliver.
   * @returns The render description the button emitted in response. The same
   * description is appended to {@link HeadlessSurface.renders}.
   */
  deliver(event: InputEvent): RenderDescription;
}

/**
 * Mount a button definition on a headless surface.
 *
 * The button starts at its `initialState` and is rendered once immediately,
 * so {@link HeadlessSurface.renders} is never empty.
 *
 * @example
 * ```ts
 * const surface = createHeadlessSurface(counter);
 * surface.deliver({ type: "tap" });
 * expect(surface.renders.at(-1)).toEqual({ type: "text", text: "1" });
 * ```
 *
 * @param definition - The button to mount.
 * @returns A surface that records what the button emits.
 *
 * @public
 */
export function createHeadlessSurface<State>(definition: ButtonDefinition<State>): HeadlessSurface {
  const button = createButton(definition);
  const renders: RenderDescription[] = [button.render()];
  return {
    renders,
    deliver: (event) => {
      const description = button.deliver(event);
      renders.push(description);
      return description;
    },
  };
}
